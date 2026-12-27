import crypto from 'node:crypto';
import { Router } from 'express';
import { OPENING_CATALOG } from '../openings/catalog.js';
import { aggregateCountsByOpeningId } from '../openings/practiceStats.js';
import { OPPONENT_PRESETS } from '../engine/enginePool.js';
import { store } from '../storage/store.js';
import type { PlayerColor } from '../types.js';

export const openingsRouter = Router();

openingsRouter.get('/', (_req, res) => {
  const localGames = store.getLocalGames();
  const ccGames = store.getChessComGames();
  const mistakes = store.getMistakes();
  const attempts = store.getOpeningAttempts();
  const practiceCounts = aggregateCountsByOpeningId(attempts, localGames);

  const enriched = OPENING_CATALOG.map((opening) => {
    const localMatching = localGames.filter((g) => g.openingId === opening.id);
    const ccMatching = ccGames.filter((g) => g.matchedCatalogId === opening.id);
    const mistakeCount = mistakes.filter((m) => m.openingId === opening.id).length;
    const practice = practiceCounts.get(opening.id) ?? { triedCount: 0, perfectCount: 0 };

    const ccWins = ccMatching.filter((g) => g.result === 'win').length;
    const ccDraws = ccMatching.filter((g) => g.result === 'draw').length;
    const ccWinRate =
      ccMatching.length > 0 ? Math.round(((ccWins + 0.5 * ccDraws) / ccMatching.length) * 100) : null;

    const avgLocalAcc =
      localMatching.length > 0
        ? Math.round(
            (localMatching.reduce((s, g) => s + g.openingAccuracy, 0) / localMatching.length) * 10,
          ) / 10
        : null;

    return {
      ...opening,
      stats: {
        localSessions: localMatching.length,
        triedCount: practice.triedCount,
        perfectCount: practice.perfectCount,
        avgLocalAccuracy: avgLocalAcc,
        chessComGames: ccMatching.length,
        chessComWinRate: ccWinRate,
        savedMistakes: mistakeCount,
      },
    };
  });

  res.json({
    openings: enriched,
    opponentPresets: OPPONENT_PRESETS,
  });
});

openingsRouter.post('/:id/attempt', (req, res) => {
  const openingId = req.params.id;
  const {
    sessionId,
    playerColor,
    perfect = false,
    source = 'drill',
  } = req.body as {
    sessionId?: string;
    playerColor?: PlayerColor;
    perfect?: boolean;
    source?: 'drill' | 'variation' | 'play';
  };

  if (!openingId || (playerColor !== 'w' && playerColor !== 'b')) {
    res.status(400).json({ error: 'openingId and playerColor ("w" or "b") are required' });
    return;
  }

  const attempt = store.upsertOpeningAttempt({
    sessionId: sessionId && sessionId.trim() ? sessionId : crypto.randomUUID(),
    openingId,
    playerColor,
    perfect: Boolean(perfect),
    source,
  });

  const counts = aggregateCountsByOpeningId(store.getOpeningAttempts(), store.getLocalGames()).get(
    openingId,
  ) ?? { triedCount: 1, perfectCount: perfect ? 1 : 0 };

  res.json({ attempt, ...counts });
});
