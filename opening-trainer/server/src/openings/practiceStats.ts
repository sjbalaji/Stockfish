import { getOpeningById } from './catalog.js';
import type {
  LocalGameRecord,
  OpeningAttemptRecord,
  OpeningPracticeStat,
  PlayerColor,
} from '../types.js';

export function isLocalGamePerfect(game: LocalGameRecord): boolean {
  return (
    !game.usedHintsOrUndo &&
    game.mistakesCount === 0 &&
    game.blundersCount === 0 &&
    game.openingAccuracy >= 95
  );
}

/**
 * Merges explicit opening drill/variation attempts with historical local training games
 * (deduplicating via sessionId = `game:${game.id}` so nothing is ever double-counted).
 */
export function buildMergedOpeningAttempts(
  attempts: OpeningAttemptRecord[],
  localGames: LocalGameRecord[],
): OpeningAttemptRecord[] {
  const bySession = new Map<string, OpeningAttemptRecord>();

  for (const a of attempts) {
    bySession.set(a.sessionId, a);
  }

  for (const g of localGames) {
    if (!g.openingId || g.openingId === 'free-play') continue;
    const sid = `game:${g.id}`;
    if (bySession.has(sid)) continue;
    bySession.set(sid, {
      sessionId: sid,
      openingId: g.openingId,
      playerColor: g.playerColor,
      perfect: isLocalGamePerfect(g),
      source: g.mode === 'drill' ? 'drill' : 'play',
      createdAt: g.createdAt,
      updatedAt: g.createdAt,
    });
  }

  return Array.from(bySession.values());
}

/**
 * Aggregates tried & perfect counts per openingId (for OpeningBrowser cards).
 */
export function aggregateCountsByOpeningId(
  attempts: OpeningAttemptRecord[],
  localGames: LocalGameRecord[],
): Map<string, { triedCount: number; perfectCount: number }> {
  const merged = buildMergedOpeningAttempts(attempts, localGames);
  const map = new Map<string, { triedCount: number; perfectCount: number }>();

  for (const item of merged) {
    const cur = map.get(item.openingId) ?? { triedCount: 0, perfectCount: 0 };
    cur.triedCount += 1;
    if (item.perfect) cur.perfectCount += 1;
    map.set(item.openingId, cur);
  }

  return map;
}

/**
 * Detailed per-opening (+ side) Tried vs Perfect breakdown for Progress Dashboard.
 */
export function buildOpeningPracticeStats(
  attempts: OpeningAttemptRecord[],
  localGames: LocalGameRecord[],
): {
  stats: OpeningPracticeStat[];
  uniqueOpeningsTried: number;
  totalOpeningTries: number;
  totalPerfectRuns: number;
} {
  const merged = buildMergedOpeningAttempts(attempts, localGames);

  const grouped = new Map<
    string,
    {
      openingId: string;
      playerColor: PlayerColor;
      triedCount: number;
      perfectCount: number;
      lastTriedAt?: string;
      lastPerfectAt?: string;
    }
  >();

  const uniqueOpenings = new Set<string>();
  let totalOpeningTries = 0;
  let totalPerfectRuns = 0;

  for (const item of merged) {
    uniqueOpenings.add(item.openingId);
    totalOpeningTries += 1;
    if (item.perfect) totalPerfectRuns += 1;

    const key = `${item.openingId}:${item.playerColor}`;
    const cur = grouped.get(key) ?? {
      openingId: item.openingId,
      playerColor: item.playerColor,
      triedCount: 0,
      perfectCount: 0,
    };

    cur.triedCount += 1;
    if (!cur.lastTriedAt || item.updatedAt > cur.lastTriedAt) {
      cur.lastTriedAt = item.updatedAt;
    }
    if (item.perfect) {
      cur.perfectCount += 1;
      if (!cur.lastPerfectAt || item.updatedAt > cur.lastPerfectAt) {
        cur.lastPerfectAt = item.updatedAt;
      }
    }
    grouped.set(key, cur);
  }

  const stats: OpeningPracticeStat[] = Array.from(grouped.values()).map((g) => {
    const catalog = getOpeningById(g.openingId);
    const matchingGame = !catalog
      ? localGames.find((lg) => lg.openingId === g.openingId)
      : undefined;

    return {
      openingId: g.openingId,
      openingName: catalog?.name ?? matchingGame?.openingName ?? g.openingId,
      variation: catalog?.variation ?? '',
      eco: catalog?.eco ?? '',
      playerColor: g.playerColor,
      triedCount: g.triedCount,
      perfectCount: g.perfectCount,
      perfectRate: g.triedCount > 0 ? Math.round((g.perfectCount / g.triedCount) * 100) : 0,
      lastTriedAt: g.lastTriedAt,
      lastPerfectAt: g.lastPerfectAt,
    };
  });

  stats.sort((a, b) => {
    if (b.triedCount !== a.triedCount) return b.triedCount - a.triedCount;
    if (b.perfectCount !== a.perfectCount) return b.perfectCount - a.perfectCount;
    return (b.lastTriedAt ?? '').localeCompare(a.lastTriedAt ?? '');
  });

  return {
    stats,
    uniqueOpeningsTried: uniqueOpenings.size,
    totalOpeningTries,
    totalPerfectRuns,
  };
}
