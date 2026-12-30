import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalizeFenForDedup } from '../srs/sm2.js';
import { buildPositionalCue } from '../analysis/positionalCue.js';
import type {
  ChessComGameRecord,
  ChessComProfile,
  CoachChatMessage,
  CoachStateStore,
  DrillStreakStats,
  EloSnapshot,
  LocalGameRecord,
  MistakeCard,
  OpeningAttemptRecord,
  RepertoireVariation,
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

  getDrillStreaks(): DrillStreakStats {
    const saved = this.getSettings().drillStreaks;
    return {
      noHintCurrent: saved?.noHintCurrent ?? 0,
      noHintBest: saved?.noHintBest ?? 0,
      withHintCurrent: saved?.withHintCurrent ?? 0,
      withHintBest: saved?.withHintBest ?? 0,
    };
  },

  saveDrillStreaks(streaks: DrillStreakStats): DrillStreakStats {
    this.updateSettings({ drillStreaks: streaks });
    return streaks;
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
    const positionalCue = input.positionalCue ?? buildPositionalCue(input);

    if (existingIdx >= 0) {
      const existing = cards[existingIdx];
      const updated: MistakeCard = {
        ...existing,
        ...input,
        positionalCue,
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
      positionalCue,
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

  // --- Opening Repertoire Variations (Spaced Repetition) ---
  getRepertoire(): RepertoireVariation[] {
    return readJson<RepertoireVariation[]>('repertoire.json', []);
  },

  saveRepertoire(items: RepertoireVariation[]): void {
    writeJsonAtomic('repertoire.json', items);
  },

  upsertRepertoireVariation(
    input: Omit<
      RepertoireVariation,
      | 'id'
      | 'repetitions'
      | 'intervalDays'
      | 'easeFactor'
      | 'nextReviewAt'
      | 'lastReviewedAt'
      | 'timesPlayed'
      | 'timesPassed'
      | 'bestAccuracy'
      | 'createdAt'
    > & {
      nextReviewAt?: string;
      intervalDays?: number;
      repetitions?: number;
      timesPlayed?: number;
      timesPassed?: number;
      bestAccuracy?: number;
    },
  ): RepertoireVariation {
    const items = this.getRepertoire();
    const moveKey = input.moves.map((m) => m.uci).join(' ');
    const existingIdx = items.findIndex(
      (v) =>
        v.playerColor === input.playerColor &&
        ((v.parentOpeningId === input.parentOpeningId && v.variationName === input.variationName) ||
          v.moves.map((m) => m.uci).join(' ') === moveKey),
    );

    const nowIso = new Date().toISOString();

    if (existingIdx >= 0) {
      const existing = items[existingIdx];
      const updated: RepertoireVariation = {
        ...existing,
        ...input,
        id: existing.id,
        repetitions: input.repetitions ?? existing.repetitions,
        intervalDays: input.intervalDays ?? existing.intervalDays,
        easeFactor: existing.easeFactor,
        nextReviewAt: input.nextReviewAt ?? existing.nextReviewAt,
        timesPlayed: input.timesPlayed ?? existing.timesPlayed,
        timesPassed: input.timesPassed ?? existing.timesPassed,
        bestAccuracy: Math.max(existing.bestAccuracy, input.bestAccuracy ?? 0),
        createdAt: existing.createdAt,
      };
      items[existingIdx] = updated;
      this.saveRepertoire(items);
      return updated;
    }

    const created: RepertoireVariation = {
      id: crypto.randomUUID(),
      parentOpeningId: input.parentOpeningId,
      openingName: input.openingName,
      variationName: input.variationName,
      eco: input.eco,
      playerColor: input.playerColor,
      source: input.source,
      catalogOpeningId: input.catalogOpeningId,
      branchPly: input.branchPly,
      triggerMoveSan: input.triggerMoveSan,
      triggerMoveUci: input.triggerMoveUci,
      whyOpponentPlaysIt: input.whyOpponentPlaysIt,
      moves: input.moves,
      repetitions: input.repetitions ?? 0,
      intervalDays: input.intervalDays ?? 0,
      easeFactor: 2.5,
      nextReviewAt: input.nextReviewAt ?? nowIso,
      timesPlayed: input.timesPlayed ?? 0,
      timesPassed: input.timesPassed ?? 0,
      bestAccuracy: input.bestAccuracy ?? 0,
      createdAt: nowIso,
    };
    items.unshift(created);
    this.saveRepertoire(items);
    return created;
  },

  updateRepertoireVariation(variation: RepertoireVariation): RepertoireVariation {
    const items = this.getRepertoire();
    const idx = items.findIndex((v) => v.id === variation.id);
    if (idx >= 0) {
      items[idx] = variation;
      this.saveRepertoire(items);
    }
    return variation;
  },

  deleteRepertoireVariation(id: string): boolean {
    const items = this.getRepertoire();
    const filtered = items.filter((v) => v.id !== id);
    if (filtered.length === items.length) return false;
    this.saveRepertoire(filtered);
    return true;
  },

  // --- Opening Practice Attempts (Tried vs Perfect) ---
  getOpeningAttempts(): OpeningAttemptRecord[] {
    return readJson<OpeningAttemptRecord[]>('openingAttempts.json', []);
  },

  upsertOpeningAttempt(input: {
    sessionId: string;
    openingId: string;
    playerColor: 'w' | 'b';
    perfect: boolean;
    source: 'drill' | 'variation' | 'play';
    createdAt?: string;
  }): OpeningAttemptRecord {
    const list = this.getOpeningAttempts();
    const nowIso = new Date().toISOString();
    const idx = list.findIndex((a) => a.sessionId === input.sessionId);

    if (idx >= 0) {
      const existing = list[idx];
      const updated: OpeningAttemptRecord = {
        ...existing,
        openingId: input.openingId,
        playerColor: input.playerColor,
        perfect: existing.perfect || input.perfect,
        updatedAt: nowIso,
      };
      list[idx] = updated;
      writeJsonAtomic('openingAttempts.json', list.slice(0, 5000));
      return updated;
    }

    const created: OpeningAttemptRecord = {
      sessionId: input.sessionId,
      openingId: input.openingId,
      playerColor: input.playerColor,
      perfect: input.perfect,
      source: input.source,
      createdAt: input.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    list.unshift(created);
    writeJsonAtomic('openingAttempts.json', list.slice(0, 5000));
    return created;
  },
};
