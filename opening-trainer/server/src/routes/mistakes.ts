import { Router } from 'express';
import { Chess } from 'chess.js';
import { enginePool } from '../engine/enginePool.js';
import { expectedScoreForPlayer } from '../analysis/classifier.js';
import { buildPositionalCue } from '../analysis/positionalCue.js';
import {
  generateSingleCoachPositionalClue,
  getCoachCluePreprocessStatus,
  startCoachClueBatchPreprocessing,
} from '../coach/coachPositionalClues.js';
import { isCardDue, normalizeFenForDedup, scheduleSm2 } from '../srs/sm2.js';
import { store } from '../storage/store.js';
import type { MistakeCard } from '../types.js';

export const mistakesRouter = Router();

/**
 * Lazily backfills lastOpponentMoveUci / lastOpponentMoveSan for older saved cards
 * by replaying the matching Chess.com or local game once.
 */
function backfillLastOpponentMoves(cards: MistakeCard[]): MistakeCard[] {
  const needsBackfill = cards.some((c) => !c.lastOpponentMoveUci);
  if (!needsBackfill) return cards;

  const ccGames = store.getChessComGames();
  const localGames = store.getLocalGames();
  const ccByUrl = new Map(ccGames.map((g) => [g.url, g]));

  let changed = false;

  const findPrevMoveInGame = (
    movesUci: string[],
    targetNormFen: string,
  ): { uci: string; san: string } | null => {
    const chess = new Chess();
    let prev: { uci: string; san: string } | null = null;
    for (const uci of movesUci) {
      if (normalizeFenForDedup(chess.fen()) === targetNormFen) {
        return prev;
      }
      try {
        const m = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length >= 5 ? uci[4] : undefined,
        });
        if (!m) break;
        prev = { uci, san: m.san };
      } catch {
        break;
      }
    }
    return null;
  };

  for (const card of cards) {
    if (card.lastOpponentMoveUci) continue;
    let found: { uci: string; san: string } | null = null;

    if (card.sourceGameUrl) {
      const g = ccByUrl.get(card.sourceGameUrl);
      if (g) found = findPrevMoveInGame(g.movesUci, card.normalizedFen);
    }
    if (!found) {
      for (const g of localGames) {
        found = findPrevMoveInGame(g.movesUci, card.normalizedFen);
        if (found) break;
      }
    }

    if (found) {
      card.lastOpponentMoveUci = found.uci;
      card.lastOpponentMoveSan = found.san;
      changed = true;
    }
  }

  if (changed) {
    store.saveMistakes(cards);
  }
  return cards;
}

/**
 * Preprocesses & persists spoiler-free positional cues for every mistake card missing one.
 */
export function backfillPositionalCues(cards: MistakeCard[], force = false): {
  cards: MistakeCard[];
  updatedCount: number;
} {
  let updatedCount = 0;
  for (const card of cards) {
    if (force || !card.positionalCue) {
      card.positionalCue = buildPositionalCue(card);
      updatedCount += 1;
    }
  }
  if (updatedCount > 0) {
    store.saveMistakes(cards);
  }
  return { cards, updatedCount };
}

/**
 * Repairs cards that previously failed under old SM-2 logic (repetitions=0, timesSolved=0,
 * yet nextReviewAt pushed 1 day ahead) so missed puzzles stay Due now.
 */
function repairFailedDueDates(cards: MistakeCard[]): MistakeCard[] {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  let changed = false;
  for (const c of cards) {
    if (
      c.timesSeen > 0 &&
      c.repetitions === 0 &&
      c.timesSolved === 0 &&
      new Date(c.nextReviewAt).getTime() > now
    ) {
      c.intervalDays = 0;
      c.nextReviewAt = nowIso;
      changed = true;
    }
  }
  if (changed) {
    store.saveMistakes(cards);
  }
  return cards;
}

