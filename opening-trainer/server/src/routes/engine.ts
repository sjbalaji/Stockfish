import crypto from 'node:crypto';
import { Router } from 'express';
import { Chess } from 'chess.js';
import { enginePool, getPresetById } from '../engine/enginePool.js';
import { getBookMoveForOpening, getOpeningById } from '../openings/catalog.js';
import { isLocalGamePerfect } from '../openings/practiceStats.js';
import { evaluateSingleMove, extractAcceptedMovesUci } from '../analysis/classifier.js';
import { buildHintComparison, explainWhyMove } from '../analysis/whyMove.js';
import { summarizeEvaluations, updateSparringElo } from '../rating/elo.js';
import { store } from '../storage/store.js';
import type { EngineAnalysis, FeedbackMode, LocalGameRecord, MoveEvaluation, PlayerColor } from '../types.js';

export const engineRouter = Router();

engineRouter.post('/hint', async (req, res) => {
  const { fen, openingId, movesUci = [], depth = 14 } = req.body as {
    fen?: string;
    openingId?: string;
    movesUci?: string[];
    depth?: number;
  };
  if (!fen) {
    res.status(400).json({ error: 'fen is required' });
    return;
  }

  const analysis = await enginePool.analyzePosition(fen, { depth, multipv: 4 });
  const book = openingId ? getBookMoveForOpening(openingId, movesUci) : null;
  const hint = buildHintComparison({
    analysis,
    bookMove: book ? { uci: book.move.uci, san: book.move.san, comment: book.move.comment } : null,
  });

  res.json({ hint });
});

engineRouter.post('/explain-move', (req, res) => {
  const { fenBefore, moveUci, pvSan, bookComment } = req.body as {
    fenBefore?: string;
    moveUci?: string;
    pvSan?: string[];
    bookComment?: string;
  };
  if (!fenBefore || !moveUci) {
    res.status(400).json({ error: 'fenBefore and moveUci are required' });
    return;
  }
  const rationale = explainWhyMove({ fenBefore, moveUci, pvSan, bookComment });
  res.json({ rationale });
});

engineRouter.post('/analyze', async (req, res) => {
  const { fen, depth = 15, multipv = 3 } = req.body as {
    fen: string;
    depth?: number;
    multipv?: number;
  };
  if (!fen) {
    res.status(400).json({ error: 'fen is required' });
    return;
  }
  const analysis = await enginePool.analyzePosition(fen, { depth, multipv });
  res.json(analysis);
});

engineRouter.post('/move', async (req, res) => {
  const {
    fen,
    presetId = 'club_1400',
    openingId,
    movesUci = [],
    stayInBook = true,
  } = req.body as {
    fen: string;
    presetId?: string;
    openingId?: string;
    movesUci?: string[];
    stayInBook?: boolean;
  };

  if (!fen) {
    res.status(400).json({ error: 'fen is required' });
    return;
  }

  // If stayInBook is enabled and we're still on the chosen opening line, reply with the book move
  if (stayInBook && openingId) {
    const book = getBookMoveForOpening(openingId, movesUci);
    if (book) {
      const chess = new Chess(fen);
      const from = book.move.uci.slice(0, 2);
      const to = book.move.uci.slice(2, 4);
      const promotion = book.move.uci.length >= 5 ? book.move.uci[4] : undefined;
      try {
        const applied = chess.move({ from, to, promotion });
        if (applied) {
          res.json({
            moveUci: book.move.uci,
            moveSan: applied.san,
            isBook: true,
            bookComment: book.move.comment,
            fenAfter: chess.fen(),
          });
          return;
        }
      } catch {
        // Fall through to Stockfish
      }
    }
  }

  const reply = await enginePool.getOpponentMove(fen, presetId);
  const chess = new Chess(fen);
  const from = reply.moveUci.slice(0, 2);
  const to = reply.moveUci.slice(2, 4);
  const promotion = reply.moveUci.length >= 5 ? reply.moveUci[4] : undefined;
  chess.move({ from, to, promotion });

  res.json({
    moveUci: reply.moveUci,
    moveSan: reply.moveSan,
    isBook: false,
    fenAfter: chess.fen(),
    preset: reply.preset,
  });
});

