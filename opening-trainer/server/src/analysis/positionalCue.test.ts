import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPositionalCue } from './positionalCue.js';

test('Positional Cue Generator: produces insightful cues without spoiling bestMoveSan or playedMoveSan', () => {
  const cases = [
    {
      name: 'Castling / King safety',
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      playerColor: 'w' as const,
      playedMoveUci: 'f3g5',
      playedMoveSan: 'Ng5',
      bestMoveUci: 'e1g1',
      bestMoveSan: 'O-O',
      bestPvUci: ['e1g1', 'd7d6', 'c2c3'],
      refutationPvUci: ['d7d5'],
    },
    {
      name: 'Free capture',
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      playerColor: 'w' as const,
      playedMoveUci: 'a2a3',
      playedMoveSan: 'a3',
      bestMoveUci: 'f3e5',
      bestMoveSan: 'Nxe5',
      bestPvUci: ['f3e5', 'c6e5'],
      refutationPvUci: ['g8f6'],
    },
    {
      name: 'Development off back rank',
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      playerColor: 'w' as const,
      playedMoveUci: 'h2h3',
      playedMoveSan: 'h3',
      bestMoveUci: 'g1f3',
      bestMoveSan: 'Nf3',
      bestPvUci: ['g1f3', 'b8c6', 'f1c4'],
      refutationPvUci: ['g8f6'],
    },
  ];

  for (const c of cases) {
    const cue = buildPositionalCue(c);
    assert.ok(cue.theme.length > 0, `Missing theme for ${c.name}`);
    assert.ok(cue.clue.length > 15, `Clue too short for ${c.name}`);
    assert.ok(cue.checklist.length >= 2, `Expected >=2 checklist items for ${c.name}`);

    const combined = `${cue.theme} ${cue.clue} ${cue.checklist.join(' ')} ${cue.focusArea}`;
    assert.ok(
      !combined.includes(c.bestMoveSan),
      `Cue spoiled bestMoveSan "${c.bestMoveSan}" in "${combined}"`,
    );
    assert.ok(
      !combined.includes(c.playedMoveSan),
      `Cue spoiled playedMoveSan "${c.playedMoveSan}" in "${combined}"`,
    );
    assert.ok(
      !combined.includes(c.bestMoveUci),
      `Cue spoiled bestMoveUci "${c.bestMoveUci}" in "${combined}"`,
    );
  }
});
