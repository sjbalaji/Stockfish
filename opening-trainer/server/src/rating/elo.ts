import type { MoveEvaluation, PlayerColor } from '../types.js';

export function updateSparringElo(params: {
  currentElo: number;
  opponentElo: number;
  result: 'win' | 'draw' | 'loss';
  gamesPlayed: number;
}): { newElo: number; delta: number; expectedScore: number } {
  const { currentElo, opponentElo, result, gamesPlayed } = params;
  const k = gamesPlayed < 15 ? 32 : 20;
  const expectedScore = 1 / (1 + Math.pow(10, (opponentElo - currentElo) / 400));
  const actualScore = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const delta = Math.round(k * (actualScore - expectedScore));
  const newElo = Math.max(400, Math.min(3200, currentElo + delta));
  return {
    newElo,
    delta: newElo - currentElo,
    expectedScore: Math.round(expectedScore * 1000) / 1000,
  };
}

/**
 * Estimates an Opening Performance Elo from move accuracy (0..100%).
 * Calibrated piecewise curve reflecting typical opening accuracy by Elo band:
 * 50% -> ~700, 65% -> ~1050, 75% -> ~1350, 82% -> ~1650, 88% -> ~1950, 93% -> ~2250, 97% -> ~2550, 100% -> ~2750.
 * Optionally blends slightly (20%) with opponent strength when playing real/calibrated opponents.
 */
export function estimateOpeningEloFromAccuracy(avgAccuracy: number, opponentElo?: number): number {
  const acc = Math.max(0, Math.min(100, avgAccuracy));

  const anchors: Array<[number, number]> = [
    [0, 400],
    [40, 580],
    [55, 820],
    [65, 1050],
    [75, 1350],
    [82, 1650],
    [88, 1950],
    [93, 2250],
    [97, 2550],
    [100, 2750],
  ];

  let baseElo = 1200;
  for (let i = 0; i < anchors.length - 1; i++) {
    const [a0, e0] = anchors[i];
    const [a1, e1] = anchors[i + 1];
    if (acc >= a0 && acc <= a1) {
      const t = (acc - a0) / (a1 - a0);
      baseElo = e0 + t * (e1 - e0);
      break;
    }
  }

  if (opponentElo && opponentElo >= 400 && opponentElo <= 3200) {
    // Gentle anchor toward opponent level so crushing a 700 doesn't claim 2600 immediately
    const blended = baseElo * 0.8 + Math.min(baseElo + 250, opponentElo + 150) * 0.2;
    return Math.round(Math.max(400, Math.min(2900, blended)));
  }

  return Math.round(baseElo);
}

export function summarizeEvaluations(
  evaluations: MoveEvaluation[],
  playerColor: PlayerColor,
  opponentElo?: number,
): {
  openingAccuracy: number;
  overallAccuracy: number;
  estimatedOpeningElo: number;
  mistakesCount: number;
  blundersCount: number;
  inaccuraciesCount: number;
} {
  const mine = evaluations.filter((e) => e.playerColor === playerColor);
  if (mine.length === 0) {
    return {
      openingAccuracy: 100,
      overallAccuracy: 100,
      estimatedOpeningElo: estimateOpeningEloFromAccuracy(80, opponentElo),
      mistakesCount: 0,
      blundersCount: 0,
      inaccuraciesCount: 0,
    };
  }

  const openingMoves = mine.filter((e) => e.ply <= 30);
  const openingPool = openingMoves.length > 0 ? openingMoves : mine;

  const avg = (arr: MoveEvaluation[]) =>
    Math.round((arr.reduce((sum, e) => sum + e.accuracy, 0) / arr.length) * 10) / 10;

  const openingAccuracy = avg(openingPool);
  const overallAccuracy = avg(mine);

  let inaccuraciesCount = 0;
  let mistakesCount = 0;
  let blundersCount = 0;
  for (const e of mine) {
    if (e.classification === 'inaccuracy') inaccuraciesCount++;
    else if (e.classification === 'mistake') mistakesCount++;
    else if (e.classification === 'blunder') blundersCount++;
  }

  return {
    openingAccuracy,
    overallAccuracy,
    estimatedOpeningElo: estimateOpeningEloFromAccuracy(openingAccuracy, opponentElo),
    mistakesCount,
    blundersCount,
    inaccuraciesCount,
  };
}
