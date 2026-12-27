import crypto from 'node:crypto';
import { buildOpeningReport } from '../chesscom/analyzer.js';
import { OPENING_CATALOG, getOpeningById } from '../openings/catalog.js';
import { OPPONENT_PRESETS } from '../engine/enginePool.js';
import { store } from '../storage/store.js';
import type {
  ChessComGameRecord,
  ChessComProfile,
  CoachCheckIn,
  CoachColorBreakdown,
  CoachInsightItem,
  CoachMistakeItem,
  CoachOpeningLeakDetail,
  CoachPlan,
  CoachPlanTask,
  CoachPlaystyleMetrics,
  CoachResponse,
  LocalGameRecord,
  MistakeCard,
  OpeningPerformanceStat,
  PlayerColor,
  TrainerSettings,
} from '../types.js';

function getPrimaryTimeClassAndRating(
  profile: ChessComProfile | null,
  ccGames: ChessComGameRecord[],
): { timeClass: 'rapid' | 'blitz' | 'bullet' | 'daily'; rating: number | null } {
  const counts: Record<'rapid' | 'blitz' | 'bullet' | 'daily', number> = {
    rapid: 0,
    blitz: 0,
    bullet: 0,
    daily: 0,
  };
  for (const g of ccGames) {
    if (g.timeClass === 'rapid' || g.timeClass === 'blitz' || g.timeClass === 'bullet' || g.timeClass === 'daily') {
      counts[g.timeClass]++;
    }
  }
  const ordered: Array<'rapid' | 'blitz' | 'bullet' | 'daily'> = ['rapid', 'blitz', 'bullet', 'daily'];
  ordered.sort((a, b) => counts[b] - counts[a]);
  const primary = counts[ordered[0]] > 0 ? ordered[0] : 'rapid';
  const rating =
    profile?.stats[primary]?.current ??
    profile?.stats.rapid?.current ??
    profile?.stats.blitz?.current ??
    ccGames.find((g) => g.rated && g.playerRating > 0)?.playerRating ??
    null;

  return { timeClass: primary, rating };
}

function didPlayerCastleByMove10(game: ChessComGameRecord): boolean {
  const limit = Math.min(game.movesSan.length, 20);
  for (let i = 0; i < limit; i++) {
    const moveColor: PlayerColor = i % 2 === 0 ? 'w' : 'b';
    if (moveColor !== game.playerColor) continue;
    if (game.movesSan[i].startsWith('O-O')) return true;
  }
  return false;
}

function scorePct(games: Array<{ result: 'win' | 'loss' | 'draw' | 'incomplete' }>): number {
  const decided = games.filter((g) => g.result !== 'incomplete');
  if (decided.length === 0) return 0;
  const pts = decided.reduce((s, g) => s + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0);
  return Math.round((pts / decided.length) * 100);
}

