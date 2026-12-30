import { Router } from 'express';
import { buildOpeningReport } from '../chesscom/analyzer.js';
import { buildOpeningPracticeStats } from '../openings/practiceStats.js';
import { isCardDue } from '../srs/sm2.js';
import { store } from '../storage/store.js';

export const progressRouter = Router();

progressRouter.get('/', (_req, res) => {
  const settings = store.getSettings();
  const localGames = store.getLocalGames();
  const ccProfile = store.getChessComProfile();
  const ccGames = store.getChessComGames();
  const mistakes = store.getMistakes();
  const eloHistory = store.getEloHistory();

  const { stats: openingStats, recommendations } = buildOpeningReport(ccGames, localGames, mistakes);

  // Compute rolling estimated Opening Elo & Opening Accuracy timeline from analyzed games (local + Chess.com)
  const recentAnalyzedAccuracies: Array<{
    ts: string;
    acc: number;
    elo: number;
    source: 'local' | 'chesscom';
    openingName: string;
    blunders: number;
    mistakes: number;
  }> = [
    ...localGames.map((g) => ({
      ts: g.createdAt,
      acc: g.openingAccuracy,
      elo: g.estimatedOpeningElo,
      source: 'local' as const,
      openingName: g.openingName,
      blunders: g.blundersCount ?? 0,
      mistakes: g.mistakesCount ?? 0,
    })),
    ...ccGames
      .filter((g) => g.analyzed && typeof g.openingAccuracy === 'number' && typeof g.estimatedOpeningElo === 'number')
      .map((g) => ({
        ts: g.dateIso,
        acc: g.openingAccuracy!,
        elo: g.estimatedOpeningElo!,
        source: 'chesscom' as const,
        openingName: g.openingName,
        blunders: g.blundersCount ?? 0,
        mistakes: g.mistakesCount ?? 0,
      })),
  ].sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());

  const recent20 = recentAnalyzedAccuracies.slice(-20);
  const avgOpeningAccuracy =
    recent20.length > 0
      ? Math.round((recent20.reduce((s, x) => s + x.acc, 0) / recent20.length) * 10) / 10
      : null;

  const estimatedOpeningElo =
    recent20.length > 0
      ? Math.round(recent20.reduce((s, x) => s + x.elo, 0) / recent20.length)
      : settings.sparringElo;

  // Build Chess.com rating timelines per time control directly from imported games
  const chessComTimelines: Record<'rapid' | 'blitz' | 'bullet' | 'daily', Array<{ timestamp: string; elo: number; result: string; openingName: string }>> = {
    rapid: [],
    blitz: [],
    bullet: [],
    daily: [],
  };

  for (const g of [...ccGames].reverse()) {
    if (!g.rated || g.playerRating <= 0) continue;
    if (g.timeClass === 'rapid' || g.timeClass === 'blitz' || g.timeClass === 'bullet' || g.timeClass === 'daily') {
      chessComTimelines[g.timeClass].push({
        timestamp: g.dateIso,
        elo: g.playerRating,
        result: g.result,
        openingName: g.openingName,
      });
    }
  }

  const now = new Date();
  const dueMistakes = mistakes.filter((m) => isCardDue(m, now)).length;
  const masteredMistakes = mistakes.filter((m) => m.repetitions >= 3).length;
  const practiceSummary = buildOpeningPracticeStats(store.getOpeningAttempts(), localGames);

  res.json({
    settings,
    summary: {
      sparringElo: settings.sparringElo,
      sparringGamesPlayed: settings.sparringGamesPlayed,
      estimatedOpeningElo,
      avgOpeningAccuracy,
      totalLocalGames: localGames.length,
      totalChessComGames: ccGames.length,
      analyzedChessComGames: ccGames.filter((g) => g.analyzed).length,
      totalMistakes: mistakes.length,
      dueMistakes,
      masteredMistakes,
      uniqueOpeningsTried: practiceSummary.uniqueOpeningsTried,
      totalOpeningTries: practiceSummary.totalOpeningTries,
      totalPerfectRuns: practiceSummary.totalPerfectRuns,
      trainingStartedAt: ccProfile?.trainingStartedAt ?? settings.trainingStartedAt,
    },
    chessComProfile: ccProfile,
    eloHistory,
    chessComTimelines,
    accuracyTimeline: recentAnalyzedAccuracies.slice(-100),
    openingStats,
    openingPracticeStats: practiceSummary.stats,
    recommendations,
    recentLocalGames: localGames.slice(0, 25),
  });
});

progressRouter.patch('/settings', (req, res) => {
  const { sparringElo, defaultOpponentPresetId, autoSaveChessComMistakes } = req.body as {
    sparringElo?: number;
    defaultOpponentPresetId?: string;
    autoSaveChessComMistakes?: boolean;
  };
  const patch: Record<string, unknown> = {};
  if (typeof sparringElo === 'number' && sparringElo >= 400 && sparringElo <= 3000) {
    patch.sparringElo = Math.round(sparringElo);
  }
  if (typeof defaultOpponentPresetId === 'string') {
    patch.defaultOpponentPresetId = defaultOpponentPresetId;
  }
  if (typeof autoSaveChessComMistakes === 'boolean') {
    patch.autoSaveChessComMistakes = autoSaveChessComMistakes;
  }
  const updated = store.updateSettings(patch);
  res.json({ settings: updated });
});
