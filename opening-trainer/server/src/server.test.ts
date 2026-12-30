import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { OPENING_CATALOG, detectCatalogOpening, getBookMoveForOpening } from './openings/catalog.js';
import { scheduleSm2, isCardDue, normalizeFenForDedup } from './srs/sm2.js';
import { updateSparringElo, estimateOpeningEloFromAccuracy } from './rating/elo.js';
import { parseChessComRawGame, cleanOpeningNameFromEcoUrl } from './chesscom/client.js';
import { buildOpeningReport } from './chesscom/analyzer.js';
import {
  computeCoachMetrics,
  buildCoachInsights,
  generatePersonalizedPlan,
  evaluatePlanProgress,
  computeCompletionPct,
} from './coach/coachEngine.js';
import { enginePool } from './engine/enginePool.js';
import { evaluateSingleMove } from './analysis/classifier.js';
import { buildHintComparison, explainWhyMove } from './analysis/whyMove.js';
import { askGeminiCoach, buildChessCoachSystemPrompt, composeAgyPrompt } from './coach/geminiChat.js';
import { store } from './storage/store.js';
import type { MistakeCard } from './types.js';

// Isolate test data directory so tests never pollute real user data
const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opening-trainer-test-'));
process.env.DATA_DIR = tmpDataDir;

test('Opening Catalog: every opening has 100% legal moves, unique IDs, and 100+ GM Black lines', () => {
  assert.ok(OPENING_CATALOG.length >= 120, `Should have 120+ openings, found ${OPENING_CATALOG.length}`);
  const blackLines = OPENING_CATALOG.filter((o) => o.recommendedSide === 'b');
  assert.ok(blackLines.length >= 100, `Should have 100+ Black GM openings, found ${blackLines.length}`);

  const seenIds = new Set<string>();
  for (const opening of OPENING_CATALOG) {
    assert.ok(!seenIds.has(opening.id), `Duplicate opening id: ${opening.id}`);
    seenIds.add(opening.id);
    assert.ok(opening.moves.length >= 8, `${opening.id} should have at least 8 plies`);
    assert.ok(opening.tabiyaPly >= 4 && opening.tabiyaPly <= opening.moves.length);

    const chess = new Chess();
    for (const move of opening.moves) {
      const res = chess.move(move.san);
      assert.ok(res, `Illegal SAN move ${move.san} in ${opening.id}`);
      const expectedUci = `${res.from}${res.to}${res.promotion ?? ''}`;
      assert.equal(move.uci, expectedUci, `UCI mismatch in ${opening.id}`);
      assert.ok(move.comment.length > 5);
    }
  }

  const italianBook = getBookMoveForOpening('italian-giuoco-piano', ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
  assert.equal(italianBook?.move.san, 'Bc4');

  const detected = detectCatalogOpening(['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6']);
  assert.equal(detected?.id, 'sicilian-najdorf');
});

test('SM-2 Spaced Repetition: interval progression, reset on fail, and easeFactor floor', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  let card: MistakeCard = {
    id: 'test-1',
    fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    normalizedFen: normalizeFenForDedup('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'),
    playerColor: 'b',
    source: 'local',
    openingId: 'italian-giuoco-piano',
    openingName: 'Italian Game',
    playedMoveUci: 'f7f6',
    playedMoveSan: 'f6',
    bestMoveUci: 'e7e5',
    bestMoveSan: 'e5',
    acceptedMovesUci: ['e7e5', 'c7c5'],
    refutationPvUci: [],
    refutationPvSan: [],
    bestPvUci: ['e7e5'],
    bestPvSan: ['e5'],
    classification: 'blunder',
    evalDropCp: 250,
    winProbDrop: 0.25,
    explanation: 'Weakens king diagonal.',
    repetitions: 0,
    intervalDays: 1,
    easeFactor: 2.5,
    nextReviewAt: now.toISOString(),
    timesSeen: 0,
    timesSolved: 0,
    createdAt: now.toISOString(),
  };

  assert.equal(isCardDue(card, now), true);

  // Pass 1 -> 1 day
  card = scheduleSm2(card, true, false, now);
  assert.equal(card.repetitions, 1);
  assert.equal(card.intervalDays, 1);
  assert.equal(card.timesSolved, 1);

  // Pass 2 -> 3 days
  card = scheduleSm2(card, true, false, now);
  assert.equal(card.repetitions, 2);
  assert.equal(card.intervalDays, 3);

  // Pass 3 -> round(3 * easeFactor) >= 7 days
  card = scheduleSm2(card, true, false, now);
  assert.equal(card.repetitions, 3);
  assert.ok(card.intervalDays >= 7);

  // Fail -> resets repetitions to 0 and keeps card due immediately (intervalDays = 0)
  card = scheduleSm2(card, false, false, now);
  assert.equal(card.repetitions, 0);
  assert.equal(card.intervalDays, 0);
  assert.equal(isCardDue(card, now), true);
  assert.ok(card.easeFactor >= 1.3);
});