mistakesRouter.get('/', (req, res) => {
  const { source, color, classification } = req.query as {
    source?: string;
    color?: string;
    classification?: string;
  };
  let cards = repairFailedDueDates(
    backfillPositionalCues(backfillLastOpponentMoves(store.getMistakes())).cards,
  );
  if (source && source !== 'all') {
    cards = cards.filter((c) => c.source === source);
  }
  if (color === 'w' || color === 'b') {
    cards = cards.filter((c) => c.playerColor === color);
  }
  if (classification && classification !== 'all') {
    cards = cards.filter((c) => c.classification === classification);
  }

  const now = new Date();
  const dueCount = cards.filter((c) => isCardDue(c, now)).length;
  const masteredCount = cards.filter((c) => c.repetitions >= 3).length;

  res.json({
    mistakes: cards,
    dueCount,
    masteredCount,
    totalCount: cards.length,
    streaks: store.getDrillStreaks(),
  });
});

mistakesRouter.get('/due', (req, res) => {
  const { source } = req.query as { source?: string };
  const now = new Date();
  let due = store.getMistakes().filter((c) => isCardDue(c, now));
  if (source && source !== 'all') {
    due = due.filter((c) => c.source === source);
  }
  res.json({ mistakes: due, count: due.length });
});

mistakesRouter.post('/preprocess-cues', (req, res) => {
  const force = Boolean(req.body?.force);
  const all = store.getMistakes();
  const { updatedCount } = backfillPositionalCues(all, force);
  res.json({ totalCount: all.length, updatedCount });
});

mistakesRouter.post('/preprocess-coach-clues', (req, res) => {
  const { batchSize, concurrency, force } = (req.body ?? {}) as {
    batchSize?: number;
    concurrency?: number;
    force?: boolean;
  };
  const status = startCoachClueBatchPreprocessing({ batchSize, concurrency, force });
  res.json(status);
});

mistakesRouter.get('/preprocess-coach-clues/status', (_req, res) => {
  res.json(getCoachCluePreprocessStatus());
});

