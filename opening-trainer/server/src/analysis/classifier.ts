import { Chess } from 'chess.js';
import { enginePool } from '../engine/enginePool.js';
import { findMatchingBookMove, getBookMoveForOpening } from '../openings/catalog.js';
import { generateMoveExplanation } from './explainer.js';
import { explainWhyMove } from './whyMove.js';
import type {
  EngineAnalysis,
  MoveClassification,
  MoveEvaluation,
  PlayerColor,
  WdlScore,
} from '../types.js';

export function expectedScoreForPlayer(wdlWhite: WdlScore, playerColor: PlayerColor): number {
  const total = wdlWhite.win + wdlWhite.draw + wdlWhite.loss;
  if (total <= 0) return 0.5;
  const whiteScore = (wdlWhite.win + 0.5 * wdlWhite.draw) / total;
  return playerColor === 'w' ? whiteScore : 1 - whiteScore;
}

export function winProbDropToAccuracy(winProbDrop: number): number {
  const pctLoss = Math.max(0, winProbDrop * 100);
  if (pctLoss <= 0.1) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * pctLoss) - 3.1669;
  return Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
}

export function classifyMoveDelta(params: {
  isBookMove: boolean;
  isTopEngineMove: boolean;
  winProbDrop: number;
  mateBeforeWhite: number | null;
  mateAfterWhite: number | null;
  playerColor: PlayerColor;
}): MoveClassification {
  const { isBookMove, isTopEngineMove, winProbDrop, mateBeforeWhite, mateAfterWhite, playerColor } = params;

  if (isBookMove) return 'book';
  if (isTopEngineMove) return 'best';

  const sign = playerColor === 'w' ? 1 : -1;
  const mateBeforeMine = mateBeforeWhite !== null ? mateBeforeWhite * sign : null;
  const mateAfterMine = mateAfterWhite !== null ? mateAfterWhite * sign : null;

  // Allowing a forced mate when not already getting mated -> blunder
  if (mateAfterMine !== null && mateAfterMine < 0 && !(mateBeforeMine !== null && mateBeforeMine < 0)) {
    return 'blunder';
  }
  // Missing a forced mate when it drops out of a winning position -> blunder/mistake
  if (mateBeforeMine !== null && mateBeforeMine > 0 && (mateAfterMine === null || mateAfterMine <= 0)) {
    return winProbDrop > 0.12 ? 'blunder' : 'mistake';
  }

  if (winProbDrop <= 0.015) return 'best';
  if (winProbDrop <= 0.05) return 'good';
  if (winProbDrop <= 0.10) return 'inaccuracy';
  if (winProbDrop <= 0.20) return 'mistake';
  return 'blunder';
}