engineRouter.post('/evaluate-move', async (req, res) => {
  const {
    ply,
    fenBefore,
    playedMoveUci,
    movesUciBefore = [],
    openingId,
    openingName,
    depth = 15,
    autoSaveMistake = true,
  } = req.body as {
    ply: number;
    fenBefore: string;
    playedMoveUci: string;
    movesUciBefore?: string[];
    openingId?: string;
    openingName?: string;
    depth?: number;
    autoSaveMistake?: boolean;
  };

  if (!fenBefore || !playedMoveUci) {
    res.status(400).json({ error: 'fenBefore and playedMoveUci are required' });
    return;
  }

  const { evaluation, analysisBefore } = await evaluateSingleMove({
    ply: ply ?? movesUciBefore.length + 1,
    fenBefore,
    playedMoveUci,
    movesUciBefore,
    preferredOpeningId: openingId,
    depth,
  });

  if (
    autoSaveMistake &&
    (evaluation.classification === 'mistake' || evaluation.classification === 'blunder')
  ) {
    const opening = openingId ? getOpeningById(openingId) : undefined;
    const lastOppUci = movesUciBefore.length > 0 ? movesUciBefore[movesUciBefore.length - 1] : undefined;
    const card = store.upsertMistake({
      fen: evaluation.fenBefore,
      playerColor: evaluation.playerColor,
      source: 'local',
      openingId: opening?.id ?? openingId ?? 'free-play',
      openingName: openingName ?? (opening ? `${opening.name}: ${opening.variation}` : 'Free Play'),
      eco: opening?.eco,
      lastOpponentMoveUci: lastOppUci,
      playedMoveUci: evaluation.playedMoveUci,
      playedMoveSan: evaluation.playedMoveSan,
      bestMoveUci: evaluation.bestMoveUci,
      bestMoveSan: evaluation.bestMoveSan,
      acceptedMovesUci: extractAcceptedMovesUci(analysisBefore, evaluation.playerColor),
      refutationPvUci: evaluation.refutationPvUci,
      refutationPvSan: evaluation.refutationPvSan,
      bestPvUci: evaluation.bestPvUci,
      bestPvSan: evaluation.bestPvSan,
      classification: evaluation.classification,
      evalDropCp: evaluation.evalDropCp,
      winProbDrop: evaluation.winProbDrop,
      explanation: evaluation.explanation,
    });
    evaluation.savedMistakeId = card.id;
  }

  res.json({ evaluation });
});

