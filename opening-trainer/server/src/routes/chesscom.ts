import { Router } from 'express';
import { syncChessComAccount } from '../chesscom/client.js';
import { analyzeChessComGame, buildOpeningReport } from '../chesscom/analyzer.js';
import { store } from '../storage/store.js';

export const chessComRouter = Router();

chessComRouter.get('/status', (_req, res) => {
  const profile = store.getChessComProfile();
  const games = store.getChessComGames();
  res.json({
    connected: Boolean(profile),
    profile,
    totalGames: games.length,
    analyzedGames: games.filter((g) => g.analyzed).length,
  });
});

chessComRouter.post('/connect', async (req, res) => {
  const { username, monthsBack = 6 } = req.body as { username?: string; monthsBack?: number };
  if (!username || !username.trim()) {
    res.status(400).json({ error: 'Chess.com username is required.' });
    return;
  }
  try {
    const result = await syncChessComAccount(username, monthsBack);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to connect to Chess.com';
    res.status(message.includes('404') ? 404 : 502).json({ error: message });
  }
});

chessComRouter.post('/sync', async (req, res) => {
  const profile = store.getChessComProfile();
  if (!profile) {
    res.status(400).json({ error: 'No Chess.com account connected yet.' });
    return;
  }
  const { monthsBack = 6 } = req.body as { monthsBack?: number };
  try {
    const result = await syncChessComAccount(profile.username, monthsBack);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync Chess.com games';
    res.status(502).json({ error: message });
  }
});

chessComRouter.post('/disconnect', (_req, res) => {
  store.saveChessComProfile(null);
  store.saveChessComGames([]);
  res.json({ disconnected: true });
});

chessComRouter.get('/games', (req, res) => {
  const { timeClass, color, analyzed, search, limit = '100' } = req.query as {
    timeClass?: string;
    color?: string;
    analyzed?: string;
    search?: string;
    limit?: string;
  };

  let games = store.getChessComGames();
  if (timeClass && timeClass !== 'all') {
    games = games.filter((g) => g.timeClass === timeClass);
  }
  if (color === 'w' || color === 'b') {
    games = games.filter((g) => g.playerColor === color);
  }
  if (analyzed === 'true') {
    games = games.filter((g) => g.analyzed);
  } else if (analyzed === 'false') {
    games = games.filter((g) => !g.analyzed);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    games = games.filter(
      (g) =>
        g.openingName.toLowerCase().includes(q) ||
        g.opponentUsername.toLowerCase().includes(q) ||
        g.eco.toLowerCase().includes(q),
    );
  }

  const cap = Math.max(1, Math.min(300, Number(limit) || 100));
  res.json({
    totalMatching: games.length,
    games: games.slice(0, cap).map((g) => ({
      ...g,
      // Omit heavy move evaluations list in bulk list responses
      evaluations: undefined,
    })),
  });
});

chessComRouter.get('/games/:id', (req, res) => {
  const game = store.getChessComGames().find((g) => g.id === req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Chess.com game not found' });
    return;
  }
  res.json({ game });
});

chessComRouter.get('/report', (_req, res) => {
  const ccGames = store.getChessComGames();
  const localGames = store.getLocalGames();
  const mistakes = store.getMistakes();
  const report = buildOpeningReport(ccGames, localGames, mistakes);
  res.json(report);
});

chessComRouter.post('/analyze-game/:id', async (req, res) => {
  const game = store.getChessComGames().find((g) => g.id === req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Game not found' });
    return;
  }
  const { fullGame = false, depth = 13 } = req.body as { fullGame?: boolean; depth?: number };
  const settings = store.getSettings();
  const result = await analyzeChessComGame(game, {
    maxPlies: fullGame ? 0 : 28,
    depth,
    autoSaveMistakes: settings.autoSaveChessComMistakes,
  });
  res.json({
    game: result.game,
    extractedMistakesCount: result.extractedMistakes.length,
  });
});

chessComRouter.get('/analyze-batch', async (req, res) => {
  const {
    limit = '10',
    timeClass = 'all',
    onlyUnanalyzed = 'true',
    fullGame = 'false',
    depth = '12',
  } = req.query as Record<string, string>;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let aborted = false;
  req.on('close', () => {
    aborted = true;
  });

  const sendEvent = (event: string, data: unknown) => {
    if (aborted) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  let targets = store.getChessComGames();
  if (timeClass && timeClass !== 'all') {
    targets = targets.filter((g) => g.timeClass === timeClass);
  }
  if (onlyUnanalyzed === 'true') {
    targets = targets.filter((g) => !g.analyzed);
  }

  const maxGames = Math.max(1, Math.min(50, Number(limit) || 10));
  targets = targets.slice(0, maxGames);

  sendEvent('start', { total: targets.length });

  const settings = store.getSettings();
  let totalMistakesExtracted = 0;

  for (let idx = 0; idx < targets.length; idx++) {
    if (aborted) break;
    const target = targets[idx];
    sendEvent('progress', {
      current: idx + 1,
      total: targets.length,
      gameId: target.id,
      openingName: target.openingName,
      opponent: target.opponentUsername,
    });

    try {
      const { game: analyzedGame, extractedMistakes } = await analyzeChessComGame(target, {
        maxPlies: fullGame === 'true' ? 0 : 28,
        depth: Math.max(10, Math.min(16, Number(depth) || 12)),
        autoSaveMistakes: settings.autoSaveChessComMistakes,
      });
      totalMistakesExtracted += extractedMistakes.length;
      sendEvent('gameAnalyzed', {
        current: idx + 1,
        total: targets.length,
        gameId: analyzedGame.id,
        openingName: analyzedGame.openingName,
        openingAccuracy: analyzedGame.openingAccuracy,
        estimatedOpeningElo: analyzedGame.estimatedOpeningElo,
        mistakesFound: extractedMistakes.length,
      });
    } catch (err) {
      sendEvent('gameError', {
        gameId: target.id,
        error: err instanceof Error ? err.message : 'Analysis failed',
      });
    }
  }

  sendEvent('done', {
    analyzedCount: targets.length,
    totalMistakesExtracted,
  });
  res.end();
});