export function computeCoachMetrics(
  profile: ChessComProfile | null,
  ccGames: ChessComGameRecord[],
  localGames: LocalGameRecord[],
  mistakes: MistakeCard[],
): CoachPlaystyleMetrics {
  const whiteCc = ccGames.filter((g) => g.playerColor === 'w');
  const blackCc = ccGames.filter((g) => g.playerColor === 'b');

  // If no Chess.com games yet, fall back to local games for basic stats
  const whitePool = ccGames.length > 0 ? whiteCc : localGames.filter((g) => g.playerColor === 'w');
  const blackPool = ccGames.length > 0 ? blackCc : localGames.filter((g) => g.playerColor === 'b');

  // Castling discipline across Chess.com games with at least 16 plies
  const longEnough = ccGames.filter((g) => g.movesSan.length >= 16);
  let castleByMove10Rate: number | null = null;
  let castleByMove10WinRate: number | null = null;
  let noCastleByMove10WinRate: number | null = null;

  if (longEnough.length >= 4) {
    const castled = longEnough.filter(didPlayerCastleByMove10);
    const uncastled = longEnough.filter((g) => !didPlayerCastleByMove10(g));
    castleByMove10Rate = Math.round((castled.length / longEnough.length) * 100);
    if (castled.length >= 2) castleByMove10WinRate = scorePct(castled);
    if (uncastled.length >= 2) noCastleByMove10WinRate = scorePct(uncastled);
  }

  // Opening mistake timing (moves 1-6 vs 7-14) across analyzed Chess.com games + local games
  let earlyOpeningMistakes = 0;
  let lateOpeningMistakes = 0;
  const analyzedCc = ccGames.filter((g) => g.analyzed && g.evaluations && g.evaluations.length > 0);
  for (const g of analyzedCc) {
    for (const ev of g.evaluations ?? []) {
      if (ev.playerColor !== g.playerColor) continue;
      if (ev.classification !== 'mistake' && ev.classification !== 'blunder') continue;
      if (ev.ply <= 12) earlyOpeningMistakes++;
      else if (ev.ply <= 28) lateOpeningMistakes++;
    }
  }
  for (const g of localGames) {
    for (const ev of g.evaluations) {
      if (ev.playerColor !== g.playerColor) continue;
      if (ev.classification !== 'mistake' && ev.classification !== 'blunder') continue;
      if (ev.ply <= 12) earlyOpeningMistakes++;
      else if (ev.ply <= 28) lateOpeningMistakes++;
    }
  }

  // Tactical vs positional mistake share from Mistake Bank explanations
  let tacticalBlunderShare: number | null = null;
  if (mistakes.length >= 2) {
    const tacticalCount = mistakes.filter((m) =>
      /(hangs|mate|tactical|material|winning a)/i.test(m.explanation),
    ).length;
    tacticalBlunderShare = Math.round((tacticalCount / mistakes.length) * 100);
  }

  // Recent momentum (newest 10 Chess.com games vs previous 20)
  const { timeClass: primaryTimeClass } = getPrimaryTimeClassAndRating(profile, ccGames);
  const ratedPrimary = ccGames.filter((g) => g.rated && g.timeClass === primaryTimeClass);
  let recent10WinRate: number | null = null;
  let previous20WinRate: number | null = null;
  let recentRatingDelta: number | null = null;

  if (ccGames.length >= 6) {
    recent10WinRate = scorePct(ccGames.slice(0, Math.min(10, ccGames.length)));
    if (ccGames.length >= 16) {
      previous20WinRate = scorePct(ccGames.slice(10, 30));
    }
  }
  if (ratedPrimary.length >= 4) {
    const newest = ratedPrimary[0].playerRating;
    const compareIdx = Math.min(ratedPrimary.length - 1, 14);
    const older = ratedPrimary[compareIdx].playerRating;
    if (newest > 0 && older > 0) {
      recentRatingDelta = newest - older;
    }
  }

  // Average opening accuracy + blunder/mistake control telemetry across analyzed Chess.com + local games
  const analyzedPool: Array<{
    ts: number;
    openingAcc: number;
    overallAcc?: number;
    blunders: number;
    mistakes: number;
    inaccuracies: number;
  }> = [
    ...analyzedCc
      .filter((g) => typeof g.openingAccuracy === 'number')
      .map((g) => ({
        ts: new Date(g.dateIso).getTime(),
        openingAcc: g.openingAccuracy!,
        overallAcc: g.overallAccuracy,
        blunders: g.blundersCount ?? 0,
        mistakes: g.mistakesCount ?? 0,
        inaccuracies: g.inaccuraciesCount ?? 0,
      })),
    ...localGames
      .filter((g) => typeof g.openingAccuracy === 'number')
      .map((g) => ({
        ts: new Date(g.createdAt).getTime(),
        openingAcc: g.openingAccuracy,
        overallAcc: g.overallAccuracy,
        blunders: g.blundersCount ?? 0,
        mistakes: g.mistakesCount ?? 0,
        inaccuracies: g.inaccuraciesCount ?? 0,
      })),
  ].sort((a, b) => b.ts - a.ts);

  const analyzedSampleSize = analyzedPool.length;
  const avgOpeningAccuracy =
    analyzedSampleSize > 0
      ? Math.round(
          (analyzedPool.reduce((s, x) => s + x.openingAcc, 0) / analyzedSampleSize) * 10,
        ) / 10
      : null;

  const overallAccVals = analyzedPool
    .map((x) => x.overallAcc)
    .filter((x): x is number => typeof x === 'number');
  const avgOverallAccuracy =
    overallAccVals.length > 0
      ? Math.round((overallAccVals.reduce((s, x) => s + x, 0) / overallAccVals.length) * 10) / 10
      : null;

  let recent10Accuracy: number | null = null;
  let accuracyTrendDelta: number | null = null;
  if (analyzedSampleSize >= 3) {
    const rec = analyzedPool.slice(0, Math.min(10, analyzedSampleSize));
    recent10Accuracy =
      Math.round((rec.reduce((s, x) => s + x.openingAcc, 0) / rec.length) * 10) / 10;
    if (analyzedSampleSize >= 8) {
      const older = analyzedPool.slice(Math.min(10, Math.floor(analyzedSampleSize / 2)));
      if (older.length >= 3) {
        const olderAvg = older.reduce((s, x) => s + x.openingAcc, 0) / older.length;
        accuracyTrendDelta = Math.round((recent10Accuracy - olderAvg) * 10) / 10;
      }
    }
  }

  const blundersPerGame =
    analyzedSampleSize > 0
      ? Math.round(
          (analyzedPool.reduce((s, x) => s + x.blunders, 0) / analyzedSampleSize) * 10,
        ) / 10
      : null;
  const mistakesPerGame =
    analyzedSampleSize > 0
      ? Math.round(
          (analyzedPool.reduce((s, x) => s + x.mistakes, 0) / analyzedSampleSize) * 10,
        ) / 10
      : null;
  const inaccuraciesPerGame =
    analyzedSampleSize > 0
      ? Math.round(
          (analyzedPool.reduce((s, x) => s + x.inaccuracies, 0) / analyzedSampleSize) * 10,
        ) / 10
      : null;

  const blunderFreeGameRate =
    analyzedSampleSize > 0
      ? Math.round(
          (analyzedPool.filter((x) => x.blunders === 0).length / analyzedSampleSize) * 100,
        )
      : null;
  const cleanGameRate =
    analyzedSampleSize > 0
      ? Math.round(
          (analyzedPool.filter((x) => x.blunders === 0 && x.mistakes <= 1).length /
            analyzedSampleSize) *
            100,
        )
      : null;

  // Adaptive next milestone targets
  const targetAccuracy =
    avgOpeningAccuracy === null
      ? 80
      : avgOpeningAccuracy < 72
        ? 78
        : avgOpeningAccuracy < 80
          ? 84
          : avgOpeningAccuracy < 86
            ? 88
            : 92;

  const targetBlunderFreeRate =
    blunderFreeGameRate === null
      ? 65
      : blunderFreeGameRate < 50
        ? 60
        : blunderFreeGameRate < 70
          ? 75
          : 85;

  return {
    totalGamesAnalyzedSource: ccGames.length,
    whiteGames: whitePool.length,
    whiteWinRate: scorePct(whitePool),
    blackGames: blackPool.length,
    blackWinRate: scorePct(blackPool),
    castleByMove10Rate,
    castleByMove10WinRate,
    noCastleByMove10WinRate,
    earlyOpeningMistakes,
    lateOpeningMistakes,
    tacticalBlunderShare,
    recent10WinRate,
    previous20WinRate,
    recentRatingDelta,
    primaryTimeClass,
    avgOpeningAccuracy,
    avgOverallAccuracy,
    recent10Accuracy,
    accuracyTrendDelta,
    blundersPerGame,
    mistakesPerGame,
    inaccuraciesPerGame,
    blunderFreeGameRate,
    cleanGameRate,
    analyzedSampleSize,
    targetAccuracy,
    targetBlunderFreeRate,
  };
}

