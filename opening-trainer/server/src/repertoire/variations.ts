import { Chess } from 'chess.js';
import { enginePool } from '../engine/enginePool.js';
import { detectCatalogOpening, getOpeningById, OPENING_CATALOG } from '../openings/catalog.js';
import { explainWhyMove } from '../analysis/whyMove.js';
import { store } from '../storage/store.js';
import type {
  OpeningLine,
  OpeningMove,
  PlayerColor,
  RepertoireVariation,
  SuggestedVariation,
} from '../types.js';

export function isVariationDue(v: RepertoireVariation, now: Date = new Date()): boolean {
  return new Date(v.nextReviewAt).getTime() <= now.getTime();
}

export function formatIntervalHuman(intervalDays: number): string {
  const minutes = Math.round(intervalDays * 1440);
  if (minutes <= 0) return 'now';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'}`;
  const days = Math.max(1, Math.round(intervalDays));
  return `${days} day${days === 1 ? '' : 's'}`;
}

/**
 * SM-2 spaced repetition scheduler for opening main lines & variations.
 * Supports optional explicit delay in minutes (e.g. 10 min, 60 min, 1 day, 3 days)
 * so the player can choose quick same-day retests or classic multi-day SM-2 spacing.
 */
export function scheduleRepertoireReview(
  variation: RepertoireVariation,
  options: {
    passed: boolean;
    usedHint?: boolean;
    accuracy?: number;
    retestDelayMinutes?: number;
    now?: Date;
  },
): { updated: RepertoireVariation; nextReviewLabel: string } {
  const now = options.now ?? new Date();
  const passed = options.passed;
  const usedHint = options.usedHint ?? false;
  const accuracy = options.accuracy ?? (passed ? (usedHint ? 88 : 100) : 55);
  const quality = !passed ? 1 : usedHint ? 3 : 5;

  let { repetitions, intervalDays, easeFactor } = variation;

  if (!passed) {
    repetitions = 0;
    intervalDays = options.retestDelayMinutes ? options.retestDelayMinutes / 1440 : 0;
  } else {
    if (options.retestDelayMinutes !== undefined && options.retestDelayMinutes > 0) {
      intervalDays = options.retestDelayMinutes / 1440;
    } else if (usedHint) {
      // Passed with hint -> short retest (6 hours or 1 day max)
      intervalDays = repetitions === 0 ? 0.25 : 1;
    } else if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 3;
    } else {
      intervalDays = Math.max(4, Math.round(Math.max(1, intervalDays) * easeFactor));
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  easeFactor = Math.round(Math.max(1.3, easeFactor) * 100) / 100;

  const nextDate = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000);

  const updated: RepertoireVariation = {
    ...variation,
    repetitions,
    intervalDays,
    easeFactor,
    nextReviewAt: nextDate.toISOString(),
    lastReviewedAt: now.toISOString(),
    timesPlayed: variation.timesPlayed + 1,
    timesPassed: passed ? variation.timesPassed + 1 : variation.timesPassed,
    bestAccuracy: Math.max(variation.bestAccuracy, Math.round(accuracy)),
  };

  return {
    updated,
    nextReviewLabel: passed
      ? `Next retest in ${formatIntervalHuman(intervalDays)}`
      : intervalDays > 0
        ? `Scheduled again in ${formatIntervalHuman(intervalDays)}`
        : 'Due now — retry to lock it in',
  };
}

function formatScoreWhite(cpWhite: number, mateWhite: number | null): string {
  if (mateWhite !== null) {
    return `${mateWhite > 0 ? '+' : '-'}M${Math.abs(mateWhite)}`;
  }
  const pawns = cpWhite / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function formatMoveLabel(plyIndex: number, san: string): string {
  const moveNum = Math.floor(plyIndex / 2) + 1;
  return plyIndex % 2 === 0 ? `${moveNum}.${san}` : `${moveNum}...${san}`;
}

function isOpponentPly(plyIndex: number, playerColor: PlayerColor): boolean {
  const sideToMove: PlayerColor = plyIndex % 2 === 0 ? 'w' : 'b';
  return sideToMove !== playerColor;
}

function sharedPrefixLength(a: OpeningMove[], b: OpeningMove[]): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i].uci === b[i].uci) i++;
  return i;
}

function buildMainLineCardInput(opening: OpeningLine, playerColor: PlayerColor): SuggestedVariation {
  return {
    parentOpeningId: opening.id,
    openingName: opening.name,
    variationName: `Main Line: ${opening.variation}`,
    eco: opening.eco,
    playerColor,
    source: 'mainline',
    catalogOpeningId: opening.id,
    branchPly: 0,
    whyOpponentPlaysIt: opening.summary,
    moves: opening.moves,
    alreadyAdded: false,
  };
}

