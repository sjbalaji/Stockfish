import type { MistakeCard } from '../types.js';

export function normalizeFenForDedup(fen: string): string {
  // Keep board placement, active color, castling rights, and en passant square
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

export function isCardDue(card: MistakeCard, now: Date = new Date()): boolean {
  return new Date(card.nextReviewAt).getTime() <= now.getTime();
}

/**
 * Standard SM-2 spaced repetition algorithm.
 * quality: 0-2 = fail (reset repetitions), 3 = pass with hint, 4 = pass, 5 = clean fast pass
 */
export function scheduleSm2(
  card: MistakeCard,
  passed: boolean,
  usedHint = false,
  now: Date = new Date(),
): MistakeCard {
  const quality = !passed ? 1 : usedHint ? 3 : 5;
  let { repetitions, intervalDays, easeFactor } = card;

  if (quality < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 3;
    } else {
      intervalDays = Math.round(intervalDays * easeFactor);
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  easeFactor = Math.round(Math.max(1.3, easeFactor) * 100) / 100;

  const nextDate = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000);

  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    nextReviewAt: nextDate.toISOString(),
    lastReviewedAt: now.toISOString(),
    timesSeen: card.timesSeen + 1,
    timesSolved: passed ? card.timesSolved + 1 : card.timesSolved,
  };
}
