import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalizeFenForDedup } from '../srs/sm2.js';
import type {
  ChessComGameRecord,
  ChessComProfile,
  CoachChatMessage,
  CoachStateStore,
  EloSnapshot,
  LocalGameRecord,
  MistakeCard,
  TrainerSettings,
} from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getDataDir(): string {
  return process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, '../../data');
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJson<T>(filename: string, fallback: T): T {
  const dir = getDataDir();
  const fullPath = path.join(dir, filename);
  if (!fs.existsSync(fullPath)) return fallback;
  try {
    const raw = fs.readFileSync(fullPath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filename: string, data: unknown): void {
  const dir = getDataDir();
  ensureDir(dir);
  const fullPath = path.join(dir, filename);
  const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, fullPath);
}

const DEFAULT_SETTINGS: TrainerSettings = {
  sparringElo: 1200,
  sparringGamesPlayed: 0,
  trainingStartedAt: new Date().toISOString(),
  defaultOpponentPresetId: 'club_1400',
  autoSaveChessComMistakes: true,
};

export const store = {
  // --- Settings ---
  getSettings(): TrainerSettings {
    const existing = readJson<TrainerSettings | null>('settings.json', null);
    if (!existing) {
      const fresh: TrainerSettings = {
        ...DEFAULT_SETTINGS,
        trainingStartedAt: new Date().toISOString(),
      };
      writeJsonAtomic('settings.json', fresh);
      return fresh;
    }
    return existing;
  },

  updateSettings(patch: Partial<TrainerSettings>): TrainerSettings {
    const next = { ...this.getSettings(), ...patch };
    writeJsonAtomic('settings.json', next);
    return next;
  },

  // --- Mistakes (SM-2 Bank) ---
  getMistakes(): MistakeCard[] {
    return readJson<MistakeCard[]>('mistakes.json', []);
  },

  saveMistakes(cards: MistakeCard[]): void {
    writeJsonAtomic('mistakes.json', cards);
  },

  upsertMistake(
    input: Omit<
      MistakeCard,
      'id' | 'normalizedFen' | 'repetitions' | 'intervalDays' | 'easeFactor' | 'nextReviewAt' | 'timesSeen' | 'timesSolved' | 'createdAt'
    >,
  ): MistakeCard {
    const cards = this.getMistakes();
    const normalizedFen = normalizeFenForDedup(input.fen);
    const existingIdx = cards.findIndex(
      (c) => c.normalizedFen === normalizedFen && c.playerColor === input.playerColor,
    );

    const nowIso = new Date().toISOString();

    if (existingIdx >= 0) {
      const existing = cards[existingIdx];
      const updated: MistakeCard = {
        ...existing,
        ...input,
        normalizedFen,
        // Make it due immediately again if the user blundered this same position again
        repetitions: 0,
        intervalDays: 1,
        nextReviewAt: nowIso,
      };
      cards[existingIdx] = updated;
      this.saveMistakes(cards);
      return updated;
    }

    const card: MistakeCard = {
      ...input,
      id: crypto.randomUUID(),
      normalizedFen,
      repetitions: 0,
      intervalDays: 1,
      easeFactor: 2.5,
      nextReviewAt: nowIso,
      timesSeen: 0,
      timesSolved: 0,
      createdAt: nowIso,
    };
    cards.unshift(card);
    this.saveMistakes(cards);
    return card;
  },

  updateMistake(card: MistakeCard): MistakeCard {
    const cards = this.getMistakes();
    const idx = cards.findIndex((c) => c.id === card.id);
    if (idx >= 0) {
      cards[idx] = card;
      this.saveMistakes(cards);
    }
    return card;
  },

  deleteMistake(id: string): boolean {
    const cards = this.getMistakes();
    const filtered = cards.filter((c) => c.id !== id);
    if (filtered.length === cards.length) return false;
    this.saveMistakes(filtered);
    return true;
  },

  // --- Local Games ---
  getLocalGames(): LocalGameRecord[] {
    return readJson<LocalGameRecord[]>('games.json', []);
  },

  saveLocalGame(game: LocalGameRecord): LocalGameRecord {
    const games = this.getLocalGames();
    const idx = games.findIndex((g) => g.id === game.id);
    if (idx >= 0) games[idx] = game;
    else games.unshift(game);
    writeJsonAtomic('games.json', games.slice(0, 500));
    return game;
  },

  // --- Elo History ---
  getEloHistory(): EloSnapshot[] {
    return readJson<EloSnapshot[]>('eloHistory.json', []);
  },

  appendEloSnapshot(snapshot: Omit<EloSnapshot, 'id'>): EloSnapshot {
    const history = this.getEloHistory();
    const entry: EloSnapshot = { id: crypto.randomUUID(), ...snapshot };
    history.push(entry);
    history.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    writeJsonAtomic('eloHistory.json', history.slice(-2000));
    return entry;
  },

  // --- Chess.com Profile & Games ---
  getChessComProfile(): ChessComProfile | null {
    return readJson<ChessComProfile | null>('chesscomProfile.json', null);
  },

  saveChessComProfile(profile: ChessComProfile | null): void {
    writeJsonAtomic('chesscomProfile.json', profile);
  },

  getChessComGames(): ChessComGameRecord[] {
    return readJson<ChessComGameRecord[]>('chesscomGames.json', []);
  },

  saveChessComGames(games: ChessComGameRecord[]): void {
    games.sort((a, b) => b.endTime - a.endTime);
    writeJsonAtomic('chesscomGames.json', games);
  },

  updateChessComGame(updated: ChessComGameRecord): void {
    const games = this.getChessComGames();
    const idx = games.findIndex((g) => g.id === updated.id);
    if (idx >= 0) {
      games[idx] = updated;
      this.saveChessComGames(games);
    }
  },

  // --- Coach Plan & Check-In Journal ---
  getCoachState(): CoachStateStore {
    return readJson<CoachStateStore>('coachState.json', {
      activePlan: null,
      archivedPlans: [],
      checkIns: [],
    });
  },

  saveCoachState(state: CoachStateStore): void {
    writeJsonAtomic('coachState.json', state);
  },

  // --- Coach Chat History ---
  getCoachChat(): CoachChatMessage[] {
    return readJson<CoachChatMessage[]>('coachChat.json', []);
  },

  saveCoachChat(messages: CoachChatMessage[]): void {
    writeJsonAtomic('coachChat.json', messages.slice(-100));
  },

  clearCoachChat(): void {
    writeJsonAtomic('coachChat.json', []);
  },
};