export function buildCoachInsights(
  metrics: CoachPlaystyleMetrics,
  ccGames: ChessComGameRecord[],
  localGames: LocalGameRecord[],
  mistakes: MistakeCard[],
): { strengths: CoachInsightItem[]; improvements: CoachInsightItem[] } {
  const { stats } = buildOpeningReport(ccGames, localGames, mistakes);
  const strengths: CoachInsightItem[] = [];
  const improvements: CoachInsightItem[] = [];

  // 0. Core Strategy: Accuracy & Blunder/Mistake Reduction Diagnostics
  if (metrics.analyzedSampleSize >= 2) {
    if (
      metrics.blundersPerGame !== null &&
      (metrics.blundersPerGame >= 0.8 || (metrics.blunderFreeGameRate ?? 100) < 55)
    ) {
      improvements.push({
        title: 'Cut Opening Blunders First (Target: 0-Blunder Games)',
        detail: `You average ${metrics.blundersPerGame} blunders (??) and ${metrics.mistakesPerGame ?? 0} mistakes (?) per analyzed game, with ${metrics.blunderFreeGameRate ?? 0}% blunder-free games (target: ${metrics.targetBlunderFreeRate}%). Eliminating one-move blunders is the fastest Elo gain—run a 3-second check (Checks, Captures, Undefended pieces) before every move.`,
        metricBadge: `${metrics.blundersPerGame} ??/game`,
        severity: metrics.blundersPerGame >= 1.2 ? 'high' : 'medium',
      });
    } else if (
      metrics.blunderFreeGameRate !== null &&
      metrics.blunderFreeGameRate >= 65 &&
      (metrics.avgOpeningAccuracy ?? 0) >= 80
    ) {
      strengths.push({
        title: 'Clean, Low-Blunder Opening Play',
        detail: `${metrics.blunderFreeGameRate}% of your analyzed games have zero opening blunders (${metrics.blundersPerGame} ??/game) with ${metrics.avgOpeningAccuracy}% average accuracy.`,
        metricBadge: `${metrics.blunderFreeGameRate}% blunder-free`,
        severity: 'positive',
      });
    }

    if (metrics.accuracyTrendDelta !== null && metrics.accuracyTrendDelta >= 2) {
      strengths.push({
        title: 'Rising Accuracy Trend',
        detail: `Your recent opening accuracy climbed +${metrics.accuracyTrendDelta}% (now ${metrics.recent10Accuracy}% across recent games)—your mistake drills are directly paying off.`,
        metricBadge: `+${metrics.accuracyTrendDelta}% acc`,
        severity: 'positive',
      });
    } else if (
      metrics.avgOpeningAccuracy !== null &&
      metrics.avgOpeningAccuracy < metrics.targetAccuracy - 2
    ) {
      improvements.push({
        title: `Raise Opening Accuracy from ${metrics.avgOpeningAccuracy}% → ${metrics.targetAccuracy}%`,
        detail: `Your current average is ${metrics.avgOpeningAccuracy}% (${metrics.mistakesPerGame ?? 0} mistakes/game). Focus on playing active, safe moves and drilling your Mistake Queue rather than memorizing deep traps.`,
        metricBadge: `Goal ${metrics.targetAccuracy}%`,
        severity: metrics.avgOpeningAccuracy < 72 ? 'high' : 'medium',
      });
    }
  }

  // 1. Best performing openings (strengths)
  const bestOpenings = stats
    .filter((s) => s.games >= 3 && s.winRate >= 55)
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games)
    .slice(0, 2);

  for (const op of bestOpenings) {
    const side = op.playerColor === 'w' ? 'White' : 'Black';
    strengths.push({
      title: `Strong ${op.openingName} (${side})`,
      detail: `You score ${op.winRate}% across ${op.games} games (${op.wins}W-${op.draws}D-${op.losses}L)${
        op.avgOpeningAccuracy !== undefined ? ` with ${op.avgOpeningAccuracy}% opening accuracy` : ''
      }. Keep this as a core weapon in your repertoire.`,
      metricBadge: `${op.winRate}% score`,
      severity: 'positive',
      matchedCatalogId: op.matchedCatalogId,
      playerColor: op.playerColor,
    });
  }

  // 2. Color strength / leak
  if (metrics.whiteGames >= 4 && metrics.blackGames >= 4) {
    const gap = metrics.whiteWinRate - metrics.blackWinRate;
    if (gap >= 8) {
      strengths.push({
        title: 'Confident Initiative as White',
        detail: `You score ${metrics.whiteWinRate}% with the White pieces (${metrics.whiteGames} games), consistently dictating the opening phase.`,
        metricBadge: `♔ ${metrics.whiteWinRate}%`,
        severity: 'positive',
      });
      improvements.push({
        title: 'Close Your Black-Piece Gap',
        detail: `Your score drops from ${metrics.whiteWinRate}% as White to ${metrics.blackWinRate}% as Black (-${gap}%). Locking in 1 reliable defense vs 1. e4 (like Caro-Kann or Sicilian) and 1 vs 1. d4 (Slav or QGD) will yield your fastest Elo jump.`,
        metricBadge: `♚ ${metrics.blackWinRate}%`,
        severity: gap >= 14 ? 'high' : 'medium',
        matchedCatalogId: 'caro-kann-classical',
        playerColor: 'b',
      });
    } else if (gap <= -8) {
      strengths.push({
        title: 'Resilient Counter-Attacking as Black',
        detail: `Unusually strong Black results (${metrics.blackWinRate}% across ${metrics.blackGames} games)—you handle counterplay very comfortably.`,
        metricBadge: `♚ ${metrics.blackWinRate}%`,
        severity: 'positive',
      });
      improvements.push({
        title: 'Sharpen Your White Opening Advantage',
        detail: `You score ${metrics.whiteWinRate}% as White vs ${metrics.blackWinRate}% as Black. Drilling concrete main-line plans (like the Italian Game or Queen's Gambit) will convert your first-move tempo into wins.`,
        metricBadge: `♔ ${metrics.whiteWinRate}%`,
        severity: 'medium',
        matchedCatalogId: 'italian-giuoco-piano',
        playerColor: 'w',
      });
    }
  }

  // 3. Castling / King safety pattern
  if (
    metrics.castleByMove10Rate !== null &&
    metrics.castleByMove10WinRate !== null &&
    metrics.noCastleByMove10WinRate !== null
  ) {
    if (metrics.castleByMove10Rate >= 70 && metrics.castleByMove10WinRate >= 52) {
      strengths.push({
        title: 'Disciplined King Safety',
        detail: `You castle within the first 10 moves in ${metrics.castleByMove10Rate}% of games, scoring ${metrics.castleByMove10WinRate}% when castled early.`,
        metricBadge: `${metrics.castleByMove10Rate}% castled`,
        severity: 'positive',
      });
    } else if (metrics.castleByMove10Rate < 60 && metrics.castleByMove10WinRate > metrics.noCastleByMove10WinRate + 6) {
      improvements.push({
        title: 'Castle Earlier to Stop King-Side Collapses',
        detail: `You only castle by move 10 in ${metrics.castleByMove10Rate}% of games. When you castle early you score ${metrics.castleByMove10WinRate}%, vs only ${metrics.noCastleByMove10WinRate}% when your king lingers in the center.`,
        metricBadge: `${metrics.castleByMove10Rate}% by move 10`,
        severity: 'high',
      });
    }
  }

  // 4. Biggest Opening Leaks from real games
  const leakyOpenings = stats
    .filter((s) => (s.games >= 3 && s.winRate <= 46) || (typeof s.avgOpeningAccuracy === 'number' && s.avgOpeningAccuracy < 75))
    .sort((a, b) => a.winRate - b.winRate || b.mistakesFound - a.mistakesFound)
    .slice(0, 3);

  for (const op of leakyOpenings) {
    const side = op.playerColor === 'w' ? 'White' : 'Black';
    improvements.push({
      title: `Fix Your ${op.openingName} (${side})`,
      detail: `Scoring ${op.winRate}% across ${op.games} games (${op.wins}W-${op.draws}D-${op.losses}L)${
        op.avgOpeningAccuracy !== undefined ? ` with ${op.avgOpeningAccuracy}% opening accuracy` : ''
      }${op.mistakesFound > 0 ? ` and ${op.mistakesFound} saved opening blunders` : ''}. Drilling the core moves and refutations here will plug a major leak.`,
      metricBadge: op.avgOpeningAccuracy !== undefined ? `${op.avgOpeningAccuracy}% acc` : `${op.winRate}% score`,
      severity: op.winRate <= 38 || (op.avgOpeningAccuracy !== undefined && op.avgOpeningAccuracy < 68) ? 'high' : 'medium',
      matchedCatalogId: op.matchedCatalogId,
      playerColor: op.playerColor,
    });
  }

  // 5. Mistake timing & tactical pattern diagnosis
  const totalOpenMistakes = metrics.earlyOpeningMistakes + metrics.lateOpeningMistakes;
  if (totalOpenMistakes >= 3) {
    if (metrics.earlyOpeningMistakes >= metrics.lateOpeningMistakes) {
      improvements.push({
        title: 'Eliminate Moves 1–6 Theory Blunders',
        detail: `${metrics.earlyOpeningMistakes} of your ${totalOpenMistakes} tracked opening mistakes happen in the first 6 moves—before reaching a real middlegame. Guided Drills + your SM-2 Mistake Queue will fix these fastest.`,
        metricBadge: `${metrics.earlyOpeningMistakes} early errors`,
        severity: 'high',
      });
    } else {
      improvements.push({
        title: 'Strengthen Moves 7–14 Middlegame Transitions',
        detail: `You survive the first 6 moves well, but ${metrics.lateOpeningMistakes} of your ${totalOpenMistakes} opening errors happen on moves 7–14 when book ends. Practice playing out from the Key Tabiya vs Stockfish.`,
        metricBadge: `${metrics.lateOpeningMistakes} transition errors`,
        severity: 'medium',
      });
    }
  }

  if (metrics.tacticalBlunderShare !== null && metrics.tacticalBlunderShare >= 50) {
    improvements.push({
      title: 'Blunder-Check Hanging Pieces Before Moving',
      detail: `${metrics.tacticalBlunderShare}% of your saved mistakes involve hanging a piece, missing a capture, or walking into a mate threat. Pause 3 seconds to scan checks, captures, and undefended pieces on every opening move.`,
      metricBadge: `${metrics.tacticalBlunderShare}% tactical`,
      severity: 'high',
    });
  }

  // 6. Recent positive momentum
  if (metrics.recentRatingDelta !== null && metrics.recentRatingDelta >= 15) {
    strengths.push({
      title: 'Upward Rating Momentum',
      detail: `You've gained +${metrics.recentRatingDelta} rating points over your recent ${metrics.primaryTimeClass} games on Chess.com—your training is translating into live wins!`,
      metricBadge: `+${metrics.recentRatingDelta} Elo`,
      severity: 'positive',
    });
  }

  // Helpful fallback if very few games exist yet
  if (strengths.length === 0 && ccGames.length > 0) {
    strengths.push({
      title: 'Active Game Sample Ready for Coaching',
      detail: `${ccGames.length} Chess.com games are synced. Run Stockfish opening scans on your recent games so I can identify both your cleanest openings and exact tactical blind spots.`,
      metricBadge: `${ccGames.length} games`,
      severity: 'positive',
    });
  }

  return {
    strengths: strengths.slice(0, 4),
    improvements: improvements.slice(0, 5),
  };
}

