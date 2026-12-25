import { Router } from 'express';
import { OPENING_CATALOG } from '../openings/catalog.js';
import { OPPONENT_PRESETS } from '../engine/enginePool.js';
import { store } from '../storage/store.js';

export const openingsRouter = Router();

openingsRouter.get('/', (_req, res) => {
  const localGames = store.getLocalGames();
  const ccGames = store.getChessComGames();
  const mistakes = store.getMistakes();

  const enriched = OPENING_CATALOG.map((opening) => {
    const localMatching = localGames.filter((g) => g.openingId === opening.id);
    const ccMatching = ccGames.filter((g) => g.matchedCatalogId === opening.id);
    const mistakeCount = mistakes.filter((m) => m.openingId === opening.id).length;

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