mistakesRouter.post('/:id/coach-clue', async (req, res) => {
  const force = Boolean(req.body?.force);
  try {
    const mistake = await generateSingleCoachPositionalClue(req.params.id, force);
    res.json({ mistake, coachPositionalClue: mistake.coachPositionalClue ?? '' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate Coach positional clue';
    res.status(msg.includes('not found') ? 404 : 502).json({ error: msg });
  }
});

mistakesRouter.post('/', (req, res) => {
  const body = req.body;
  if (!body?.fen || !body?.playedMoveUci || !body?.bestMoveUci) {
    res.status(400).json({ error: 'fen, playedMoveUci, and bestMoveUci are required' });
    return;
  }
  const card = store.upsertMistake({
    fen: body.fen,
    playerColor: body.playerColor ?? 'w',
    source: body.source ?? 'local',
    sourceGameUrl: body.sourceGameUrl,
    sourceOpponent: body.sourceOpponent,
    sourceOpponentElo: body.sourceOpponentElo,
    sourceDate: body.sourceDate,
    openingId: body.openingId ?? 'custom',
    openingName: body.openingName ?? 'Custom Position',
    eco: body.eco,
    playedMoveUci: body.playedMoveUci,
    playedMoveSan: body.playedMoveSan ?? body.playedMoveUci,
    bestMoveUci: body.bestMoveUci,
    bestMoveSan: body.bestMoveSan ?? body.bestMoveUci,
    acceptedMovesUci: body.acceptedMovesUci ?? [body.bestMoveUci],
    refutationPvUci: body.refutationPvUci ?? [],
    refutationPvSan: body.refutationPvSan ?? [],
    bestPvUci: body.bestPvUci ?? [body.bestMoveUci],
    bestPvSan: body.bestPvSan ?? [body.bestMoveSan ?? body.bestMoveUci],
    classification: body.classification ?? 'mistake',
    evalDropCp: body.evalDropCp ?? 150,
    winProbDrop: body.winProbDrop ?? 0.15,
    explanation: body.explanation ?? 'Saved mistake position for review.',
  });
  res.status(201).json({ mistake: card });
});

mistakesRouter.post('/streaks/event', (req, res) => {
  const { event } = (req.body ?? {}) as { event?: 'used_cue' | 'used_hint' | 'used_best' };
  const current = store.getDrillStreaks();
  if (event === 'used_best' || event === 'used_hint') {
    const next = store.saveDrillStreaks({
      ...current,
      noHintCurrent: 0,
      withHintCurrent: 0,
    });
    res.json({ streaks: next });
    return;
  }
  if (event === 'used_cue') {
    const next = store.saveDrillStreaks({
      ...current,
      noHintCurrent: 0,
    });
    res.json({ streaks: next });
    return;
  }
  res.status(400).json({ error: 'event must be "used_cue", "used_hint", or "used_best"' });
});

mistakesRouter.post('/:id/attempt', async (req, res) => {
  const { id } = req.params;
  const {
    moveUci,
    usedCue = false,
    usedHint = false,
    usedBest = false,
    countStreak = true,
  } = req.body as {
    moveUci: string;
    usedCue?: boolean;
    usedHint?: boolean;
    usedBest?: boolean;
    countStreak?: boolean;
  };

  const cards = store.getMistakes();
  const card = cards.find((c) => c.id === id);
  if (!card) {
    res.status(404).json({ error: 'Mistake card not found' });
    return;
  }

  const chess = new Chess(card.fen);
  const from = moveUci.slice(0, 2);
  const to = moveUci.slice(2, 4);
  const promotion = moveUci.length >= 5 ? moveUci[4] : undefined;
  const applied = chess.move({ from, to, promotion });
  if (!applied) {
    res.status(400).json({ error: 'Illegal move attempted' });
    return;
  }

  let passed = card.acceptedMovesUci.includes(moveUci) || moveUci === card.bestMoveUci;
  let feedback = passed
    ? `Great find! ${applied.san} solves the position cleanly.`
    : moveUci === card.playedMoveUci
      ? `That's the exact mistake (${card.playedMoveSan}) from before! ${card.explanation}`
      : `${applied.san} isn't the strongest here — let's check Stockfish...`;

  // If the user played an unlisted legal move (not the old blunder), verify live with Stockfish
  if (!passed && moveUci !== card.playedMoveUci) {
    const [beforeAnalysis, afterAnalysis] = await Promise.all([
      enginePool.analyzePosition(card.fen, { depth: 13, multipv: 1 }),
      enginePool.analyzePosition(chess.fen(), { depth: 13, multipv: 1 }),
    ]);
    const expBefore = expectedScoreForPlayer(beforeAnalysis.wdlWhite, card.playerColor);
    const expAfter = expectedScoreForPlayer(afterAnalysis.wdlWhite, card.playerColor);
    const drop = Math.max(0, expBefore - expAfter);

    if (drop <= 0.04) {
      passed = true;
      feedback = `Strong alternative! ${applied.san} is almost as strong as ${card.bestMoveSan}.`;
    } else {
      feedback = `${applied.san} still loses advantage (-${Math.round(drop * 100)}% win chance). Try finding ${card.bestMoveSan} or a sounder continuation!`;
    }
  }

  const updated = scheduleSm2(card, passed, usedHint, new Date(), usedBest);
  store.updateMistake(updated);

  // Update dual drill solve streaks:
  // 1. Clean Streak (no S, no H, no B)
  // 2. Positional Clue Streak (S allowed; no H, no B)
  // If H or B was used or attempt failed, BOTH streaks reset to 0.
  const prevStreaks = store.getDrillStreaks();
  let nextStreaks = { ...prevStreaks };
  if (usedBest || usedHint || !passed) {
    nextStreaks.noHintCurrent = 0;
    nextStreaks.withHintCurrent = 0;
  } else if (passed && countStreak) {
    nextStreaks.withHintCurrent += 1;
    nextStreaks.withHintBest = Math.max(nextStreaks.withHintBest, nextStreaks.withHintCurrent);
    if (usedCue) {
      nextStreaks.noHintCurrent = 0;
    } else {
      nextStreaks.noHintCurrent += 1;
      nextStreaks.noHintBest = Math.max(nextStreaks.noHintBest, nextStreaks.noHintCurrent);
    }
  }
  nextStreaks = store.saveDrillStreaks(nextStreaks);

  res.json({
    passed,
    feedback,
    attemptedSan: applied.san,
    mistake: updated,
    streaks: nextStreaks,
  });
});

mistakesRouter.delete('/:id', (req, res) => {
  const deleted = store.deleteMistake(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Mistake card not found' });
    return;
  }
  res.json({ deleted: true });
});