function openingLeakScore(s: OpeningPerformanceStat): number {
  const lossWeight = s.losses * 3.0;
  const lowWinWeight = s.games >= 3 && s.winRate < 50 ? (55 - s.winRate) * 0.35 : 0;
  const accPenalty =
    typeof s.avgOpeningAccuracy === 'number' && s.avgOpeningAccuracy < 80
      ? (82 - s.avgOpeningAccuracy) * 0.25
      : 0;
  const mistakeWeight = s.mistakesFound * 2.5;
  return lossWeight + lowWinWeight + accPenalty + mistakeWeight;
}

export function buildColorBreakdown(
  color: PlayerColor,
  stats: OpeningPerformanceStat[],
  ccGames: ChessComGameRecord[],
  localGames: LocalGameRecord[],
  mistakes: MistakeCard[],
): CoachColorBreakdown {
  const colorCc = ccGames.filter((g) => g.playerColor === color);
  const colorLocal = localGames.filter((g) => g.playerColor === color);
  const pool = colorCc.length > 0 ? colorCc : colorLocal;

  const accList: number[] = [
    ...colorCc
      .filter((g) => g.analyzed && typeof g.openingAccuracy === 'number')
      .map((g) => g.openingAccuracy!),
    ...colorLocal
      .filter((g) => typeof g.openingAccuracy === 'number')
      .map((g) => g.openingAccuracy),
  ];
  const avgOpeningAccuracy =
    accList.length > 0
      ? Math.round((accList.reduce((a, b) => a + b, 0) / accList.length) * 10) / 10
      : null;

  const sideLabel = color === 'w' ? 'White' : 'Black';

  const openingsToFix: CoachOpeningLeakDetail[] = stats
    .filter((s) => s.playerColor === color && (s.losses >= 2 || s.mistakesFound > 0 || (s.games >= 2 && s.winRate < 50)))
    .sort((a, b) => openingLeakScore(b) - openingLeakScore(a))
    .slice(0, 5)
    .map((s) => {
      let coachNote = `Lost ${s.losses} of ${s.games} games (${s.winRate}% score) as ${sideLabel}.`;
      if (typeof s.avgOpeningAccuracy === 'number') {
        coachNote += ` Opening accuracy is ${s.avgOpeningAccuracy}%.`;
      }
      if (s.mistakesFound > 0) {
        coachNote += ` ${s.mistakesFound} specific opening mistake${s.mistakesFound === 1 ? '' : 's'} extracted — drill them first.`;
      } else if (s.matchedCatalogId) {
        coachNote += ` Drill the main line and key plans to stop early losses.`;
      } else {
        coachNote += ` Scan these games with Stockfish to pinpoint the exact move where the position slips.`;
      }

      return {
        openingName: s.openingName,
        eco: s.eco,
        games: s.games,
        wins: s.wins,
        draws: s.draws,
        losses: s.losses,
        winRate: s.winRate,
        avgOpeningAccuracy: s.avgOpeningAccuracy,
        mistakesCount: s.mistakesFound,
        matchedCatalogId: s.matchedCatalogId,
        coachNote,
      };
    });

  const topMistakes: CoachMistakeItem[] = mistakes
    .filter((m) => m.playerColor === color)
    .sort((a, b) => {
      // Unmastered blunders first, largest eval drop first
      const aMastered = a.repetitions >= 3 ? 1 : 0;
      const bMastered = b.repetitions >= 3 ? 1 : 0;
      if (aMastered !== bMastered) return aMastered - bMastered;
      return b.evalDropCp - a.evalDropCp;
    })
    .slice(0, 6)
    .map((m) => ({
      id: m.id,
      openingName: m.openingName,
      playedMoveSan: m.playedMoveSan,
      bestMoveSan: m.bestMoveSan,
      classification: m.classification,
      evalDropCp: m.evalDropCp,
      explanation: m.explanation,
      source: m.source,
      sourceGameUrl: m.sourceGameUrl,
      sourceOpponent: m.sourceOpponent,
      repetitions: m.repetitions,
    }));

  return {
    color,
    totalGames: pool.length,
    winRate: scorePct(pool),
    avgOpeningAccuracy,
    openingsToFix,
    topMistakes,
  };
}

