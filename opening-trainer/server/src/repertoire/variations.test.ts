import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { discoverVariationsForOpening, scheduleRepertoireReview } from './variations.js';
import { enginePool } from '../engine/enginePool.js';
import type { RepertoireVariation } from '../types.js';

test('Repertoire Variations: SM-2 spacing, custom minute delays, and fail reset', () => {
  const base: RepertoireVariation = {
    id: 'var-1',
    parentOpeningId: 'italian-giuoco-piano',
    openingName: 'Italian Game',
    variationName: 'Two Knights Defense',
    playerColor: 'w',
    source: 'catalog-variation',
    branchPly: 5,
    triggerMoveSan: 'Nf6',
    triggerMoveUci: 'g8f6',
    whyOpponentPlaysIt: 'Counterattacks e4 immediately.',
    moves: [],
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    nextReviewAt: new Date(0).toISOString(),
    timesPlayed: 0,
    timesPassed: 0,
    bestAccuracy: 0,
    createdAt: new Date(0).toISOString(),
  };

  const t0 = new Date('2026-12-25T10:00:00.000Z');
  // 1. Custom 10-minute quick retest
  const r1 = scheduleRepertoireReview(base, { passed: true, retestDelayMinutes: 10, now: t0 });
  assert.equal(r1.updated.repetitions, 1);
  assert.equal(new Date(r1.updated.nextReviewAt).getTime() - t0.getTime(), 10 * 60 * 1000);
  assert.match(r1.nextReviewLabel, /10 min/);

  // 2. Standard SM-2 progression (1d -> 3d -> 7+d)
  const sm1 = scheduleRepertoireReview(base, { passed: true, now: t0 });
  assert.equal(sm1.updated.intervalDays, 1);
  const sm2 = scheduleRepertoireReview(sm1.updated, { passed: true, now: t0 });
  assert.equal(sm2.updated.intervalDays, 3);
  const sm3 = scheduleRepertoireReview(sm2.updated, { passed: true, now: t0 });
  assert.ok(sm3.updated.intervalDays >= 7);

  // 3. Failure resets streak and makes due immediately
  const fail = scheduleRepertoireReview(sm3.updated, { passed: false, now: t0 });
  assert.equal(fail.updated.repetitions, 0);
  assert.equal(fail.updated.intervalDays, 0);
  assert.equal(new Date(fail.updated.nextReviewAt).getTime(), t0.getTime());
});

test('Repertoire Variations: discovers legal catalog siblings and Stockfish sidelines', async () => {
  const result = await discoverVariationsForOpening({
    openingId: 'italian-giuoco-piano',
    playerColor: 'w',
    includeEngineSidelines: true,
  });

  assert.equal(result.mainLine.parentOpeningId, 'italian-giuoco-piano');
  assert.ok(result.suggestions.length >= 2, `Expected >=2 suggestions, got ${result.suggestions.length}`);
  assert.ok(
    result.suggestions.some((s) => s.source === 'catalog-variation'),
    'Should include at least one catalog sibling variation',
  );
  assert.ok(
    result.suggestions.some((s) => s.source === 'engine-sideline'),
    'Should include at least one dynamic Stockfish sideline',
  );

  // Validate 100% legal moves on every single suggested variation
  for (const s of result.suggestions) {
    const chess = new Chess();
    for (const m of s.moves) {
      const applied = chess.move({
        from: m.uci.slice(0, 2),
        to: m.uci.slice(2, 4),
        promotion: m.uci.length >= 5 ? m.uci[4] : undefined,
      });
      assert.ok(applied, `Illegal move ${m.uci} in suggested variation "${s.variationName}"`);
    }
  }

  await enginePool.shutdown();
});