test('Elo & Opening Performance Rating calculations', () => {
  // Beating a higher-rated opponent yields larger positive delta
  const upset = updateSparringElo({
    currentElo: 1200,
    opponentElo: 1500,
    result: 'win',
    gamesPlayed: 5,
  });
  assert.ok(upset.delta > 20, `Expected > +20 Elo for upset win, got ${upset.delta}`);

  const lossToLower = updateSparringElo({
    currentElo: 1600,
    opponentElo: 1300,
    result: 'loss',
    gamesPlayed: 25,
  });
  assert.ok(lossToLower.delta < -12);

  const lowAccElo = estimateOpeningEloFromAccuracy(60);
  const highAccElo = estimateOpeningEloFromAccuracy(92);
  assert.ok(highAccElo > lowAccElo + 900);
});

test('Chess.com PGN/ECO parser and Opening Report aggregation', () => {
  assert.equal(
    cleanOpeningNameFromEcoUrl('https://www.chess.com/openings/Italian-Game-Giuoco-Piano-1.e4-e5-2.Nf3-Nc6'),
    'Italian Game Giuoco Piano',
  );

  const samplePgn = `[Event "Live Chess"]
[Site "Chess.com"]
[ECO "C50"]
[ECOUrl "https://www.chess.com/openings/Italian-Game-Giuoco-Piano"]
1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 1-0`;

  const parsed = parseChessComRawGame(
    {
      url: 'https://www.chess.com/game/live/123456',
      pgn: samplePgn,
      time_class: 'rapid',
      time_control: '600',
      end_time: 1700000000,
      rated: true,
      rules: 'chess',
      white: { username: 'TestPlayer', rating: 1450, result: 'win' },
      black: { username: 'Opponent99', rating: 1430, result: 'resigned' },
    },
    'testplayer',
  );

  assert.ok(parsed);
  assert.equal(parsed.playerColor, 'w');
  assert.equal(parsed.result, 'win');
  assert.equal(parsed.matchedCatalogId, 'italian-giuoco-piano');
  assert.equal(parsed.movesSan.length, 10);

  const report = buildOpeningReport([parsed], [], []);
  assert.equal(report.stats.length, 1);
  assert.equal(report.stats[0].winRate, 100);
});

