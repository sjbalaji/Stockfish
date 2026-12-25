import crypto from 'node:crypto';
import { Chess } from 'chess.js';
import { detectCatalogOpening, matchCatalogByEcoOrName } from '../openings/catalog.js';
import { store } from '../storage/store.js';
import type {
  ChessComGameRecord,
  ChessComProfile,
  ChessComTimeControlStats,
  PlayerColor,
} from '../types.js';

export const CHESSCOM_USER_AGENT = 'OpeningForge-StockfishTrainer/1.0 (local-study-app)';

export interface FetchLike {
  (url: string, init?: RequestInit): Promise<Response>;
}

async function fetchJsonWithRetry<T>(
  url: string,
  fetchFn: FetchLike = fetch,
  retries = 2,
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetchFn(url, {
      headers: {
        'User-Agent': CHESSCOM_USER_AGENT,
        Accept: 'application/json',
      },
    });

    if (res.ok) {
      return (await res.json()) as T;
    }

    if (res.status === 404) {
      throw new Error(`Chess.com resource not found (404): ${url}`);
    }

    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      continue;
    }

    lastError = new Error(`Chess.com API error ${res.status} for ${url}`);
    break;
  }
  throw lastError ?? new Error(`Failed to fetch ${url}`);
}

interface RawChessComProfile {
  username?: string;
  avatar?: string;
  title?: string;
  url?: string;
  country?: string;
}

interface RawChessComStatsBucket {
  last?: { rating?: number };
  best?: { rating?: number };
  record?: { win?: number; loss?: number; draw?: number };
}

interface RawChessComStats {
  chess_rapid?: RawChessComStatsBucket;
  chess_blitz?: RawChessComStatsBucket;
  chess_bullet?: RawChessComStatsBucket;
  chess_daily?: RawChessComStatsBucket;
}

