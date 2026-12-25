import { Chess } from 'chess.js';
import {
  evaluateSingleMove,
  extractAcceptedMovesUci,
} from '../analysis/classifier.js';
import { summarizeEvaluations } from '../rating/elo.js';
import { store } from '../storage/store.js';
import type {
  ChessComGameRecord,
  EngineAnalysis,
  LocalGameRecord,
  MistakeCard,
  MoveEvaluation,
  OpeningPerformanceStat,
  PlayerColor,
} from '../types.js';

export interface AnalyzeGameOptions {
  maxPlies?: number; // Default 28 (14 full moves) for fast opening scans; 0 = full game
  depth?: number;
  autoSaveMistakes?: boolean;
}

export async function analyzeChessComGame(
  game: ChessComGameRecord,
  opts: AnalyzeGameOptions = {},
): Promise<{
  game: ChessComGameRecord;
  extractedMistakes: MistakeCard[];
}> {
  const maxPlies = opts.maxPlies === undefined ? 28 : opts.maxPlies;
  const depth = opts.depth ?? 13;
  const autoSaveMistakes = opts.autoSaveMistakes ?? true;

  const limit = maxPlies > 0 ? Math.min(game.movesUci.length, maxPlies) : game.movesUci.length;
  const chess = new Chess();
  const evaluations: MoveEvaluation[] = [];
  const extractedMistakes: MistakeCard[] = [];

  let prevAnalysis: EngineAnalysis | undefined;

  for (let i = 0; i < limit; i++) {
    const moveUci = game.movesUci[i];
    const fenBefore = chess.fen();
    const movesUciBefore = game.movesUci.slice(0, i);

    const { evaluation, analysisBefore, analysisAfter } = await evaluateSingleMove({
      ply: i + 1,
      fenBefore,
      playedMoveUci: moveUci,
      movesUciBefore,
      preferredOpeningId: game.matchedCatalogId,
      depth,
      cachedAnalysisBefore: prevAnalysis,
    });

    prevAnalysis = analysisAfter;

    // Advance board
    const from = moveUci.slice(0, 2);
    const to = moveUci.slice(2, 4);
    const promotion = moveUci.length >= 5 ? moveUci[4] : undefined;
    chess.move({ from, to, promotion });

    if (
      autoSaveMistakes &&
      evaluation.playerColor === game.playerColor &&
      (evaluation.classification === 'mistake' || evaluation.classification === 'blunder')
    ) {
      const lastOppUci = movesUciBefore[movesUciBefore.length - 1];
      const card = store.upsertMistake({
        fen: evaluation.fenBefore,
        playerColor: game.playerColor,
        source: 'chesscom',
        sourceGameUrl: game.url,
        sourceOpponent: game.opponentUsername,
        sourceOpponentElo: game.opponentRating,
        sourceDate: game.dateIso,
        openingId: game.matchedCatalogId ?? 'chesscom-custom',
        openingName: game.openingName,
        eco: game.eco,
        lastOpponentMoveUci: lastOppUci,
        lastOpponentMoveSan: i > 0 ? game.movesSan[i - 1] : undefined,
        playedMoveUci: evaluation.playedMoveUci,
        playedMoveSan: evaluation.playedMoveSan,
        bestMoveUci: evaluation.bestMoveUci,
        bestMoveSan: evaluation.bestMoveSan,
        acceptedMovesUci: extractAcceptedMovesUci(analysisBefore, game.playerColor),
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
      extractedMistakes.push(card);
    }

    evaluations.push(evaluation);
  }

  const summary = summarizeEvaluations(evaluations, game.playerColor, game.opponentRating);

  const updated: ChessComGameRecord = {
    ...game,
    analyzed: true,
    analyzedAt: new Date().toISOString(),
    openingAccuracy: summary.openingAccuracy,
    overallAccuracy: summary.overallAccuracy,
    estimatedOpeningElo: summary.estimatedOpeningElo,
    evaluations,
    mistakesCount: summary.mistakesCount,
    blundersCount: summary.blundersCount,
    inaccuraciesCount: summary.inaccuraciesCount,
  };

  store.updateChessComGame(updated);

  return { game: updated, extractedMistakes };
}

export interface CoachingRecommendation {
  openingName: string;
  matchedCatalogId?: string;
  playerColor: PlayerColor;
  reason: string;
  games: number;
  winRate: number;
  avgOpeningAccuracy?: number;
  mistakesCount: number;
  priority: 'high' | 'medium';
}

export function buildOpeningReport(
  chessComGames: ChessComGameRecord[],
  localGames: LocalGameRecord[],
  mistakes: MistakeCard[],
): {
  stats: OpeningPerformanceStat[];
  recommendations: CoachingRecommendation[];
} {
  interface Bucket {
    openingName: string;
    eco: string;
    matchedCatalogId?: string;
    playerColor: PlayerColor;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    accSum: number;
    analyzedGames: number;
    hasChessCom: boolean;
    hasLocal: boolean;
  }

  const buckets = new Map<string, Bucket>();

  const touch = (
    key: string,
    init: Omit<Bucket, 'games' | 'wins' | 'draws' | 'losses' | 'accSum' | 'analyzedGames'>,
  ): Bucket => {
    const existing = buckets.get(key);
    if (existing) return existing;
    const b: Bucket = {
      ...init,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      accSum: 0,
      analyzedGames: 0,
    };
    buckets.set(key, b);
    return b;
  };

  for (const g of chessComGames) {
    const normName = g.openingName || 'Unknown Opening';
    const key = `${normName.toLowerCase()}__${g.playerColor}`;
    const b = touch(key, {
      openingName: normName,
      eco: g.eco,
      matchedCatalogId: g.matchedCatalogId,
      playerColor: g.playerColor,
      hasChessCom: true,
      hasLocal: false,
    });
    b.hasChessCom = true;
    b.games++;
    if (g.result === 'win') b.wins++;
    else if (g.result === 'draw') b.draws++;
    else b.losses++;
    if (g.analyzed && typeof g.openingAccuracy === 'number') {
      b.accSum += g.openingAccuracy;
      b.analyzedGames++;
    }
  }

  for (const g of localGames) {
    const normName = g.openingName || 'Custom Opening';
    const key = `${normName.toLowerCase()}__${g.playerColor}`;
    const b = touch(key, {
      openingName: normName,
      eco: '',
      matchedCatalogId: g.openingId,
      playerColor: g.playerColor,
      hasChessCom: false,
      hasLocal: true,
    });
    b.hasLocal = true;
    b.games++;
    if (g.result === 'win') b.wins++;
    else if (g.result === 'draw') b.draws++;
    else if (g.result === 'loss') b.losses++;
    if (typeof g.openingAccuracy === 'number') {
      b.accSum += g.openingAccuracy;
      b.analyzedGames++;
    }
  }

  const stats: OpeningPerformanceStat[] = [...buckets.values()]
    .map((b) => {
      const mistakesFound = mistakes.filter(
        (m) =>
          m.playerColor === b.playerColor &&
          (m.openingName.toLowerCase() === b.openingName.toLowerCase() ||
            (b.matchedCatalogId && m.openingId === b.matchedCatalogId)),
      ).length;

      const decided = b.wins + b.losses + b.draws;
      const winRate = decided > 0 ? Math.round(((b.wins + 0.5 * b.draws) / decided) * 100) : 0;

      return {
        openingName: b.openingName,
        eco: b.eco,
        matchedCatalogId: b.matchedCatalogId,
        playerColor: b.playerColor,
        games: b.games,
        wins: b.wins,
        draws: b.draws,
        losses: b.losses,
        winRate,
        avgOpeningAccuracy: b.analyzedGames > 0 ? Math.round((b.accSum / b.analyzedGames) * 10) / 10 : undefined,
        analyzedGames: b.analyzedGames,
        mistakesFound,
        source: (b.hasChessCom && b.hasLocal ? 'combined' : b.hasChessCom ? 'chesscom' : 'local') as
          | 'chesscom'
          | 'local'
          | 'combined',
      };
    })
    .sort((a, b) => b.games - a.games);

  // Build prioritized coaching recommendations
  const recommendations: CoachingRecommendation[] = [];
  for (const s of stats) {
    if (s.games < 2 && s.mistakesFound === 0) continue;
    const isLowWinRate = s.games >= 3 && s.winRate < 46;
    const isLowAcc = typeof s.avgOpeningAccuracy === 'number' && s.avgOpeningAccuracy < 76;
    const hasMistakes = s.mistakesFound >= 2;

    if (isLowWinRate || isLowAcc || hasMistakes) {
      const colorWord = s.playerColor === 'w' ? 'White' : 'Black';
      const reasons: string[] = [];
      if (isLowWinRate) reasons.push(`${s.winRate}% score across ${s.games} games`);
      if (isLowAcc) reasons.push(`${s.avgOpeningAccuracy}% opening accuracy`);
      if (s.mistakesFound > 0) reasons.push(`${s.mistakesFound} saved opening mistake${s.mistakesFound > 1 ? 's' : ''}`);

      recommendations.push({
        openingName: s.openingName,
        matchedCatalogId: s.matchedCatalogId,
        playerColor: s.playerColor,
        reason: `As ${colorWord}: ${reasons.join(' • ')}. Focus here for fast rating gains.`,
        games: s.games,
        winRate: s.winRate,
        avgOpeningAccuracy: s.avgOpeningAccuracy,
        mistakesCount: s.mistakesFound,
        priority: isLowWinRate && (isLowAcc || hasMistakes) ? 'high' : 'medium',
      });
    }
  }

  recommendations.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
    return b.mistakesCount - a.mistakesCount || a.winRate - b.winRate;
  });

  return {
    stats,
    recommendations: recommendations.slice(0, 6),
  };
}