test('Coach Diagnostic Engine: White/Black split, personalized plan generation, and auto-progress tracking', () => {
  const makeGame = (id: string, color: 'w' | 'b', result: 'win' | 'loss', openingName: string, catalogId: string) => ({
    id,
    url: `https://www.chess.com/game/live/${id}`,
    endTime: 1700000000 + Number(id),
    dateIso: new Date((1700000000 + Number(id)) * 1000).toISOString(),
    timeClass: 'rapid' as const,
    timeControl: '600',
    rated: true,
    playerColor: color,
    playerRating: 1350,
    opponentUsername: 'rival',
    opponentRating: 1350,
    result,
    resultDetail: result === 'win' ? 'win' : 'resigned',
    eco: 'C50',
    openingName,
    matchedCatalogId: catalogId,
    pgn: '',
    movesUci: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1', 'g8f6', 'd2d3', 'd7d6', 'c2c3', 'e8g8', 'h2h3', 'a7a6', 'b1d2', 'h7h6'],
    movesSan: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'd6', 'c3', 'O-O', 'h3', 'a6', 'Nd2', 'h6'],
    analyzed: false,
  });

  // Strong as White (4/4 wins), struggling as Black (0/4 losses in Sicilian)
  const ccGames = [
    makeGame('1', 'w', 'win', 'Italian Game', 'italian-giuoco-piano'),
    makeGame('2', 'w', 'win', 'Italian Game', 'italian-giuoco-piano'),
    makeGame('3', 'w', 'win', 'Italian Game', 'italian-giuoco-piano'),
    makeGame('4', 'w', 'win', 'Italian Game', 'italian-giuoco-piano'),
    makeGame('5', 'b', 'loss', 'Sicilian Defense', 'sicilian-najdorf'),
    makeGame('6', 'b', 'loss', 'Sicilian Defense', 'sicilian-najdorf'),
    makeGame('7', 'b', 'loss', 'Sicilian Defense', 'sicilian-najdorf'),
    makeGame('8', 'b', 'loss', 'Sicilian Defense', 'sicilian-najdorf'),
  ];

  const profile = {
    username: 'sample_player',
    lastSyncedAt: new Date().toISOString(),
    trainingStartedAt: new Date().toISOString(),
    syncedArchiveUrls: [],
    stats: { rapid: { current: 1350, best: 1400, win: 10, loss: 10, draw: 2 } },
  };
  const settings = {
    sparringElo: 1350,
    sparringGamesPlayed: 0,
    trainingStartedAt: new Date().toISOString(),
    defaultOpponentPresetId: 'club_1400',
    autoSaveChessComMistakes: true,
  };

  const metrics = computeCoachMetrics(profile, ccGames, [], []);
  assert.equal(metrics.whiteWinRate, 100);
  assert.equal(metrics.blackWinRate, 0);
  assert.equal(metrics.castleByMove10Rate, 100);

  const { strengths, improvements } = buildCoachInsights(metrics, ccGames, [], []);
  assert.ok(strengths.some((s) => s.title.includes('Italian Game')));
  assert.ok(improvements.some((i) => i.title.includes('Black') || i.title.includes('Sicilian')));

  const plan = generatePersonalizedPlan(profile, ccGames, [], [], settings);
  assert.ok(plan.tasks.length >= 4);
  const sicilianTask = plan.tasks.find((t) => t.actionType === 'drill_opening' && t.catalogId === 'sicilian-najdorf');
  assert.ok(sicilianTask, 'Coach plan should prioritize weakest Chess.com opening (Sicilian as Black)');
  assert.equal(sicilianTask.playerColor, 'b');

  // Simulate user completing 1 Sicilian Black session after plan creation
  const futureTime = new Date(Date.now() + 2000).toISOString();
  const updated = evaluatePlanProgress(
    plan,
    ccGames,
    [
      {
        id: 'loc-1',
        createdAt: futureTime,
        openingId: 'sicilian-najdorf',
        openingName: 'Sicilian Defense: Najdorf Variation',
        playerColor: 'b',
        mode: 'drill',
        feedbackMode: 'coach',
        opponentPresetId: 'club_1400',
        opponentElo: 1400,
        result: 'incomplete',
        rated: false,
        usedHintsOrUndo: false,
        movesUci: [],
        movesSan: [],
        evaluations: [],
        openingAccuracy: 88,
        overallAccuracy: 88,
        estimatedOpeningElo: 1750,
        mistakesCount: 0,
        blundersCount: 0,
        inaccuraciesCount: 0,
      },
    ],
    [],
  );

  const trackedTask = updated.tasks.find((t) => t.id === sicilianTask.id);
  assert.equal(trackedTask?.currentCount, 1);
  assert.ok(computeCompletionPct(updated) > 0);
});

