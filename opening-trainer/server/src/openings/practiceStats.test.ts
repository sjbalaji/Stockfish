import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateCountsByOpeningId, buildOpeningPracticeStats } from './practiceStats.js';
import type { LocalGameRecord, OpeningAttemptRecord } from '../types.js';

test('Opening Practice Stats: counts tried vs perfect accurately without double counting games', () => {
  const attempts: OpeningAttemptRecord[] = [
    {
      sessionId: 'drill-1',
      openingId: 'italian-giuoco-piano',
      playerColor: 'w',
      perfect: true,
      source: 'drill',
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:02:00.000Z',
    },
    {
      sessionId: 'drill-2',
      openingId: 'italian-giuoco-piano',
      playerColor: 'w',
      perfect: false,
      source: 'drill',
      createdAt: '2026-12-25T11:00:00.000Z',
      updatedAt: '2026-12-25T11:01:00.000Z',
    },
    // Same game already recorded in attempts -> must NOT be double-counted with localGames
    {
      sessionId: 'game:g-1',
      openingId: 'sicilian-najdorf',
      playerColor: 'b',
      perfect: true,
      source: 'play',
      createdAt: '2026-12-25T12:00:00.000Z',
      updatedAt: '2026-12-25T12:00:00.000Z',
    },
  ];

  const localGames: LocalGameRecord[] = [
    {
      id: 'g-1',
      createdAt: '2026-12-25T12:00:00.000Z',
      openingId: 'sicilian-najdorf',
      openingName: 'Sicilian Defense: Najdorf',
      playerColor: 'b',
      mode: 'play',
      feedbackMode: 'test',
      opponentPresetId: 'club_1400',
      opponentElo: 1400,
      result: 'win',
      rated: true,
      usedHintsOrUndo: false,
      movesUci: [],
      movesSan: [],
      evaluations: [],
      openingAccuracy: 97,
      overallAccuracy: 95,
      estimatedOpeningElo: 1850,
      mistakesCount: 0,
      blundersCount: 0,
      inaccuraciesCount: 0,
    },
    // Historical game not yet in openingAttempts.json -> should be included automatically!
    {
      id: 'g-legacy',
      createdAt: '2026-12-24T12:00:00.000Z',
      openingId: 'sicilian-najdorf',
      openingName: 'Sicilian Defense: Najdorf',
      playerColor: 'b',
      mode: 'play',
      feedbackMode: 'coach',
      opponentPresetId: 'club_1400',
      opponentElo: 1400,
      result: 'loss',
      rated: false,
      usedHintsOrUndo: true,
      movesUci: [],
      movesSan: [],
      evaluations: [],
      openingAccuracy: 78,
      overallAccuracy: 75,
      estimatedOpeningElo: 1300,
      mistakesCount: 2,
      blundersCount: 0,
      inaccuraciesCount: 1,
    },
  ];

  const byOpening = aggregateCountsByOpeningId(attempts, localGames);
  assert.deepEqual(byOpening.get('italian-giuoco-piano'), { triedCount: 2, perfectCount: 1 });
  assert.deepEqual(byOpening.get('sicilian-najdorf'), { triedCount: 2, perfectCount: 1 });

  const report = buildOpeningPracticeStats(attempts, localGames);
  assert.equal(report.uniqueOpeningsTried, 2);
  assert.equal(report.totalOpeningTries, 4);
  assert.equal(report.totalPerfectRuns, 2);
  assert.equal(report.stats.length, 2);
  assert.equal(report.stats[0].perfectRate, 50);
});