export async function discoverVariationsForOpening(params: {
  openingId: string;
  playerColor: PlayerColor;
  movesUci?: string[];
  includeEngineSidelines?: boolean;
}): Promise<{
  mainLine: SuggestedVariation;
  suggestions: SuggestedVariation[];
  existingVariations: RepertoireVariation[];
}> {
  const parent = getOpeningById(params.openingId);
  if (!parent) {
    throw new Error(`Opening "${params.openingId}" not found`);
  }

  const allSaved = store.getRepertoire();
  const existingForOpening = allSaved.filter(
    (v) => v.parentOpeningId === parent.id && v.playerColor === params.playerColor,
  );

  const findExisting = (variationName: string, moves: OpeningMove[]): RepertoireVariation | undefined => {
    const key = moves.map((m) => m.uci).join(' ');
    return allSaved.find(
      (v) =>
        v.playerColor === params.playerColor &&
        ((v.parentOpeningId === parent.id && v.variationName === variationName) ||
          v.moves.map((m) => m.uci).join(' ') === key),
    );
  };

  const mainLine = buildMainLineCardInput(parent, params.playerColor);
  const existingMain = findExisting(mainLine.variationName, mainLine.moves);
  if (existingMain) {
    mainLine.alreadyAdded = true;
    mainLine.existingVariationId = existingMain.id;
  }

  const suggestions: SuggestedVariation[] = [];
  const seenBranchKeys = new Set<string>();

  // 1. Discover Catalog Sibling Variations (fast, curated GM lines sharing this opening stem)
  const siblingCandidates = OPENING_CATALOG.filter((o) => o.id !== parent.id)
    .map((o) => {
      const shared = sharedPrefixLength(parent.moves, o.moves);
      const sameFamily = o.name.toLowerCase() === parent.name.toLowerCase();
      const divergesOnOpponent = shared < o.moves.length && isOpponentPly(shared, params.playerColor);
      return { opening: o, shared, sameFamily, divergesOnOpponent };
    })
    .filter((c) => (c.shared >= 2 && c.divergesOnOpponent) || (c.sameFamily && c.shared >= 2))
    .sort((a, b) => {
      if (a.divergesOnOpponent !== b.divergesOnOpponent) return a.divergesOnOpponent ? -1 : 1;
      if (b.shared !== a.shared) return b.shared - a.shared;
      return (b.opening.gmWinRate ?? 50) - (a.opening.gmWinRate ?? 50);
    });

  for (const cand of siblingCandidates) {
    if (suggestions.length >= 4) break;
    const branchPly = Math.min(cand.shared, cand.opening.moves.length - 1);
    const trigger = cand.opening.moves[branchPly];
    if (!trigger) continue;

    const branchKey = `${branchPly}:${trigger.uci}`;
    if (seenBranchKeys.has(branchKey)) continue;
    seenBranchKeys.add(branchKey);

    const varName =
      cand.opening.name === parent.name
        ? cand.opening.variation
        : `${cand.opening.name}: ${cand.opening.variation}`;

    const existing = findExisting(varName, cand.opening.moves);
    suggestions.push({
      parentOpeningId: parent.id,
      openingName: parent.name,
      variationName: varName,
      eco: cand.opening.eco,
      playerColor: params.playerColor,
      source: 'catalog-variation',
      catalogOpeningId: cand.opening.id,
      branchPly,
      triggerMoveSan: trigger.san,
      triggerMoveUci: trigger.uci,
      whyOpponentPlaysIt: `Branches at ${formatMoveLabel(branchPly, trigger.san)}: ${trigger.comment} ${cand.opening.summary}`,
      moves: cand.opening.moves,
      alreadyAdded: Boolean(existing),
      existingVariationId: existing?.id,
    });
  }

  // 2. Discover Dynamic Stockfish Opponent Sidelines (MultiPV at key opponent branch points)
  if (params.includeEngineSidelines !== false) {
    const oppPlies: number[] = [];
    const maxPly = Math.min(parent.moves.length - 1, 9);
    for (let p = 1; p <= maxPly; p++) {
      if (isOpponentPly(p, params.playerColor)) {
        oppPlies.push(p);
      }
    }

    // Pick up to 2 strategic opponent branch points (e.g. near tabiya and one earlier/later move)
    const chosenBranchPlies: number[] = [];
    if (oppPlies.length > 0) {
      const nearTabiya =
        oppPlies.find((p) => p >= Math.max(2, parent.tabiyaPly - 2)) ?? oppPlies[oppPlies.length - 1];
      chosenBranchPlies.push(nearTabiya);
      const secondary = oppPlies.find((p) => p !== nearTabiya && p >= 2) ?? oppPlies[0];
      if (secondary !== undefined && secondary !== nearTabiya) {
        chosenBranchPlies.push(secondary);
      }
    }

    for (const branchPly of chosenBranchPlies) {
      if (suggestions.length >= 6) break;

      const chess = new Chess();
      let validPrefix = true;
      for (let i = 0; i < branchPly; i++) {
        const m = parent.moves[i];
        const applied = chess.move({
          from: m.uci.slice(0, 2),
          to: m.uci.slice(2, 4),
          promotion: m.uci.length >= 5 ? m.uci[4] : undefined,
        });
        if (!applied) {
          validPrefix = false;
          break;
        }
      }
      if (!validPrefix || chess.isGameOver()) continue;

      try {
        const analysis = await enginePool.analyzePosition(chess.fen(), { depth: 11, multipv: 4 });
        const mainLineUci = parent.moves[branchPly]?.uci;
        const oppColor: PlayerColor = params.playerColor === 'w' ? 'b' : 'w';
        const sign = oppColor === 'w' ? 1 : -1;
        const bestOppCp = (analysis.lines[0]?.scoreCpWhite ?? 0) * sign;

        for (const line of analysis.lines) {
          if (suggestions.length >= 6) break;
          const triggerUci = line.pvUci[0];
          const triggerSan = line.pvSan[0];
          if (!triggerUci || !triggerSan || triggerUci === mainLineUci) continue;

          // Keep realistic opponent sidelines (skip obvious blunders > 130cp worse than best)
          const candOppCp = line.scoreCpWhite * sign;
          if (bestOppCp - candOppCp > 130) continue;

          const branchKey = `${branchPly}:${triggerUci}`;
          if (seenBranchKeys.has(branchKey)) continue;
          seenBranchKeys.add(branchKey);

          // Build full legal OpeningMove[] sequence from Move 1 through 6 plies of the sideline
          const sim = new Chess(chess.fen());
          const tailMoves: OpeningMove[] = [];
          const tailPlies = Math.min(line.pvUci.length, 6);
          for (let j = 0; j < tailPlies; j++) {
            const u = line.pvUci[j];
            const fenBefore = sim.fen();
            try {
              const applied = sim.move({
                from: u.slice(0, 2),
                to: u.slice(2, 4),
                promotion: u.length >= 5 ? u[4] : undefined,
              });
              if (!applied) break;
              const why = explainWhyMove({
                fenBefore,
                moveUci: u,
                pvSan: line.pvSan.slice(j, j + 4),
              });
              tailMoves.push({
                san: applied.san,
                uci: u,
                comment: why.reasons[0] ?? why.headline,
              });
            } catch {
              break;
            }
          }

          if (tailMoves.length < 2) continue;

          const fullMoves: OpeningMove[] = [...parent.moves.slice(0, branchPly), ...tailMoves];
          const detected = detectCatalogOpening(fullMoves.map((m) => m.uci));
          const moveTag = formatMoveLabel(branchPly, triggerSan);
          const triggerRationale = explainWhyMove({
            fenBefore: chess.fen(),
            moveUci: triggerUci,
            pvSan: line.pvSan.slice(0, 4),
          });

          const varName =
            detected && detected.id !== parent.id
              ? `${detected.variation} (${moveTag})`
              : `Sideline ${moveTag} — ${triggerRationale.headline}`;

          const existing = findExisting(varName, fullMoves);
          suggestions.push({
            parentOpeningId: parent.id,
            openingName: parent.name,
            variationName: varName,
            eco: detected?.eco ?? parent.eco,
            playerColor: params.playerColor,
            source: 'engine-sideline',
            catalogOpeningId: detected && detected.id !== parent.id ? detected.id : undefined,
            branchPly,
            triggerMoveSan: triggerSan,
            triggerMoveUci: triggerUci,
            whyOpponentPlaysIt: `If opponent deviates with ${moveTag}: ${
              triggerRationale.reasons[0] ?? triggerRationale.headline
            } Best reply: ${tailMoves[1]?.san ?? 'accurate development'}.`,
            evalLabel: formatScoreWhite(line.scoreCpWhite, line.mateWhite),
            moves: fullMoves,
            alreadyAdded: Boolean(existing),
            existingVariationId: existing?.id,
          });
        }
      } catch {
        // Non-fatal if engine analysis fails on a branch
      }
    }
  }

  return {
    mainLine,
    suggestions,
    existingVariations: existingForOpening,
  };
}
