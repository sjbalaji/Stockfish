import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { MistakeCard } from '../types';

const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

function materialFor(chess: Chess, color: Color): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const v = PIECE_VALUE[cell.type] ?? 0;
      score += cell.color === color ? v : -v;
    }
  }
  return score;
}

function applyUci(chess: Chess, uci: string) {
  if (!uci || uci.length < 4) return null;
  try {
    return chess.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined,
    });
  } catch {
    return null;
  }
}

function stripAnswerSpoiler(explanation: string, bestMoveSan: string): string {
  if (!explanation) return '';
  let text = explanation;
  // Remove trailing "Better was X." / "Play X instead." / "Prefer X."
  text = text.replace(/\s*(Better was|Play|Prefer)\s+[^.]+(\.|!)?$/i, '').trim();
  if (bestMoveSan) {
    const escaped = bestMoveSan.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`\\b${escaped}\\b`, 'g'), 'a stronger move');
  }
  return text;
}

export interface WhyBadTextHint {
  headline: string;
  reasons: string[];
  nudge: string;
}

/**
 * Inspects the mistake FEN, played bad move, and Stockfish refutation PV to explain
 * in plain chess English WHY the played move is bad — without spoiling the answer move.
 */
export function buildWhyBadTextHint(card: MistakeCard): WhyBadTextHint {
  const reasons: string[] = [];
  const mover: Color = card.playerColor;
  const opp: Color = mover === 'w' ? 'b' : 'w';

  const before = new Chess(card.fen);
  const startMat = materialFor(before, mover);

  const afterPlayed = new Chess(card.fen);
  const played = applyUci(afterPlayed, card.playedMoveUci);

  const refChess = new Chess(afterPlayed.fen());
  const firstRef = card.refutationPvUci[0] ? applyUci(refChess, card.refutationPvUci[0]) : null;

  let headline = `${card.playedMoveSan} gives up a large advantage (-${(card.evalDropCp / 100).toFixed(1)} swing)`;
  let nudge = `Look for a move that improves piece safety and stops your opponent's immediate threat.`;

  if (played && firstRef) {
    const movedPieceName = PIECE_NAME[played.piece];

    // 1. Check if the played move moved onto a square where it gets captured immediately
    if (firstRef.captured && firstRef.to === played.to) {
      headline = `${card.playedMoveSan} puts your ${movedPieceName} into immediate danger on ${played.to}`;
      reasons.push(
        `Moving your ${movedPieceName} to ${played.to} lets the opponent capture it right away with ${firstRef.san}.`,
      );
      nudge = `Keep your ${movedPieceName} safe—choose a protected square or address the position with another piece.`;
    } else if (firstRef.captured) {
      // Check if moving the piece stopped defending the captured square!
      const wasDefendedBefore = before.isAttacked(firstRef.to as Square, mover);
      const defendedAfterPlayed = afterPlayed.isAttacked(firstRef.to as Square, mover);
      const capName = PIECE_NAME[firstRef.captured];

      if (wasDefendedBefore && !defendedAfterPlayed) {
        headline = `${card.playedMoveSan} stops defending your ${capName} on ${firstRef.to}`;
        reasons.push(
          `Moving your ${movedPieceName} away from ${played.from} leaves your ${capName} on ${firstRef.to} undefended, allowing ${firstRef.san}.`,
        );
        nudge = `Keep ${firstRef.to} defended (or remove the attacker) instead of abandoning it with ${card.playedMoveSan}.`;
      } else {
        headline = `${card.playedMoveSan} allows opponent to capture your ${capName} on ${firstRef.to}`;
        reasons.push(
          `Your opponent immediately wins your ${capName} on ${firstRef.to} with ${firstRef.san}.`,
        );
        nudge = `Look for a move that defends or saves your ${capName} on ${firstRef.to} before attacking elsewhere.`;
      }
    }

    // 2. Check if opponent's reply gives checkmate or check
    if (refChess.isCheckmate()) {
      headline = `${card.playedMoveSan} allows immediate checkmate (${firstRef.san})!`;
      reasons.push(`Opponent checkmates your king on the very next move with ${firstRef.san}.`);
      nudge = `Defend your king immediately—stop the ${firstRef.to} mating square.`;
    } else if (refChess.inCheck()) {
      reasons.push(
        `Opponent seizes the initiative with a forcing check (${firstRef.san}), putting your king under pressure.`,
      );
      if (reasons.length === 1) {
        headline = `${card.playedMoveSan} exposes your king to ${firstRef.san}`;
        nudge = `Shore up your king safety first so your opponent doesn't get a forcing check.`;
      }
    }

    // 3. Check what high-value friendly pieces opponent's first reply now attacks!
    const newlyThreatened: Array<{ type: PieceSymbol; sq: Square }> = [];
    for (const row of refChess.board()) {
      for (const cell of row) {
        if (!cell || cell.color !== mover || cell.type === 'k' || cell.type === 'p') continue;
        if (
          refChess.isAttacked(cell.square, opp) &&
          (!refChess.isAttacked(cell.square, mover) || PIECE_VALUE[cell.type] > PIECE_VALUE[firstRef.piece])
        ) {
          newlyThreatened.push({ type: cell.type, sq: cell.square });
        }
      }
    }
    if (newlyThreatened.length >= 2) {
      reasons.push(
        `After ${firstRef.san}, opponent attacks multiple pieces at once (${newlyThreatened
          .slice(0, 2)
          .map((t) => `${PIECE_NAME[t.type]} on ${t.sq}`)
          .join(' and ')}).`,
      );
    } else if (newlyThreatened.length === 1 && !refChess.isCheckmate()) {
      const t = newlyThreatened[0];
      reasons.push(
        `After ${firstRef.san}, opponent also threatens your ${PIECE_NAME[t.type]} on ${t.sq}.`,
      );
    }

    // 4. Simulate rest of refutation line for net material loss
    for (const uci of card.refutationPvUci.slice(1, 5)) {
      if (!applyUci(refChess, uci)) break;
    }
    const endMat = materialFor(refChess, mover);
    const matLost = startMat - endMat;
    if (matLost >= 2) {
      reasons.push(
        `In the best punishment line (${card.refutationPvSan.slice(0, 4).join(' ')}), you end up losing ~${matLost} points of material.`,
      );
    }
  }

  // 5. Fallback / supplement from cleaned explanation without spoiling bestMoveSan
  if (reasons.length === 0) {
    const clean = stripAnswerSpoiler(card.explanation, card.bestMoveSan);
    if (clean) reasons.push(clean);
    if (card.refutationPvSan.length > 0) {
      reasons.push(
        `Opponent takes over the position starting with ${card.refutationPvSan.slice(0, 3).join(' ')}.`,
      );
    }
  }

  // 6. Add a gentle non-spoiler hint about what *type* of move works best (without naming the move!)
  const bestCheck = new Chess(card.fen);
  const bestApplied = applyUci(bestCheck, card.bestMoveUci);
  if (bestApplied) {
    if (bestApplied.san === 'O-O' || bestApplied.san === 'O-O-O') {
      nudge = `Hint: Prioritize king safety — consider castling!`;
    } else if (bestApplied.captured) {
      nudge = `Hint: Look for a strong capture with one of your pieces instead of ${card.playedMoveSan}.`;
    } else if (bestCheck.inCheck()) {
      nudge = `Hint: You have a strong forcing check available!`;
    } else {
      const pName = PIECE_NAME[bestApplied.piece];
      nudge = `Hint: Look for a better move with your ${pName} (from ${bestApplied.from}) that keeps your position solid.`;
    }
  }

  return {
    headline,
    reasons: reasons.slice(0, 4),
    nudge,
  };
}