function chooseTargetPresetElo(currentElo: number): number {
  const match = OPPONENT_PRESETS.find((p) => p.elo >= currentElo + 50);
  return match?.elo ?? 1650;
}

export function generatePersonalizedPlan(
  profile: ChessComProfile | null,
  ccGames: ChessComGameRecord[],
  localGames: LocalGameRecord[],
  mistakes: MistakeCard[],
  settings: TrainerSettings,
): CoachPlan {
  const metrics = computeCoachMetrics(profile, ccGames, localGames, mistakes);
  const { stats } = buildOpeningReport(ccGames, localGames, mistakes);
  const { timeClass, rating } = getPrimaryTimeClassAndRating(profile, ccGames);

  const analyzedCcCount = ccGames.filter((g) => g.analyzed).length;
  const totalMistakesSolved = mistakes.reduce((sum, m) => sum + m.timesSolved, 0);

  const tasks: CoachPlanTask[] = [];

  // Task 1: If user has Chess.com games but < 10 analyzed, prioritize scanning past games first!
  if (ccGames.length > 0 && analyzedCcCount < Math.min(10, ccGames.length)) {
    const needed = Math.min(10, ccGames.length) - analyzedCcCount;
    tasks.push({
      id: crypto.randomUUID(),
      title: `Scan ${needed} Recent Chess.com Game${needed === 1 ? '' : 's'} with Stockfish`,
      why: `I have ${ccGames.length} games from Chess.com, but only ${analyzedCcCount} are Stockfish-analyzed. Scanning ${needed} more extracts your real move-by-move opening blunders directly into your drill queue.`,
      actionType: 'scan_chesscom',
      actionLabel: 'Open Batch Scanner',
      targetCount: needed,
      currentCount: 0,
      completed: false,
    });
  }

  // Task 2: Top WHITE opening leak (weighted by actual losses & volume, not tiny 2-game noise!)
  const whiteCatalogLeak =
    stats
      .filter((s) => s.playerColor === 'w' && s.matchedCatalogId && (s.losses >= 2 || s.games >= 3))
      .sort((a, b) => openingLeakScore(b) - openingLeakScore(a))[0] ??
    stats
      .filter((s) => s.playerColor === 'w' && s.matchedCatalogId)
      .sort((a, b) => openingLeakScore(b) - openingLeakScore(a))[0] ??
    null;

  const whiteCatalog =
    (whiteCatalogLeak?.matchedCatalogId ? getOpeningById(whiteCatalogLeak.matchedCatalogId) : undefined) ??
    getOpeningById('vienna-gambit') ??
    getOpeningById('italian-giuoco-piano') ??
    OPENING_CATALOG[0];

  tasks.push({
    id: crypto.randomUUID(),
    title: `Fix White Opening: ${whiteCatalog.name} (${whiteCatalog.variation})`,
    why: whiteCatalogLeak
      ? `As White, you've lost ${whiteCatalogLeak.losses} of ${whiteCatalogLeak.games} games (${whiteCatalogLeak.winRate}% score) in ${whiteCatalogLeak.openingName}${
          whiteCatalogLeak.avgOpeningAccuracy !== undefined
            ? ` with ${whiteCatalogLeak.avgOpeningAccuracy}% opening accuracy`
            : ''
        }. Complete 3 focused drill or sparring sessions as White.`
      : `Build a dependable White weapon by completing 3 guided or sparring sessions in the ${whiteCatalog.name}.`,
    actionType: 'drill_opening',
    actionLabel: 'Drill as White',
    targetCount: 3,
    currentCount: 0,
    completed: false,
    catalogId: whiteCatalog.id,
    openingName: `${whiteCatalog.name}: ${whiteCatalog.variation}`,
    playerColor: 'w',
  });

  // Task 3: Top BLACK opening leak (weighted by actual losses & volume!)
  const blackCatalogLeak =
    stats
      .filter((s) => s.playerColor === 'b' && s.matchedCatalogId && (s.losses >= 2 || s.games >= 3))
      .sort((a, b) => openingLeakScore(b) - openingLeakScore(a))[0] ??
    stats
      .filter((s) => s.playerColor === 'b' && s.matchedCatalogId)
      .sort((a, b) => openingLeakScore(b) - openingLeakScore(a))[0] ??
    null;

  const blackCatalog =
    (blackCatalogLeak?.matchedCatalogId ? getOpeningById(blackCatalogLeak.matchedCatalogId) : undefined) ??
    getOpeningById('caro-kann-classical') ??
    OPENING_CATALOG[1];

  tasks.push({
    id: crypto.randomUUID(),
    title: `Fix Black Opening: ${blackCatalog.name} (${blackCatalog.variation})`,
    why: blackCatalogLeak
      ? `As Black, you've lost ${blackCatalogLeak.losses} of ${blackCatalogLeak.games} games (${blackCatalogLeak.winRate}% score) in ${blackCatalogLeak.openingName}${
          blackCatalogLeak.avgOpeningAccuracy !== undefined
            ? ` (${blackCatalogLeak.avgOpeningAccuracy}% accuracy)`
            : ''
        }. Complete 3 focused drill or sparring sessions as Black.`
      : `Build a solid Black defense by completing 3 guided or sparring sessions in the ${blackCatalog.name}.`,
    actionType: 'drill_opening',
    actionLabel: 'Drill as Black',
    targetCount: 3,
    currentCount: 0,
    completed: false,
    catalogId: blackCatalog.id,
    openingName: `${blackCatalog.name}: ${blackCatalog.variation}`,
    playerColor: 'b',
  });

  const primaryCatalog = whiteCatalog;
  const primaryColor: PlayerColor = 'w';
  const primarySideLabel = 'White';
  const weakestCatalogOpening = whiteCatalogLeak ?? blackCatalogLeak;

  // Task 4: Clear saved mistakes in SM-2 Mistake Trainer
  const mistakeGoal = mistakes.length >= 8 ? 8 : Math.max(4, mistakes.length || 5);
  tasks.push({
    id: crypto.randomUUID(),
    title: `Solve ${mistakeGoal} Opening Mistakes in Spaced Repetition`,
    why:
      mistakes.length > 0
        ? `You have ${mistakes.length} saved opening mistakes waiting in your queue. Solving ${mistakeGoal} positions cleanly rewires the exact blind spots costing you games.`
        : `Every blunder from your games and Chess.com scans lands in your Mistake Trainer. Solve ${mistakeGoal} mistake drills cleanly to build pattern memory.`,
    actionType: 'drill_mistakes',
    actionLabel: 'Open Mistake Trainer',
    targetCount: mistakeGoal,
    currentCount: 0,
    completed: false,
  });

  // Task 5: Blunder-Free High-Accuracy Milestone
  const targetElo = chooseTargetPresetElo(rating ?? settings.sparringElo);
  tasks.push({
    id: crypto.randomUUID(),
    title: `Play 3 Blunder-Free Games (0 ??, ≥ ${metrics.targetAccuracy}% Accuracy)`,
    why: `Reducing blunders and pushing opening accuracy toward ${metrics.targetAccuracy}% is the highest-ROI way to climb Elo. Play 3 games (vs Stockfish or scanned on Chess.com) with zero blunders and ≥ ${metrics.targetAccuracy}% opening accuracy—do a quick Checks/Captures/Threats scan before every move.`,
    actionType: 'clean_accuracy_game',
    actionLabel: 'Play Clean Game',
    targetCount: 3,
    currentCount: 0,
    completed: false,
    catalogId: primaryCatalog.id,
    openingName: `${primaryCatalog.name}: ${primaryCatalog.variation}`,
    playerColor: primaryColor,
    targetElo,
    targetAccuracy: metrics.targetAccuracy,
  });

  // Task 6: Rated Test-Mode Sparring Check vs Stockfish
  tasks.push({
    id: crypto.randomUUID(),
    title: `Complete 2 Rated Test-Mode Games vs Stockfish (~${targetElo} Elo)`,
    why: `Test Mode turns off the eval bar and hints so you prove you can play your openings under real pressure—and updates your Trainer Sparring Elo.`,
    actionType: 'play_test_game',
    actionLabel: 'Start Test Game',
    targetCount: 2,
    currentCount: 0,
    completed: false,
    catalogId: primaryCatalog.id,
    openingName: `${primaryCatalog.name}: ${primaryCatalog.variation}`,
    playerColor: primaryColor,
    targetElo,
  });

  // Task 6: Real-World Chess.com Check-In (if connected)
  if (profile) {
    tasks.push({
      id: crypto.randomUUID(),
      title: `Play 5 New Games on Chess.com & Re-Sync`,
      why: `Put your newly drilled ${primaryCatalog.name} lines to the test against live human opponents on Chess.com, then click Sync so I can measure your real rating and accuracy jump!`,
      actionType: 'sync_chesscom',
      actionLabel: 'Sync Chess.com',
      targetCount: 5,
      currentCount: 0,
      completed: false,
    });
  }

  const focusSummary = weakestCatalogOpening
    ? `Focus Cycle: Fixing ${whiteCatalog.name} as White & ${blackCatalog.name} as Black while eliminating opening blunders.`
    : `Focus Cycle: Building a reliable White & Black opening repertoire with zero early blunders.`;

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    title: profile ? `Personalized Plan for @${profile.username}` : 'Opening Mastery Plan',
    focusSummary,
    baseline: {
      chessComRating: rating,
      chessComTimeClass: timeClass,
      sparringElo: settings.sparringElo,
      openingAccuracy: metrics.avgOpeningAccuracy,
      mistakesSolvedTotal: totalMistakesSolved,
      localGamesTotal: localGames.length,
      chessComGamesTotal: ccGames.length,
      analyzedChessComTotal: analyzedCcCount,
    },
    tasks,
  };
}