export interface RawChessComGame {
  url: string;
  pgn?: string;
  time_control?: string;
  time_class?: string;
  end_time: number;
  rated?: boolean;
  rules?: string;
  eco?: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

function mapBucket(bucket?: RawChessComStatsBucket): ChessComTimeControlStats | undefined {
  if (!bucket) return undefined;
  return {
    current: bucket.last?.rating,
    best: bucket.best?.rating,
    win: bucket.record?.win ?? 0,
    loss: bucket.record?.loss ?? 0,
    draw: bucket.record?.draw ?? 0,
  };
}

export function cleanOpeningNameFromEcoUrl(ecoUrl?: string, fallbackName?: string): string {
  if (ecoUrl) {
    const slug = ecoUrl.split('/openings/')[1] ?? ecoUrl.split('/').pop() ?? '';
    if (slug) {
      // Strip trailing move sequences like "-1.e4-e5-2.Nf3"
      const cleaned = slug
        .replace(/-\d+\..*$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (cleaned.length >= 3) return cleaned;
    }
  }
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  return 'Unknown Opening';
}

function mapResult(rawResult: string): 'win' | 'loss' | 'draw' {
  if (rawResult === 'win') return 'win';
  const drawResults = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (drawResults.has(rawResult)) return 'draw';
  return 'loss';
}

export function parseChessComRawGame(
  raw: RawChessComGame,
  username: string,
): ChessComGameRecord | null {
  if (!raw.pgn || !raw.url) return null;
  if (raw.rules && raw.rules !== 'chess') return null; // Skip Chess960 / variants

  const lowerUser = username.toLowerCase();
  const isWhite = raw.white.username.toLowerCase() === lowerUser;
  const isBlack = raw.black.username.toLowerCase() === lowerUser;
  if (!isWhite && !isBlack) return null;

  const playerColor: PlayerColor = isWhite ? 'w' : 'b';
  const me = isWhite ? raw.white : raw.black;
  const opp = isWhite ? raw.black : raw.white;

  const chess = new Chess();
  try {
    chess.loadPgn(raw.pgn);
  } catch {
    return null;
  }

  const verboseMoves = chess.history({ verbose: true });
  if (verboseMoves.length < 4) return null; // Ignore aborted/1-move games

  const movesUci = verboseMoves.map((m) => `${m.from}${m.to}${m.promotion ?? ''}`);
  const movesSan = verboseMoves.map((m) => m.san);

  const headers = chess.header();
  const eco = headers.ECO ?? '';
  const ecoUrl = (raw.eco ?? headers.ECOUrl) || undefined;
  const catalogByMoves = detectCatalogOpening(movesUci);
  const openingName = cleanOpeningNameFromEcoUrl(
    ecoUrl,
    headers.Opening ?? (catalogByMoves ? `${catalogByMoves.name}: ${catalogByMoves.variation}` : undefined),
  );

  const matchedCatalog = matchCatalogByEcoOrName(eco, openingName, movesUci);

  const rawTc = (raw.time_class ?? '').toLowerCase();
  const timeClass: ChessComGameRecord['timeClass'] =
    rawTc === 'rapid' || rawTc === 'blitz' || rawTc === 'bullet' || rawTc === 'daily'
      ? rawTc
      : 'other';

  const id = crypto.createHash('sha1').update(raw.url).digest('hex').slice(0, 16);

  return {
    id,
    url: raw.url,
    endTime: raw.end_time,
    dateIso: new Date(raw.end_time * 1000).toISOString(),
    timeClass,
    timeControl: raw.time_control ?? '',
    rated: Boolean(raw.rated),
    playerColor,
    playerRating: me.rating,
    opponentUsername: opp.username,
    opponentRating: opp.rating,
    result: mapResult(me.result),
    resultDetail: me.result,
    eco: eco || matchedCatalog?.eco || '',
    openingName,
    matchedCatalogId: matchedCatalog?.id,
    pgn: raw.pgn,
    movesUci,
    movesSan,
    analyzed: false,
  };
}

export async function syncChessComAccount(
  usernameInput: string,
  monthsBack = 6,
  fetchFn: FetchLike = fetch,
): Promise<{
  profile: ChessComProfile;
  newlyImportedCount: number;
  totalGames: number;
}> {
  const username = usernameInput.trim().toLowerCase();
  if (!username) throw new Error('Please enter a valid Chess.com username.');

  const [rawProfile, rawStats, rawArchives] = await Promise.all([
    fetchJsonWithRetry<RawChessComProfile>(`https://api.chess.com/pub/player/${encodeURIComponent(username)}`, fetchFn),
    fetchJsonWithRetry<RawChessComStats>(`https://api.chess.com/pub/player/${encodeURIComponent(username)}/stats`, fetchFn),
    fetchJsonWithRetry<{ archives: string[] }>(
      `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`,
      fetchFn,
    ),
  ]);

  const existingProfile = store.getChessComProfile();
  const isSameUser = existingProfile?.username.toLowerCase() === username;
  const cachedArchives = new Set(isSameUser ? existingProfile.syncedArchiveUrls : []);
  const existingGames = isSameUser ? store.getChessComGames() : [];
  const gamesById = new Map(existingGames.map((g) => [g.id, g]));

  const allArchives = rawArchives.archives ?? [];
  const targetArchives = allArchives.slice(-Math.max(1, Math.min(24, monthsBack)));
  const latestArchive = targetArchives[targetArchives.length - 1];

  let newlyImportedCount = 0;

  for (const archiveUrl of targetArchives) {
    // Skip historical months we already cached, but always refresh the latest month
    if (cachedArchives.has(archiveUrl) && archiveUrl !== latestArchive) {
      continue;
    }

    const monthData = await fetchJsonWithRetry<{ games?: RawChessComGame[] }>(archiveUrl, fetchFn);
    for (const rawGame of monthData.games ?? []) {
      const parsed = parseChessComRawGame(rawGame, username);
      if (!parsed) continue;
      if (!gamesById.has(parsed.id)) {
        gamesById.set(parsed.id, parsed);
        newlyImportedCount++;
      }
    }

    if (archiveUrl !== latestArchive) {
      cachedArchives.add(archiveUrl);
    }
  }

  const allGames = [...gamesById.values()].sort((a, b) => b.endTime - a.endTime);
  store.saveChessComGames(allGames);

  const settings = store.getSettings();
  const stats = {
    rapid: mapBucket(rawStats.chess_rapid),
    blitz: mapBucket(rawStats.chess_blitz),
    bullet: mapBucket(rawStats.chess_bullet),
    daily: mapBucket(rawStats.chess_daily),
  };

  // Seed trainer sparring Elo on first connect if the user hasn't played rated trainer games yet
  if (!existingProfile && settings.sparringGamesPlayed === 0) {
    const seedRating = stats.rapid?.current ?? stats.blitz?.current ?? stats.daily?.current;
    if (seedRating && seedRating >= 400 && seedRating <= 3000) {
      store.updateSettings({ sparringElo: seedRating });
    }
  }

  const profile: ChessComProfile = {
    username: rawProfile.username ?? username,
    avatar: rawProfile.avatar,
    title: rawProfile.title,
    url: rawProfile.url ?? `https://www.chess.com/member/${username}`,
    country: rawProfile.country,
    lastSyncedAt: new Date().toISOString(),
    trainingStartedAt: isSameUser ? existingProfile.trainingStartedAt : settings.trainingStartedAt,
    syncedArchiveUrls: [...cachedArchives],
    stats,
  };

  store.saveChessComProfile(profile);

  return {
    profile,
    newlyImportedCount,
    totalGames: allGames.length,
  };
}
