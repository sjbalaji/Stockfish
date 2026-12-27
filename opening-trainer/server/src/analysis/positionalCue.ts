import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { MistakeCard, PositionalCue } from '../types.js';

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set([
  'c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6',
]);

function opposite(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

function getPieces(chess: Chess, color: Color): Array<{ square: Square; type: PieceSymbol }> {
  const out: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color) {
        out.push({ square: cell.square, type: cell.type });
      }
    }
  }
  return out;
}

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

function isAttacked(chess: Chess, sq: Square, byColor: Color): boolean {
  try {
    return chess.isAttacked(sq, byColor);
  } catch {
    return false;
  }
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

function getZoneLabel(sq: string): string {
  const file = sq[0];
  if (file === 'd' || file === 'e' || file === 'c') return 'the center';
  if (file === 'a' || file === 'b') return 'the queenside';
  return 'the kingside';
}

function hasUndevelopedMinors(chess: Chess, color: Color): number {
  const backRank = color === 'w' ? '1' : '8';
  return getPieces(chess, color).filter(
    (p) => (p.type === 'n' || p.type === 'b') && p.square[1] === backRank,
  ).length;
}

function isKingStillCentral(chess: Chess, color: Color): boolean {
  const king = getPieces(chess, color).find((p) => p.type === 'k');
  if (!king) return false;
  return king.square === (color === 'w' ? 'e1' : 'e8');
}

/**
 * Generates a strictly spoiler-free Positional Cue for a mistake position.
 * Never names the best move, played move, or destination square — instead points the student
 * toward the exact tactical/positional idea, board zone, and thinking checklist.
 */
export function buildPositionalCue(
  card: Pick<
    MistakeCard,
    'fen' | 'playerColor' | 'bestMoveUci' | 'bestMoveSan' | 'bestPvUci' | 'refutationPvUci' | 'playedMoveUci'
  >,
): PositionalCue {
  const before = new Chess(card.fen);
  const mover: Color = before.turn();
  const opp: Color = opposite(mover);
  const sideLabel = mover === 'w' ? 'White' : 'Black';

  const from = card.bestMoveUci.slice(0, 2) as Square;
  const to = card.bestMoveUci.slice(2, 4) as Square;
  const wasInCheck = before.inCheck();
  const wasFromAttacked = from.length === 2 ? isAttacked(before, from, opp) : false;
  const wasFromDefended = from.length === 2 ? isAttacked(before, from, mover) : false;

  const myPiecesBefore = getPieces(before, mover);
  const hangingBefore = myPiecesBefore.filter(
    (p) => p.type !== 'k' && isAttacked(before, p.square, opp) && !isAttacked(before, p.square, mover),
  );
  const oppAttackedBefore = new Set(
    getPieces(before, opp)
      .filter((p) => p.type !== 'k' && isAttacked(before, p.square, mover))
      .map((p) => p.square),
  );
  const startMat = materialFor(before, mover);

  const after = new Chess(card.fen);
  const best = applyUci(after, card.bestMoveUci);

  if (!best) {
    return {
      theme: 'Core Principles',
      clue: `Focus on ${sideLabel}'s fundamentals: check piece safety first, contest the center, and activate your least active piece.`,
      checklist: [
        'Are any of your pieces currently undefended or under attack?',
        'Which undeveloped or passive piece can join the fight immediately?',
      ],
      focusArea: 'Fundamentals',
    };
  }

  // Simulate best PV (up to 4 plies) to see if a concrete material gain follows
  const pvSim = new Chess(after.fen());
  const pvTail = (card.bestPvUci ?? []).slice(1, 5);
  for (const u of pvTail) {
    if (!applyUci(pvSim, u)) break;
  }
  const bestPvMatGain = materialFor(pvSim, mover) - startMat;

  // Check if opponent's refutation to the old mistake involved capturing/attacking/checking
  let refCreatesThreat = false;
  if (card.playedMoveUci && card.refutationPvUci && card.refutationPvUci.length > 0) {
    const refSim = new Chess(card.fen);
    if (applyUci(refSim, card.playedMoveUci)) {
      const refReply = applyUci(refSim, card.refutationPvUci[0]);
      if (refReply && (refReply.captured || refSim.inCheck())) {
        refCreatesThreat = true;
      }
    }
  }

  const newlyAttackedOpp = getPieces(after, opp).filter(
    (p) =>
      p.type !== 'k' &&
      !oppAttackedBefore.has(p.square) &&
      isAttacked(after, p.square, mover) &&
      (!isAttacked(after, p.square, opp) || PIECE_VALUE[p.type] > PIECE_VALUE[best.piece]),
  );

  const savedHangingOther = hangingBefore.some((p) => {
    if (p.square === from) return false;
    const stillThere = after.get(p.square);
    return (
      stillThere &&
      stillThere.color === mover &&
      (!isAttacked(after, p.square, opp) || isAttacked(after, p.square, mover))
    );
  });

  const savedAttackedMover =
    wasFromAttacked &&
    best.piece !== 'k' &&
    !best.captured &&
    (!isAttacked(after, to, opp) || (isAttacked(after, to, mover) && !wasFromDefended));

  const zone = getZoneLabel(to);
  const backRank = mover === 'w' ? '1' : '8';
  const isMinorDev = (best.piece === 'n' || best.piece === 'b') && from[1] === backRank && to[1] !== backRank;
  const undevelopedCount = hasUndevelopedMinors(before, mover);
  const centralKing = isKingStillCentral(before, mover);

  let theme = 'Active Piece Improvement';
  let clue = '';
  let focusArea = 'Positional Play';
  const checklist: string[] = [];

  // Priority 1: Checkmate or direct forcing check
  if (after.isCheckmate()) {
    theme = 'Forcing Checkmate';
    focusArea = 'King Attack';
    clue = `Stop looking for quiet moves—${sideLabel} has a direct checkmate available right now!`;
    checklist.push('Scan every legal check on the board immediately.');
    checklist.push('Look at how your pieces cut off the enemy king’s escape squares.');
  } else if (wasInCheck) {
    theme = 'Answering Check Cleanly';
    focusArea = 'King Safety';
    clue = `Your king is in check. Compare every legal reply and pick the one that keeps your pieces coordinated and avoids giving the opponent free tempo.`;
    checklist.push('Can you block or capture the checking piece instead of giving up castling rights?');
    checklist.push('After answering the check, are all your remaining pieces defended?');
  } else if (after.inCheck()) {
    theme = 'Forcing Check & Initiative';
    focusArea = 'Tactical Strike';
    clue = `Look for a forcing check that seizes the initiative and puts your opponent on the back foot.`;
    checklist.push('Scan all checks first—which one disrupts the opponent’s king or piece coordination?');
    checklist.push('Look 2 moves ahead: what follow-up threat opens up after the opponent responds?');
  }
  // Priority 2: Castling / King Safety
  else if (best.san === 'O-O' || best.san === 'O-O-O') {
    theme = 'King Safety First';
    focusArea = 'King Safety';
    clue = `Your king is still exposed in the center. Prioritize tucking your king behind pawn shelter and bringing a rook into the game before starting complications.`;
    checklist.push('Is your king safe enough to start an attack, or should you secure it first?');
    checklist.push('Which move both safeguards your king and connects/activates your rooks?');
  }
  // Priority 3: Saving a threatened piece or defending a hanging piece
  else if (savedAttackedMover || savedHangingOther) {
    theme = 'Piece Safety & Defense';
    focusArea = 'Defensive Precision';
    clue = savedAttackedMover
      ? `One of your pieces is under immediate pressure! Relocate it to a safe, active square before pursuing any other plan.`
      : `Check your loose pieces—one of your pieces is currently undefended. Protect it cleanly while keeping your position active.`;
    checklist.push('Scan every piece of yours that your opponent currently attacks.');
    checklist.push('Can you defend or rescue the threatened piece while still improving your coordination?');
  }
  // Priority 4: Winning capture / material tactic
  else if (best.captured && (!isAttacked(after, to, opp) || PIECE_VALUE[best.captured] > PIECE_VALUE[best.piece])) {
    theme = 'Tactical Capture';
    focusArea = 'Material Gain';
    clue = `Your opponent left a concrete target vulnerable in ${zone}. Look carefully at all captures—there is a way to win clean material right now.`;
    checklist.push('List every legal capture—is any opponent piece undefended or under-defended?');
    checklist.push('Check if capturing changes the material balance in your favor after any recapture.');
  }
  // Priority 5: Double attack or tempo attack on valuable/loose piece
  else if (newlyAttackedOpp.length >= 2) {
    theme = 'Double Attack / Fork';
    focusArea = 'Tactical Strike';
    clue = `Look for an active move in ${zone} that hits two opponent targets at once—your opponent won't be able to save both.`;
    checklist.push('Identify your opponent’s undefended or high-value pieces.');
    checklist.push('Which single move creates two simultaneous threats?');
  } else if (bestPvMatGain >= 2) {
    theme = 'Short Tactical Sequence';
    focusArea = 'Calculation';
    clue = `There is a concrete tactical opportunity in ${zone}. Calculate 2–3 moves ahead using forcing moves (checks, captures, and direct attacks) to come out ahead.`;
    checklist.push('Check every forcing move: captures, threats against high-value pieces, and pins.');
    checklist.push('What is your opponent’s best defensive reply, and how do you follow up?');
  } else if (newlyAttackedOpp.length === 1) {
    theme = 'Attack with Tempo';
    focusArea = 'Initiative';
    clue = `Look for a proactive move in ${zone} that directly threatens an opponent piece, forcing them to spend a move defending while you improve your position.`;
    checklist.push('Which opponent piece is loose or can be chased away with tempo?');
    checklist.push('Can you combine developing or centralizing with an immediate threat?');
  }
  // Priority 6: Capturing to resolve central tension / trade smartly
  else if (best.captured) {
    theme = 'Resolving Tension';
    focusArea = 'Central Control';
    clue = `Look closely at the tension in ${zone}. A timely exchange right now clarifies the structure and keeps your pieces more active than your opponent's.`;
    checklist.push('Compare keeping tension vs. capturing in the center—what lines open up for your pieces?');
    checklist.push('Make sure your recapture/exchange doesn’t leave an undefended piece behind.');
  }
  // Priority 7: Minor piece development
  else if (isMinorDev) {
    theme = 'Rapid Piece Development';
    focusArea = 'Development';
    clue = `Focus on activating your army—bring an undeveloped minor piece off the back rank toward ${zone} so your pieces work together${
      centralKing ? ' and clear the way to castle.' : '.'
    }`;
    checklist.push(`You still have ${undevelopedCount} minor piece${undevelopedCount === 1 ? '' : 's'} on the back rank—which one enters the game most actively?`);
    checklist.push('Look for a developing square that contests the center without walking into a pawn fork or trap.');
  }
  // Priority 8: Central pawn break / space / fianchetto / prophylaxis
  else if (best.piece === 'p') {
    if (CENTER_SQUARES.has(to)) {
      theme = 'Central Pawn Strike';
      focusArea = 'Central Control';
      clue = `Fight directly for the center! A well-timed central pawn advance stakes out space and opens diagonals for your bishops and queen.`;
      checklist.push('Can you challenge your opponent’s center with a pawn advance right now?');
      checklist.push('Check that advancing the pawn doesn’t weaken a critical square around your king.');
    } else if (EXTENDED_CENTER.has(to)) {
      theme = 'Center Support & Structure';
      focusArea = 'Pawn Structure';
      clue = `Reinforce your control over ${zone} with a purposeful pawn move—either bolstering your pawn chain, preparing a central break, or freeing your pieces.`;
      checklist.push('Which pawn move strengthens your central structure or opens a diagonal for a trapped bishop?');
      checklist.push('Watch for opponent piece jumps into your camp—can a pawn move take away their best square?');
    } else {
      theme = 'Prophylaxis & Wing Space';
      focusArea = 'Pawn Structure';
      clue = `Look at ${zone}: a quiet, prophylactic pawn move improves your structure, creates breathing room, or stops your opponent's most annoying pin or outpost.`;
      checklist.push('What is your opponent threatening to play next (like a pin, jump, or wing attack)?');
      checklist.push('Which modest pawn move prevents their idea while keeping your position solid?');
    }
  }
  // Priority 9: Rook activation / Queen centralization / Piece repositioning
  else if (best.piece === 'r') {
    theme = 'Rook Activation';
    focusArea = 'Piece Activity';
    clue = `Improve your heavy pieces—slide a rook toward an open or central file in ${zone} where it supports your pawns and pressures the opponent.`;
    checklist.push('Which file is open or about to open in the center?');
    checklist.push('Are your rooks connected and actively placed?');
  } else if (best.piece === 'q') {
    theme = 'Queen Coordination';
    focusArea = 'Piece Coordination';
    clue = `Look for a safe, active square for your queen in ${zone} where she connects your rooks, defends key pawns, and eyes weak squares—without getting chased.`;
    checklist.push('Can your queen coordinate with your minor pieces while staying safe from enemy tempos?');
    checklist.push('Does moving your queen connect your rooks or defend a sensitive square?');
  } else {
    theme = 'Piece Repositioning';
    focusArea = 'Piece Activity';
    clue = `Improve the placement of an already-developed piece toward ${zone} where it controls more key squares and supports your long-term plan.`;
    checklist.push('Which of your pieces is currently passive, cramped, or poorly placed?');
    checklist.push('Find a more active square that stays completely safe from tactical counters.');
  }

  // Add subtle threat-awareness checklist item when the opponent had a sharp refutation
  if (refCreatesThreat && checklist.length < 3) {
    checklist.push('Before moving, double-check what your opponent’s immediate tactical reply would be.');
  } else if (centralKing && best.san !== 'O-O' && best.san !== 'O-O-O' && checklist.length < 3) {
    checklist.push('Keep king safety in mind—avoid opening lines while your king is still in the center.');
  }

  return {
    theme,
    clue,
    checklist: checklist.slice(0, 3),
    focusArea,
  };
}