export function evaluatePlanProgress(
  plan: CoachPlan,
  ccGames: ChessComGameRecord[],
  localGames: LocalGameRecord[],
  mistakes: MistakeCard[],
): CoachPlan {
  const planStartMs = new Date(plan.createdAt).getTime();
  const gamesSinceStart = localGames.filter((g) => new Date(g.createdAt).getTime() >= planStartMs);
  const analyzedCcNow = ccGames.filter((g) => g.analyzed).length;
  const totalSolvedNow = mistakes.reduce((sum, m) => sum + m.timesSolved, 0);

  const updatedTasks = plan.tasks.map((task) => {
    let current = task.currentCount;

    switch (task.actionType) {
      case 'scan_chesscom': {
        current = Math.max(0, analyzedCcNow - plan.baseline.analyzedChessComTotal);
        break;
      }
      case 'drill_opening': {
        const matching = gamesSinceStart.filter(
          (g) =>
            (!task.catalogId || g.openingId === task.catalogId) &&
            (!task.playerColor || g.playerColor === task.playerColor),
        );
        current = matching.length;
        break;
      }
      case 'play_test_game': {
        const testGames = gamesSinceStart.filter((g) => g.feedbackMode === 'test' || g.rated);
        current = testGames.length;
        break;
      }
      case 'clean_accuracy_game': {
        const minAcc = task.targetAccuracy ?? 80;
        const cleanLocal = gamesSinceStart.filter(
          (g) => g.blundersCount === 0 && g.openingAccuracy >= minAcc,
        ).length;
        const cleanCc = ccGames.filter(
          (g) =>
            g.analyzed &&
            new Date(g.dateIso).getTime() >= planStartMs &&
            (g.blundersCount ?? 0) === 0 &&
            (g.openingAccuracy ?? 0) >= minAcc,
        ).length;
        current = cleanLocal + cleanCc;
        break;
      }
      case 'drill_mistakes': {
        current = Math.max(0, totalSolvedNow - plan.baseline.mistakesSolvedTotal);
        break;
      }
      case 'sync_chesscom': {
        current = Math.max(0, ccGames.length - plan.baseline.chessComGamesTotal);
        break;
      }
    }

    const capped = Math.min(task.targetCount, current);
    const completed = Boolean(task.manualOverride) || capped >= task.targetCount;

    return {
      ...task,
      currentCount: task.manualOverride ? task.targetCount : capped,
      completed,
    };
  });

  return {
    ...plan,
    tasks: updatedTasks,
  };
}