export function computeMoveEvaluationFromAnalyses(params: {
  ply: number;
  fenBefore: string;
  fenAfter: string;
  playedMoveUci: string;
  playedMoveSan: string;
  movesUciBefore: string[];
  analysisBefore: EngineAnalysis;
  analysisAfter: EngineAnalysis;
  preferredOpeningId?: string;
}): MoveEvaluation {
  const {
    ply,
    fenBefore,
    fenAfter,
    playedMoveUci,
    playedMoveSan,
    movesUciBefore,
    analysisBefore,
    analysisAfter,
    preferredOpeningId,
  } = params;

  const chessBefore = new Chess(fenBefore);
  const playerColor: PlayerColor = chessBefore.turn();

  const bookHit = findMatchingBookMove(movesUciBefore, playedMoveUci, preferredOpeningId);
  const expectedBook = getBookMoveForOpening(preferredOpeningId, movesUciBefore);

  const expBefore = expectedScoreForPlayer(analysisBefore.wdlWhite, playerColor);
  const expAfter = expectedScoreForPlayer(analysisAfter.wdlWhite, playerColor);
  const winProbDrop = Math.max(0, expBefore - expAfter);

  const sign = playerColor === 'w' ? 1 : -1;
  const evalBeforePlayer = analysisBefore.scoreCpWhite * sign;
  const evalAfterPlayer = analysisAfter.scoreCpWhite * sign;
  const evalDropCp = Math.max(0, Math.round(evalBeforePlayer - evalAfterPlayer));

  const isTopEngineMove = analysisBefore.bestMoveUci === playedMoveUci;
  const isBookMove = Boolean(bookHit && winProbDrop <= 0.06);

  const classification = classifyMoveDelta({
    isBookMove,
    isTopEngineMove,
    winProbDrop,
    mateBeforeWhite: analysisBefore.mateWhite,
    mateAfterWhite: analysisAfter.mateWhite,
    playerColor,
  });

  const accuracy = isBookMove ? 100 : winProbDropToAccuracy(winProbDrop);
  const topLineBefore = analysisBefore.lines[0];
  const topLineAfter = analysisAfter.lines[0];

  const refutationPvUci = topLineAfter?.pvUci.slice(0, 8) ?? [];
  const refutationPvSan = topLineAfter?.pvSan.slice(0, 8) ?? [];
  const bestPvUci = topLineBefore?.pvUci.slice(0, 8) ?? [analysisBefore.bestMoveUci].filter(Boolean);
  const bestPvSan = topLineBefore?.pvSan.slice(0, 8) ?? [analysisBefore.bestMoveSan].filter(Boolean);

  const explanation = generateMoveExplanation({
    fenBefore,
    fenAfter,
    playerColor,
    playedMoveUci,
    playedMoveSan,
    bestMoveUci: analysisBefore.bestMoveUci,
    bestMoveSan: analysisBefore.bestMoveSan,
    classification,
    mateBeforeWhite: analysisBefore.mateWhite,
    mateAfterWhite: analysisAfter.mateWhite,
    evalDropCp,
    refutationPvUci,
    refutationPvSan,
    bestPvUci,
    bestPvSan,
    bookMoveExpectedSan: expectedBook?.move.san,
    bookMoveComment: bookHit?.move.comment ?? expectedBook?.move.comment,
  });

  const playedMoveWhy = explainWhyMove({
    fenBefore,
    moveUci: playedMoveUci,
    pvSan: [playedMoveSan, ...refutationPvSan.slice(0, 4)],
    bookComment: bookHit?.move.comment,
  });

  const bestBookHit = analysisBefore.bestMoveUci
    ? findMatchingBookMove(movesUciBefore, analysisBefore.bestMoveUci, preferredOpeningId)
    : null;

  const bestMoveWhy = analysisBefore.bestMoveUci
    ? explainWhyMove({
        fenBefore,
        moveUci: analysisBefore.bestMoveUci,
        pvSan: bestPvSan,
        bookComment: bestBookHit?.move.comment ?? (expectedBook?.move.uci === analysisBefore.bestMoveUci ? expectedBook.move.comment : undefined),
      })
    : undefined;

  return {
    ply,
    fenBefore,
    fenAfter,
    playerColor,
    playedMoveUci,
    playedMoveSan,
    bestMoveUci: analysisBefore.bestMoveUci,
    bestMoveSan: analysisBefore.bestMoveSan,
    classification,
    evalBeforeCpWhite: analysisBefore.scoreCpWhite,
    evalAfterCpWhite: analysisAfter.scoreCpWhite,
    mateBeforeWhite: analysisBefore.mateWhite,
    mateAfterWhite: analysisAfter.mateWhite,
    wdlBeforeWhite: analysisBefore.wdlWhite,
    wdlAfterWhite: analysisAfter.wdlWhite,
    winProbDrop: Math.round(winProbDrop * 1000) / 1000,
    evalDropCp,
    accuracy,
    explanation,
    bookComment: bookHit?.move.comment,
    isBookMove,
    refutationPvUci,
    refutationPvSan,
    bestPvUci,
    bestPvSan,
    topLines: analysisBefore.lines,
    playedMoveWhy,
    bestMoveWhy,
  };
}

export async function evaluateSingleMove(params: {
  ply: number;
  fenBefore: string;
  playedMoveUci: string;
  movesUciBefore: string[];
  preferredOpeningId?: string;
  depth?: number;
  cachedAnalysisBefore?: EngineAnalysis;
}): Promise<{ evaluation: MoveEvaluation; analysisBefore: EngineAnalysis; analysisAfter: EngineAnalysis }> {
  const { ply, fenBefore, playedMoveUci, movesUciBefore, preferredOpeningId, depth = 15, cachedAnalysisBefore } = params;

  const chess = new Chess(fenBefore);
  const from = playedMoveUci.slice(0, 2);
  const to = playedMoveUci.slice(2, 4);
  const promotion = playedMoveUci.length >= 5 ? playedMoveUci[4] : undefined;
  const applied = chess.move({ from, to, promotion });
  if (!applied) {
    throw new Error(`Illegal move "${playedMoveUci}" for FEN "${fenBefore}"`);
  }
  const fenAfter = chess.fen();

  const analysisBefore =
    cachedAnalysisBefore ?? (await enginePool.analyzePosition(fenBefore, { depth, multipv: 3 }));
  const analysisAfter = await enginePool.analyzePosition(fenAfter, { depth, multipv: 3 });

  const evaluation = computeMoveEvaluationFromAnalyses({
    ply,
    fenBefore,
    fenAfter,
    playedMoveUci,
    playedMoveSan: applied.san,
    movesUciBefore,
    analysisBefore,
    analysisAfter,
    preferredOpeningId,
  });

  return { evaluation, analysisBefore, analysisAfter };
}

export function extractAcceptedMovesUci(analysisBefore: EngineAnalysis, playerColor: PlayerColor): string[] {
  const accepted = new Set<string>();
  if (analysisBefore.bestMoveUci) accepted.add(analysisBefore.bestMoveUci);

  const bestExp = expectedScoreForPlayer(analysisBefore.wdlWhite, playerColor);
  for (const line of analysisBefore.lines) {
    const moveUci = line.pvUci[0];
    if (!moveUci) continue;
    const lineExp = expectedScoreForPlayer(line.wdlWhite, playerColor);
    if (bestExp - lineExp <= 0.04) {
      accepted.add(moveUci);
    }
  }
  return [...accepted];
}