engineRouter.post('/review-game', async (req, res) => {
  const {
    openingId = 'free-play',
    openingName,
    playerColor,
    mode = 'play',
    feedbackMode = 'test',
    opponentPresetId = 'club_1400',
    result = 'incomplete',
    usedHintsOrUndo = false,
    movesUci = [],
    existingEvaluations,
    depth = 14,
  } = req.body as {
    openingId?: string;
    openingName?: string;
    playerColor: PlayerColor;
    mode?: 'drill' | 'play';
    feedbackMode?: FeedbackMode;
    opponentPresetId?: string;
    result?: 'win' | 'loss' | 'draw' | 'incomplete';
    usedHintsOrUndo?: boolean;
    movesUci: string[];
    existingEvaluations?: MoveEvaluation[];
    depth?: number;
  };

  if (!playerColor || !Array.isArray(movesUci) || movesUci.length === 0) {
    res.status(400).json({ error: 'playerColor and non-empty movesUci are required' });
    return;
  }

  const opening = getOpeningById(openingId);
  const resolvedName = openingName ?? (opening ? `${opening.name}: ${opening.variation}` : 'Custom Opening');
  const preset = getPresetById(opponentPresetId);

  const chess = new Chess();
  const movesSan: string[] = [];
  const evaluations: MoveEvaluation[] = [];

  const existingByPly = new Map((existingEvaluations ?? []).map((e) => [e.ply, e]));
  let prevAnalysis: EngineAnalysis | undefined;

  for (let i = 0; i < movesUci.length; i++) {
    const ply = i + 1;
    const uci = movesUci[i];
    const fenBefore = chess.fen();
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length >= 5 ? uci[4] : undefined;
    const applied = chess.move({ from, to, promotion });
    if (!applied) break;
    movesSan.push(applied.san);

    const existing = existingByPly.get(ply);
    if (existing && existing.playedMoveUci === uci) {
      evaluations.push(existing);
      prevAnalysis = undefined;
      continue;
    }

    const { evaluation, analysisBefore, analysisAfter } = await evaluateSingleMove({
      ply,
      fenBefore,
      playedMoveUci: uci,
      movesUciBefore: movesUci.slice(0, i),
      preferredOpeningId: opening?.id,
      depth,
      cachedAnalysisBefore: prevAnalysis,
    });
    prevAnalysis = analysisAfter;

    if (
      evaluation.playerColor === playerColor &&
      (evaluation.classification === 'mistake' || evaluation.classification === 'blunder')
    ) {
      const card = store.upsertMistake({
        fen: evaluation.fenBefore,
        playerColor,
        source: 'local',
        openingId: opening?.id ?? openingId,
        openingName: resolvedName,
        eco: opening?.eco,
        lastOpponentMoveUci: i > 0 ? movesUci[i - 1] : undefined,
        lastOpponentMoveSan: i > 0 ? movesSan[i - 1] : undefined,
        playedMoveUci: evaluation.playedMoveUci,
        playedMoveSan: evaluation.playedMoveSan,
        bestMoveUci: evaluation.bestMoveUci,
        bestMoveSan: evaluation.bestMoveSan,
        acceptedMovesUci: extractAcceptedMovesUci(analysisBefore, playerColor),
        refutationPvUci: evaluation.refutationPvUci,
        refutationPvSan: evaluation.refutationPvSan,
        bestPvUci: evaluation.bestPvUci,
        bestPvSan: evaluation.bestPvSan,
        classification: evaluation.classification,
        evalDropCp: evaluation.evalDropCp,
        winProbDrop: evaluation.winProbDrop,
        explanation: evaluation.explanation,
      });
      evaluation.savedMistakeId = card.id;
    }

    evaluations.push(evaluation);
  }

  const summary = summarizeEvaluations(evaluations, playerColor, preset.elo);
  const settings = store.getSettings();
  const rated = mode === 'play' && !usedHintsOrUndo && result !== 'incomplete';

  let sparringEloBefore: number | undefined;
  let sparringEloAfter: number | undefined;
  let eloDelta = 0;

  if (rated && (result === 'win' || result === 'loss' || result === 'draw')) {
    sparringEloBefore = settings.sparringElo;
    const eloRes = updateSparringElo({
      currentElo: settings.sparringElo,
      opponentElo: preset.elo,
      result,
      gamesPlayed: settings.sparringGamesPlayed,
    });
    sparringEloAfter = eloRes.newElo;
    eloDelta = eloRes.delta;
    store.updateSettings({
      sparringElo: eloRes.newElo,
      sparringGamesPlayed: settings.sparringGamesPlayed + 1,
    });
    store.appendEloSnapshot({
      timestamp: new Date().toISOString(),
      source: 'trainer_sparring',
      elo: eloRes.newElo,
      openingAccuracy: summary.openingAccuracy,
      openingName: resolvedName,
    });
  }

  // Always log opening performance Elo snapshot so progress tracks every study session
  const gameId = crypto.randomUUID();
  store.appendEloSnapshot({
    timestamp: new Date().toISOString(),
    source: 'trainer_opening',
    elo: summary.estimatedOpeningElo,
    openingAccuracy: summary.openingAccuracy,
    openingName: resolvedName,
    gameId,
  });

  const record: LocalGameRecord = {
    id: gameId,
    createdAt: new Date().toISOString(),
    openingId: opening?.id ?? openingId,
    openingName: resolvedName,
    playerColor,
    mode,
    feedbackMode,
    opponentPresetId: preset.id,
    opponentElo: preset.elo,
    result,
    rated,
    usedHintsOrUndo,
    movesUci,
    movesSan,
    evaluations,
    openingAccuracy: summary.openingAccuracy,
    overallAccuracy: summary.overallAccuracy,
    estimatedOpeningElo: summary.estimatedOpeningElo,
    sparringEloBefore,
    sparringEloAfter,
    mistakesCount: summary.mistakesCount,
    blundersCount: summary.blundersCount,
    inaccuraciesCount: summary.inaccuraciesCount,
  };

  store.saveLocalGame(record);
  if (record.openingId && record.openingId !== 'free-play') {
    store.upsertOpeningAttempt({
      sessionId: `game:${record.id}`,
      openingId: record.openingId,
      playerColor: record.playerColor,
      perfect: isLocalGamePerfect(record),
      source: record.mode === 'drill' ? 'drill' : 'play',
      createdAt: record.createdAt,
    });
  }

  res.json({
    game: record,
    eloDelta,
    currentSparringElo: store.getSettings().sparringElo,
  });
});