export function computeCompletionPct(plan: CoachPlan | null): number {
  if (!plan || plan.tasks.length === 0) return 0;
  const totalRatio = plan.tasks.reduce(
    (sum, t) => sum + (t.completed ? 1 : Math.min(1, t.currentCount / Math.max(1, t.targetCount))),
    0,
  );
  return Math.round((totalRatio / plan.tasks.length) * 100);
}

export function buildCoachReport(autoCreatePlanIfMissing = true): CoachResponse {
  const profile = store.getChessComProfile();
  const ccGames = store.getChessComGames();
  const localGames = store.getLocalGames();
  const mistakes = store.getMistakes();
  const settings = store.getSettings();
  const coachState = store.getCoachState();

  const metrics = computeCoachMetrics(profile, ccGames, localGames, mistakes);
  const { stats } = buildOpeningReport(ccGames, localGames, mistakes);
  const { strengths, improvements } = buildCoachInsights(metrics, ccGames, localGames, mistakes);
  const whiteBreakdown = buildColorBreakdown('w', stats, ccGames, localGames, mistakes);
  const blackBreakdown = buildColorBreakdown('b', stats, ccGames, localGames, mistakes);
  const analyzedChessComCount = ccGames.filter((g) => g.analyzed).length;
  const unanalyzedChessComCount = Math.max(0, ccGames.length - analyzedChessComCount);
  const { rating: currentCcRating } = getPrimaryTimeClassAndRating(profile, ccGames);

  let activePlan = coachState.activePlan;
  if (!activePlan && autoCreatePlanIfMissing && (profile || localGames.length > 0)) {
    activePlan = generatePersonalizedPlan(profile, ccGames, localGames, mistakes, settings);
    coachState.activePlan = activePlan;
    store.saveCoachState(coachState);
  }

  if (activePlan) {
    activePlan = evaluatePlanProgress(activePlan, ccGames, localGames, mistakes);
    coachState.activePlan = activePlan;
    store.saveCoachState(coachState);
  }

  const planCompletionPct = computeCompletionPct(activePlan);

  let deltasSincePlanStart: CoachResponse['deltasSincePlanStart'] = null;
  if (activePlan) {
    const totalSolvedNow = mistakes.reduce((s, m) => s + m.timesSolved, 0);
    const ratingDelta =
      currentCcRating !== null && activePlan.baseline.chessComRating !== null
        ? currentCcRating - activePlan.baseline.chessComRating
        : null;
    const accuracyDelta =
      metrics.avgOpeningAccuracy !== null && activePlan.baseline.openingAccuracy !== null
        ? Math.round((metrics.avgOpeningAccuracy - activePlan.baseline.openingAccuracy) * 10) / 10
        : null;

    deltasSincePlanStart = {
      ratingDelta,
      accuracyDelta,
      mistakesSolvedDelta: Math.max(0, totalSolvedNow - activePlan.baseline.mistakesSolvedTotal),
      sessionsCompletedDelta: Math.max(0, localGames.length - activePlan.baseline.localGamesTotal),
    };
  }

  // Generate honest, tailored Coach headline & verdict
  let headline = 'Connect Chess.com to Unlock Your Personal Opening Diagnosis';
  let coachVerdict =
    'Link your Chess.com username and I will scan your real game history—checking your White vs. Black win rates, castling discipline, opening accuracy, and recurring blunders—to build a concrete improvement plan.';

  if (profile) {
    const topLeak = improvements[0];
    if (planCompletionPct === 100) {
      headline = `Cycle Complete! You crushed 100% of your plan for @${profile.username}`;
    } else if (deltasSincePlanStart?.ratingDelta && deltasSincePlanStart.ratingDelta >= 15) {
      headline = `Great momentum, @${profile.username} (+${deltasSincePlanStart.ratingDelta} Elo since plan start)`;
    } else if (topLeak) {
      headline = `Top Focus for @${profile.username}: ${topLeak.title}`;
    } else {
      headline = `Steady progress for @${profile.username} (${ccGames.length} Chess.com games analyzed)`;
    }

    const parts: string[] = [];
    parts.push(
      `Across ${ccGames.length} Chess.com games, you score ${metrics.whiteWinRate}% as White and ${metrics.blackWinRate}% as Black.`,
    );
    if (metrics.avgOpeningAccuracy !== null) {
      parts.push(
        `Your opening accuracy averages ${metrics.avgOpeningAccuracy}% (goal: ${metrics.targetAccuracy}%) with ${metrics.blundersPerGame ?? 0} blunders & ${metrics.mistakesPerGame ?? 0} mistakes per game (${metrics.blunderFreeGameRate ?? 0}% blunder-free).`,
      );
    }
    if (deltasSincePlanStart) {
      if (deltasSincePlanStart.accuracyDelta !== null && deltasSincePlanStart.accuracyDelta >= 1) {
        parts.push(
          `Your opening accuracy is up +${deltasSincePlanStart.accuracyDelta}% since starting this plan!`,
        );
      } else if (deltasSincePlanStart.mistakesSolvedDelta > 0) {
        parts.push(
          `You've already solved ${deltasSincePlanStart.mistakesSolvedDelta} saved mistake${
            deltasSincePlanStart.mistakesSolvedDelta === 1 ? '' : 's'
          } in this cycle.`,
        );
      }
    }
    if (improvements[0]) {
      parts.push(`Biggest opportunity right now: ${improvements[0].title}.`);
    }
    coachVerdict = parts.join(' ');
  } else if (localGames.length > 0) {
    headline = `Local Training Active (${localGames.length} sessions logged)`;
    coachVerdict = `Your estimated opening accuracy is ${metrics.avgOpeningAccuracy ?? '—'}%. Connect your Chess.com account anytime so I can combine your live online games with your trainer sessions.`;
  }

  const nextPendingTask = activePlan?.tasks.find((t) => !t.completed);
  const nextBestAction = nextPendingTask
    ? `Next step: ${nextPendingTask.title} (${nextPendingTask.currentCount}/${nextPendingTask.targetCount})`
    : activePlan
      ? 'All tasks completed! Click "Generate New Plan" to level up to your next focus cycle.'
      : 'Connect your Chess.com username below to generate your personalized training plan.';

  return {
    hasChessCom: Boolean(profile),
    chessComUsername: profile?.username ?? null,
    unanalyzedChessComCount,
    analyzedChessComCount,
    headline,
    coachVerdict,
    nextBestAction,
    metrics,
    whiteBreakdown,
    blackBreakdown,
    strengths,
    improvements,
    activePlan,
    archivedPlans: coachState.archivedPlans.slice(0, 10),
    planCompletionPct,
    deltasSincePlanStart,
    checkIns: coachState.checkIns.slice(0, 20),
    archivedPlansCount: coachState.archivedPlans.length,
  };
}

export function createCoachCheckIn(): { checkIn: CoachCheckIn; report: CoachResponse } {
  const report = buildCoachReport(true);
  const profile = store.getChessComProfile();
  const ccGames = store.getChessComGames();
  const settings = store.getSettings();
  const { rating } = getPrimaryTimeClassAndRating(profile, ccGames);

  const checkIn: CoachCheckIn = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    headline: report.headline,
    feedback: report.coachVerdict,
    nextStep: report.nextBestAction,
    planCompletionPct: report.planCompletionPct,
    chessComRating: rating,
    openingAccuracy: report.metrics.avgOpeningAccuracy,
    sparringElo: settings.sparringElo,
  };

  const state = store.getCoachState();
  state.checkIns.unshift(checkIn);
  state.checkIns = state.checkIns.slice(0, 50);
  store.saveCoachState(state);

  return {
    checkIn,
    report: {
      ...report,
      checkIns: state.checkIns.slice(0, 20),
    },
  };
}