test('Why-This-Move Rationale Engine: explains development, attacking undefended pawns, and castling', () => {
  // 1. e4 e5 2. Nf3 -> develops knight off back rank and attacks undefended e5 pawn
  const c1 = new Chess();
  c1.move('e4');
  c1.move('e5');
  const nf3 = explainWhyMove({
    fenBefore: c1.fen(),
    moveUci: 'g1f3',
    pvSan: ['Nf3', 'Nc6', 'Bc4'],
  });
  assert.ok(nf3.reasons.some((r) => r.toLowerCase().includes('develop')));
  assert.ok(nf3.reasons.some((r) => r.toLowerCase().includes('e5')));
  assert.ok(nf3.whatItSetsUp?.includes('Nc6'));

  // Castling kingside
  const c2 = new Chess('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  const castle = explainWhyMove({ fenBefore: c2.fen(), moveUci: 'e1g1' });
  assert.ok(castle.headline.toLowerCase().includes('castle'));
  assert.ok(castle.reasons.some((r) => r.toLowerCase().includes('king')));
});

test('Gemini Coach Chat: builds rich board+profile prompt and handles Gemini API response', async () => {
  const prompt = buildChessCoachSystemPrompt(true, {
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2',
    openingName: 'Vienna Game',
    playerColor: 'w',
    movesSan: ['e4', 'e5', 'Nc3'],
    evalSummary: 'Eval: +0.2',
  });
  assert.ok(prompt.includes('Vienna Game'));
  assert.ok(prompt.includes('e4 e5 Nc3'));

  store.updateSettings({ geminiApiKey: 'mock-gemini-key-for-unit-test', geminiModel: 'gemini-2.5-flash' });

  let capturedUrl = '';
  let capturedKey = '';
  const mockFetch = async (url: string, init?: RequestInit) => {
    capturedUrl = url;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    capturedKey = headers['x-goog-api-key'] ?? '';
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: '### Vienna Game Plan\n- Play **f4** when Black allows it.' }],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const res = await askGeminiCoach({
    message: 'How do I play the Vienna Game?',
    history: [],
    includeUserProfile: true,
    fetchFn: mockFetch,
  });

  assert.ok(capturedUrl.includes('gemini-2.5-flash:generateContent'));
  assert.equal(capturedKey, 'mock-gemini-key-for-unit-test');
  assert.ok(res.replyText.includes('Vienna Game Plan'));

  const agyPrompt = composeAgyPrompt({
    message: 'Why did I drop my bishop?',
    history: [{ id: '1', role: 'user', text: 'Hello Coach', timestamp: new Date().toISOString() }],
    includeUserProfile: true,
    boardContext: { fen: 'start', openingName: 'Italian Game', movesSan: ['e4', 'e5'] },
  });
  assert.ok(agyPrompt.includes('Do NOT use tools'));
  assert.ok(agyPrompt.includes('Why did I drop my bishop?'));
  assert.ok(agyPrompt.includes('Italian Game'));
});

test('Live Stockfish integration: MultiPV analysis, blunder detection, and Elo-limited opponent move', async () => {
  await enginePool.init();
  const health = enginePool.getHealth();
  assert.equal(health.ready, true);

  // Position where Black hangs the queen / walks into Scholar's Mate (1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? allowing Qxf7#)
  const chess = new Chess();
  ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4'].forEach((m) => chess.move(m));
  const fenBefore = chess.fen();

  const { evaluation } = await evaluateSingleMove({
    ply: 6,
    fenBefore,
    playedMoveUci: 'g8f6',
    movesUciBefore: ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4'],
    depth: 12,
  });

  assert.equal(evaluation.classification, 'blunder', `Expected blunder for 3...Nf6?? allowing Qxf7#, got ${evaluation.classification}`);
  assert.equal(evaluation.refutationPvSan[0], 'Qxf7#');
  assert.ok(evaluation.explanation.toLowerCase().includes('mate'), `Expected mate explanation, got: ${evaluation.explanation}`);

  // Test opponent move with limited strength preset
  const opp = await enginePool.getOpponentMove(new Chess().fen(), 'club_1400');
  assert.ok(opp.moveUci.length >= 4);
  assert.ok(opp.moveSan.length >= 2);

  // Test 4-move Hint comparison via MultiPV 4
  const hintAnalysis = await enginePool.analyzePosition(fenBefore, { depth: 11, multipv: 4 });
  const hintComp = buildHintComparison({ analysis: hintAnalysis });
  assert.ok(hintComp.bestMoveSan.length >= 2);
  assert.equal(hintComp.alternatives.length, 3, 'Should return 3 alternative moves compared against #1');
  assert.ok(hintComp.whyBestSummary.includes(hintComp.bestMoveSan));
  for (const alt of hintComp.alternatives) {
    assert.ok(alt.whyWorseThanBest.length > 10);
  }

  await enginePool.shutdown();
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
});
