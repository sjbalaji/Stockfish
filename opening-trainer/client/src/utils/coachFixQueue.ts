import type {
  CoachResponse,
  OpeningWithStats,
  PlayerColor,
  RepertoireVariation,
} from '../types';

export type CoachFixKind = 'opening_leak' | 'mistake_fix' | 'variation_retest';

export interface CoachFixQueueItem {
  id: string;
  kind: CoachFixKind;
  color: PlayerColor;
  title: string;
  subtitle: string;
  priority: 'high' | 'medium';
  catalogId?: string;
  mistakeId?: string;
  variation?: RepertoireVariation;
}

/**
 * Stitches together a single actionable Drill Fix Queue from the Coach's
 * White & Black diagnostics (opening leaks + real mistakes) and due variations.
 */
export function buildCoachFixQueue(params: {
  coach: CoachResponse | null;
  openings: OpeningWithStats[];
  dueVariations: RepertoireVariation[];
  colorFilter?: 'all' | PlayerColor;
}): CoachFixQueueItem[] {
  const { coach, openings, dueVariations, colorFilter = 'all' } = params;
  const catalogById = new Map(openings.map((o) => [o.id, o]));
  const items: CoachFixQueueItem[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (item: CoachFixQueueItem) => {
    if (colorFilter !== 'all' && item.color !== colorFilter) return;
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    items.push(item);
  };

  if (coach) {
    // 1. Interleave White & Black Opening Leaks (matched to curated catalog lines)
    const wLeaks = coach.whiteBreakdown.openingsToFix.filter(
      (o) => o.matchedCatalogId && catalogById.has(o.matchedCatalogId),
    );
    const bLeaks = coach.blackBreakdown.openingsToFix.filter(
      (o) => o.matchedCatalogId && catalogById.has(o.matchedCatalogId),
    );

    const maxLeaks = Math.min(3, Math.max(wLeaks.length, bLeaks.length));
    for (let i = 0; i < maxLeaks; i++) {
      const wl = wLeaks[i];
      if (wl && wl.matchedCatalogId) {
        const cat = catalogById.get(wl.matchedCatalogId)!;
        pushUnique({
          id: `opening:w:${cat.id}`,
          kind: 'opening_leak',
          color: 'w',
          title: `${cat.name} — ${cat.variation}`,
          subtitle: `White leak • ${wl.winRate}% score (${wl.games}g)${
            wl.avgOpeningAccuracy !== undefined ? ` • ${wl.avgOpeningAccuracy}% acc` : ''
          }`,
          priority: wl.winRate < 45 ? 'high' : 'medium',
          catalogId: cat.id,
        });
      }
      const bl = bLeaks[i];
      if (bl && bl.matchedCatalogId) {
        const cat = catalogById.get(bl.matchedCatalogId)!;
        pushUnique({
          id: `opening:b:${cat.id}`,
          kind: 'opening_leak',
          color: 'b',
          title: `${cat.name} — ${cat.variation}`,
          subtitle: `Black leak • ${bl.winRate}% score (${bl.games}g)${
            bl.avgOpeningAccuracy !== undefined ? ` • ${bl.avgOpeningAccuracy}% acc` : ''
          }`,
          priority: bl.winRate < 45 ? 'high' : 'medium',
          catalogId: cat.id,
        });
      }
    }

    // 2. Interleave Top Real Mistakes to Fix (Chess.com + Local)
    const wMistakes = coach.whiteBreakdown.topMistakes.slice(0, 4);
    const bMistakes = coach.blackBreakdown.topMistakes.slice(0, 4);
    const maxMistakes = Math.max(wMistakes.length, bMistakes.length);
    for (let i = 0; i < maxMistakes; i++) {
      const wm = wMistakes[i];
      if (wm) {
        pushUnique({
          id: `mistake:${wm.id}`,
          kind: 'mistake_fix',
          color: 'w',
          title: `Fix Mistake: ${wm.openingName}`,
          subtitle: `White ${wm.classification} (-${(wm.evalDropCp / 100).toFixed(1)} swing)${
            wm.sourceOpponent ? ` vs ${wm.sourceOpponent}` : ''
          }`,
          priority: wm.classification === 'blunder' ? 'high' : 'medium',
          mistakeId: wm.id,
        });
      }
      const bm = bMistakes[i];
      if (bm) {
        pushUnique({
          id: `mistake:${bm.id}`,
          kind: 'mistake_fix',
          color: 'b',
          title: `Fix Mistake: ${bm.openingName}`,
          subtitle: `Black ${bm.classification} (-${(bm.evalDropCp / 100).toFixed(1)} swing)${
            bm.sourceOpponent ? ` vs ${bm.sourceOpponent}` : ''
          }`,
          priority: bm.classification === 'blunder' ? 'high' : 'medium',
          mistakeId: bm.id,
        });
      }
    }
  }

  // 3. Stitch in Scheduled Opening Variations Due for Retest
  for (const v of dueVariations.slice(0, 4)) {
    pushUnique({
      id: `variation:${v.id}`,
      kind: 'variation_retest',
      color: v.playerColor,
      title: `Retest: ${v.variationName}`,
      subtitle: `${v.openingName} • Scheduled variation retest (Streak ${v.repetitions})`,
      priority: 'medium',
      variation: v,
    });
  }

  return items;
}
