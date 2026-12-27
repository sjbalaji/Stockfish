import { Router } from 'express';
import {
  discoverVariationsForOpening,
  isVariationDue,
  scheduleRepertoireReview,
} from '../repertoire/variations.js';
import { store } from '../storage/store.js';
import type { OpeningMove, PlayerColor, RepertoireVariation, VariationSource } from '../types.js';

export const repertoireRouter = Router();

repertoireRouter.get('/', (req, res) => {
  const parentOpeningId = req.query.parentOpeningId as string | undefined;
  const color = req.query.color as PlayerColor | undefined;
  const dueOnly = req.query.dueOnly === 'true';

  const now = new Date();
  let items = store.getRepertoire();

  const totalCount = items.length;
  const dueCount = items.filter((v) => isVariationDue(v, now)).length;
  const masteredCount = items.filter((v) => v.repetitions >= 3).length;

  if (parentOpeningId) {
    items = items.filter((v) => v.parentOpeningId === parentOpeningId);
  }
  if (color === 'w' || color === 'b') {
    items = items.filter((v) => v.playerColor === color);
  }
  if (dueOnly) {
    items = items.filter((v) => isVariationDue(v, now));
  }

  // Sort: due items first (never-played first, then earliest due), then upcoming soonest first
  items.sort((a, b) => {
    const aDue = isVariationDue(a, now);
    const bDue = isVariationDue(b, now);
    if (aDue !== bDue) return aDue ? -1 : 1;
    if (aDue && bDue && (a.timesPlayed === 0) !== (b.timesPlayed === 0)) {
      return a.timesPlayed === 0 ? -1 : 1;
    }
    return new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime();
  });

  res.json({
    variations: items,
    dueCount,
    masteredCount,
    totalCount,
  });
});

repertoireRouter.post('/suggest', async (req, res) => {
  const { openingId, playerColor, movesUci, includeEngineSidelines = true } = req.body as {
    openingId?: string;
    playerColor?: PlayerColor;
    movesUci?: string[];
    includeEngineSidelines?: boolean;
  };

  if (!openingId || (playerColor !== 'w' && playerColor !== 'b')) {
    res.status(400).json({ error: 'openingId and playerColor ("w" or "b") are required' });
    return;
  }

  try {
    const result = await discoverVariationsForOpening({
      openingId,
      playerColor,
      movesUci,
      includeEngineSidelines,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to suggest variations',
    });
  }
});

interface AddVariationPayload {
  parentOpeningId: string;
  openingName: string;
  variationName: string;
  eco?: string;
  playerColor: PlayerColor;
  source: VariationSource;
  catalogOpeningId?: string;
  branchPly: number;
  triggerMoveSan?: string;
  triggerMoveUci?: string;
  whyOpponentPlaysIt: string;
  moves: OpeningMove[];
  initialPassed?: boolean;
  usedHint?: boolean;
  accuracy?: number;
  retestDelayMinutes?: number;
}

function addSingleVariation(body: AddVariationPayload): RepertoireVariation {
  const now = new Date();
  const base = store.upsertRepertoireVariation({
    parentOpeningId: body.parentOpeningId,
    openingName: body.openingName,
    variationName: body.variationName,
    eco: body.eco,
    playerColor: body.playerColor,
    source: body.source ?? 'engine-sideline',
    catalogOpeningId: body.catalogOpeningId,
    branchPly: body.branchPly ?? 0,
    triggerMoveSan: body.triggerMoveSan,
    triggerMoveUci: body.triggerMoveUci,
    whyOpponentPlaysIt: body.whyOpponentPlaysIt ?? '',
    moves: body.moves,
  });

  if (body.initialPassed) {
    const { updated } = scheduleRepertoireReview(base, {
      passed: true,
      usedHint: body.usedHint ?? false,
      accuracy: body.accuracy ?? 100,
      retestDelayMinutes: body.retestDelayMinutes,
      now,
    });
    return store.updateRepertoireVariation(updated);
  }

  if (body.retestDelayMinutes !== undefined && body.retestDelayMinutes > 0) {
    const nextDate = new Date(now.getTime() + body.retestDelayMinutes * 60 * 1000);
    return store.updateRepertoireVariation({
      ...base,
      intervalDays: body.retestDelayMinutes / 1440,
      nextReviewAt: nextDate.toISOString(),
    });
  }

  return base;
}

repertoireRouter.post('/', (req, res) => {
  const body = req.body as AddVariationPayload;
  if (!body.parentOpeningId || !body.variationName || !Array.isArray(body.moves) || body.moves.length === 0) {
    res.status(400).json({ error: 'parentOpeningId, variationName, and non-empty moves are required' });
    return;
  }

  const variation = addSingleVariation(body);
  res.json({ variation });
});

repertoireRouter.post('/bulk', (req, res) => {
  const { items, retestDelayMinutes } = req.body as {
    items?: AddVariationPayload[];
    retestDelayMinutes?: number;
  };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'items array is required' });
    return;
  }

  const added: RepertoireVariation[] = [];
  for (const item of items) {
    if (!item.parentOpeningId || !item.variationName || !Array.isArray(item.moves) || item.moves.length === 0) {
      continue;
    }
    added.push(
      addSingleVariation({
        ...item,
        retestDelayMinutes: item.retestDelayMinutes ?? retestDelayMinutes,
      }),
    );
  }

  res.json({ variations: added, count: added.length });
});

repertoireRouter.post('/:id/result', (req, res) => {
  const id = req.params.id;
  const { passed, usedHint = false, accuracy, retestDelayMinutes } = req.body as {
    passed?: boolean;
    usedHint?: boolean;
    accuracy?: number;
    retestDelayMinutes?: number;
  };

  if (typeof passed !== 'boolean') {
    res.status(400).json({ error: 'passed (boolean) is required' });
    return;
  }

  const existing = store.getRepertoire().find((v) => v.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Variation not found' });
    return;
  }

  const { updated, nextReviewLabel } = scheduleRepertoireReview(existing, {
    passed,
    usedHint,
    accuracy,
    retestDelayMinutes,
  });
  store.updateRepertoireVariation(updated);

  store.upsertOpeningAttempt({
    sessionId: `variation:${existing.id}:${Date.now()}`,
    openingId: existing.catalogOpeningId ?? existing.parentOpeningId,
    playerColor: existing.playerColor,
    perfect: passed && !usedHint,
    source: 'variation',
  });

  res.json({
    variation: updated,
    nextReviewLabel,
  });
});

repertoireRouter.delete('/:id', (req, res) => {
  const ok = store.deleteRepertoireVariation(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Variation not found' });
    return;
  }
  res.json({ deleted: true });
});
