import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type {
  EngineAnalysis,
  HintAlternative,
  HintComparison,
  MoveRationale,
  PlayerColor,
  PvLine,
} from '../types.js';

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

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

function opposite(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

function getAllOccupiedSquares(chess: Chess, color: Color): Array<{ square: Square; type: PieceSymbol }> {
  const list: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color) {
        list.push({ square: cell.square, type: cell.type });
      }
    }
  }
  return list;
}

function isSquareAttacked(chess: Chess, square: Square, byColor: Color): boolean {
  try {
    return chess.isAttacked(square, byColor);
  } catch {
    return false;
  }
}

function findAttackedPieces(chess: Chess, victimColor: Color): Array<{ square: Square; type: PieceSymbol; defended: boolean }> {
  const attackerColor = opposite(victimColor);
  const res: Array<{ square: Square; type: PieceSymbol; defended: boolean }> = [];
  for (const p of getAllOccupiedSquares(chess, victimColor)) {
    if (p.type === 'k') continue;
    if (isSquareAttacked(chess, p.square, attackerColor)) {
      const defended = isSquareAttacked(chess, p.square, victimColor);
      res.push({ ...p, defended });
    }
  }
  return res;
}

export function explainWhyMove(params: {
  fenBefore: string;
  moveUci: string;
  pvSan?: string[];
  bookComment?: string;
}): MoveRationale {
  const { fenBefore, moveUci, pvSan = [], bookComment } = params;

  const before = new Chess(fenBefore);
  const mover: Color = before.turn();
  const opp: Color = opposite(mover);

  const from = moveUci.slice(0, 2) as Square;
  const to = moveUci.slice(2, 4) as Square;
  const promotion = moveUci.length >= 5 ? (moveUci[4] as PieceSymbol) : undefined;

  const wasInCheck = before.inCheck();
  const moverPieceBefore = before.get(from);
  const wasFromAttacked = isSquareAttacked(before, from, opp);
  const wasFromDefended = isSquareAttacked(before, from, mover);
  const hangingBefore = findAttackedPieces(before, mover).filter((p) => !p.defended && p.square !== from);
  const oppAttackedBefore = new Set(findAttackedPieces(before, opp).map((p) => p.square));

  const after = new Chess(fenBefore);
  const applied = after.move({ from, to, promotion });
  if (!applied) {
    return {
      headline: 'Move explanation unavailable',
      reasons: ['Could not parse this move in the current position.'],
    };
  }

  const reasons: string[] = [];
  const headlineParts: string[] = [];
  const pieceLabel = PIECE_NAME[applied.piece];

  // 1. Curated opening book reason first (richest human context!)
  if (bookComment) {
    reasons.push(`Opening theory: ${bookComment}`);
  }

  // 2. Checkmate / Check
  if (after.isCheckmate()) {
    headlineParts.push('Delivers checkmate');
    reasons.push(`${applied.san} delivers immediate checkmate and wins the game.`);
  } else if (after.inCheck()) {
    headlineParts.push('Gives check');
    reasons.push(`Puts the opponent's king in check, forcing an immediate defensive reply and keeping the initiative.`);
  }

  // 3. Escaping or blocking check
  if (wasInCheck && !after.isCheckmate()) {
    headlineParts.push('Answers check');
    reasons.push(
      applied.piece === 'k'
        ? `Moves your king out of check to a safer square (${to}).`
        : `Blocks or eliminates the check cleanly while keeping your pieces active.`,
    );
  }

  // 4. Castling & King Safety
  if (applied.san === 'O-O' || applied.san === 'O-O-O') {
    const side = applied.san === 'O-O' ? 'kingside' : 'queenside';
    headlineParts.push(`Castles ${side}`);
    reasons.push(
      `Castles ${side} to tuck your king behind pawn shelter and bring your rook into the center.`,
    );
  }

  // 5. Capture analysis
  if (applied.captured) {
    const capName = PIECE_NAME[applied.captured];
    const capVal = PIECE_VALUE[applied.captured];
    const myVal = PIECE_VALUE[applied.piece];
    const targetDefendedAfter = isSquareAttacked(after, to, opp);

    if (!targetDefendedAfter) {
      headlineParts.push(`Wins free ${capName}`);
      reasons.push(`Captures an undefended ${capName} on ${to}, gaining clean material.`);
    } else if (capVal > myVal) {
      headlineParts.push(`Wins material (${capName} for ${pieceLabel})`);
      reasons.push(`Trades your ${pieceLabel} for the opponent's more valuable ${capName} on ${to}.`);
    } else {
      headlineParts.push(`Captures on ${to}`);
      reasons.push(
        `Captures the opponent's ${capName} on ${to}, simplifying tension and contesting key squares.`,
      );
    }
  }

  // 6. Promotion
  if (applied.promotion) {
    headlineParts.push(`Promotes to ${PIECE_NAME[applied.promotion]}`);
    reasons.push(`Promotes the pawn on ${to} into a powerful ${PIECE_NAME[applied.promotion]}!`);
  }

  // 7. Saving an attacked piece
  if (wasFromAttacked && moverPieceBefore && moverPieceBefore.type !== 'k' && !applied.captured) {
    const stillAttacked = isSquareAttacked(after, to, opp);
    const nowDefended = isSquareAttacked(after, to, mover);
    if (!stillAttacked || (nowDefended && !wasFromDefended)) {
      headlineParts.push(`Saves attacked ${pieceLabel}`);
      reasons.push(`Moves your threatened ${pieceLabel} away from ${from} to safety on ${to}.`);
    }
  }

  // 8. Defending a previously hanging friendly piece
  if (hangingBefore.length > 0) {
    const nowDefended = hangingBefore.filter((p) => {
      const pieceStillThere = after.get(p.square);
      return (
        pieceStillThere &&
        pieceStillThere.color === mover &&
        (!isSquareAttacked(after, p.square, opp) || isSquareAttacked(after, p.square, mover))
      );
    });
    if (nowDefended.length > 0) {
      const target = nowDefended[0];
      headlineParts.push(`Defends ${PIECE_NAME[target.type]} on ${target.square}`);
      reasons.push(
        `Protects your previously undefended ${PIECE_NAME[target.type]} on ${target.square} so it can't be captured for free.`,
      );
    }
  }

  // 9. Newly attacking opponent pieces (tempo / threats!)
  const newlyAttackedOpp = findAttackedPieces(after, opp).filter(
    (p) => !oppAttackedBefore.has(p.square) && (PIECE_VALUE[p.type] > PIECE_VALUE[applied.piece] || !p.defended),
  );
  if (newlyAttackedOpp.length > 0 && !after.isCheckmate()) {
    newlyAttackedOpp.sort((a, b) => PIECE_VALUE[b.type] - PIECE_VALUE[a.type]);
    const topTarget = newlyAttackedOpp[0];
    if (newlyAttackedOpp.length >= 2) {
      headlineParts.push('Creates a double attack');
      reasons.push(
        `Creates a double attack targeting the opponent's ${PIECE_NAME[newlyAttackedOpp[0].type]} on ${newlyAttackedOpp[0].square} and ${PIECE_NAME[newlyAttackedOpp[1].type]} on ${newlyAttackedOpp[1].square}.`,
      );
    } else if (!topTarget.defended) {
      headlineParts.push(`Attacks undefended ${PIECE_NAME[topTarget.type]}`);
      reasons.push(
        `Immediately threatens the undefended ${PIECE_NAME[topTarget.type]} on ${topTarget.square}, forcing the opponent to react.`,
      );
    } else {
      headlineParts.push(`Attacks ${PIECE_NAME[topTarget.type]} with tempo`);
      reasons.push(
        `Attacks the opponent's more valuable ${PIECE_NAME[topTarget.type]} on ${topTarget.square}, gaining time to improve your position.`,
      );
    }
  }

  // 10. Piece Development off the back rank
  const backRank = mover === 'w' ? '1' : '8';
  if ((applied.piece === 'n' || applied.piece === 'b') && from[1] === backRank && to[1] !== backRank) {
    if (headlineParts.length === 0) headlineParts.push(`Develops ${pieceLabel} to ${to}`);
    reasons.push(
      `Develops your ${pieceLabel} off the back rank onto an active square (${to}), preparing to castle and control the center.`,
    );
  }

  // 11. Central space & pawn breaks / fianchetto
  if (applied.piece === 'p') {
    if (CENTER_SQUARES.has(to)) {
      if (headlineParts.length === 0) headlineParts.push(`Controls the center (${to})`);
      reasons.push(
        `Claims central space on ${to} and opens lines for your bishops and queen.`,
      );
    } else if (
      (mover === 'w' && (to === 'g3' || to === 'b3')) ||
      (mover === 'b' && (to === 'g6' || to === 'b6'))
    ) {
      if (headlineParts.length === 0) headlineParts.push('Prepares fianchetto');
      reasons.push(`Creates a home on ${to[0]}${mover === 'w' ? '2' : '7'} to fianchetto your bishop down the long diagonal.`);
    } else if (EXTENDED_CENTER.has(to) && reasons.length < 2) {
      reasons.push(`Supports central control and strengthens your pawn structure around ${to}.`);
    }
  }

  // 12. Rook activation to central/open files
  if (applied.piece === 'r' && ['c', 'd', 'e', 'f'].includes(to[0]) && !applied.captured) {
    if (headlineParts.length === 0) headlineParts.push(`Activates rook on ${to[0]}-file`);
    reasons.push(`Centralizes your rook onto the ${to[0]}-file to support central breaks and contest open lines.`);
  }

  // 13. General positional fallback if none of the tactical/development hooks fired
  if (reasons.length === 0) {
    reasons.push(
      `Improves piece coordination by relocating the ${pieceLabel} from ${from} to ${to}, keeping your position solid and flexible.`,
    );
  }

  const headline =
    headlineParts.length > 0
      ? headlineParts.slice(0, 2).join(' & ')
      : bookComment
        ? `Main-line ${pieceLabel} move (${applied.san})`
        : `Improves ${pieceLabel} placement (${applied.san})`;

  const followUpMoves = pvSan.length > 1 ? pvSan.slice(1, 5) : [];
  const whatItSetsUp =
    followUpMoves.length > 0
      ? `Expected follow-up: ${applied.san} → ${followUpMoves.join(' ')}`
      : undefined;

  return {
    headline,
    reasons: reasons.slice(0, 4),
    whatItSetsUp,
  };
}

function expectedScoreFromWdl(wdlWhite: { win: number; draw: number; loss: number }, color: PlayerColor): number {
  const total = wdlWhite.win + wdlWhite.draw + wdlWhite.loss;
  if (total <= 0) return 0.5;
  const whiteExp = (wdlWhite.win + 0.5 * wdlWhite.draw) / total;
  return color === 'w' ? whiteExp : 1 - whiteExp;
}

export function buildHintComparison(params: {
  analysis: EngineAnalysis;
  bookMove?: { uci: string; san: string; comment: string } | null;
}): HintComparison {
  const { analysis, bookMove } = params;
  const chess = new Chess(analysis.fen);
  const playerColor: PlayerColor = chess.turn();
  const sign = playerColor === 'w' ? 1 : -1;

  // Prefer book move as #1 if in a Guided Drill and book move is among valid lines or sound
  let orderedLines: PvLine[] = [...analysis.lines];
  let isBookMove = false;
  let bookComment: string | undefined;

  if (bookMove) {
    const bookIdx = orderedLines.findIndex((l) => l.pvUci[0] === bookMove.uci);
    if (bookIdx >= 0) {
      const [found] = orderedLines.splice(bookIdx, 1);
      orderedLines.unshift(found);
      isBookMove = true;
      bookComment = bookMove.comment;
    } else if (orderedLines[0]?.pvUci[0] === bookMove.uci) {
      isBookMove = true;
      bookComment = bookMove.comment;
    }
  }

  const bestLine = orderedLines[0];
  const bestMoveUci = bestLine?.pvUci[0] ?? analysis.bestMoveUci;
  const bestMoveSan = bestLine?.pvSan[0] ?? analysis.bestMoveSan;
  const bestCpPlayer = (bestLine?.scoreCpWhite ?? analysis.scoreCpWhite) * sign;
  const bestExp = bestLine
    ? expectedScoreFromWdl(bestLine.wdlWhite, playerColor)
    : expectedScoreFromWdl(analysis.wdlWhite, playerColor);

  const bestRationale = explainWhyMove({
    fenBefore: analysis.fen,
    moveUci: bestMoveUci,
    pvSan: bestLine?.pvSan ?? [bestMoveSan],
    bookComment,
  });

  const alternatives: HintAlternative[] = orderedLines.slice(1, 4).map((line, idx) => {
    const altUci = line.pvUci[0] ?? '';
    const altSan = line.pvSan[0] ?? altUci;
    const altCpPlayer = line.scoreCpWhite * sign;
    const evalGapCp = Math.max(0, Math.round(bestCpPlayer - altCpPlayer));
    const altExp = expectedScoreFromWdl(line.wdlWhite, playerColor);
    const winProbGap = Math.max(0, Math.round((bestExp - altExp) * 1000) / 1000);

    const altMateMine = line.mateWhite !== null ? line.mateWhite * sign : null;
    const bestMateMine = (bestLine?.mateWhite ?? analysis.mateWhite) !== null
      ? (bestLine?.mateWhite ?? analysis.mateWhite)! * sign
      : null;

    let verdict: HintAlternative['verdict'] = 'close';
    if ((altMateMine !== null && altMateMine < 0) || evalGapCp >= 180 || winProbGap >= 0.14) {
      verdict = 'bad';
    } else if (evalGapCp >= 70 || winProbGap >= 0.06) {
      verdict = 'inaccurate';
    } else if (evalGapCp >= 25 || winProbGap >= 0.025) {
      verdict = 'slightly_worse';
    }

    const oppReply = line.pvSan[1];
    const oppFollowUp = line.pvSan.slice(1, 4).join(' ');
    const altWhy = explainWhyMove({
      fenBefore: analysis.fen,
      moveUci: altUci,
      pvSan: line.pvSan,
    });

    const gapPawns = (evalGapCp / 100).toFixed(1);
    let whyWorseThanBest = '';

    if (altMateMine !== null && altMateMine < 0) {
      whyWorseThanBest = `Dangerous — allows a forced mate in ${Math.abs(altMateMine)}${
        oppReply ? ` starting with ${oppReply}` : ''
      }. ${bestMoveSan} avoids this completely.`;
    } else if (bestMateMine !== null && bestMateMine > 0 && (altMateMine === null || altMateMine <= 0)) {
      whyWorseThanBest = `Misses the forced checkmate in ${bestMateMine} that ${bestMoveSan} initiates.`;
    } else if (verdict === 'bad') {
      whyWorseThanBest = `Drops -${gapPawns} pawns compared to ${bestMoveSan}${
        oppFollowUp ? ` — lets opponent punish with ${oppFollowUp}` : ''
      }.`;
    } else if (verdict === 'inaccurate') {
      whyWorseThanBest = `Noticeably weaker (-${gapPawns} vs ${bestMoveSan})${
        oppReply ? ` — allows opponent comfortable counterplay with ${oppReply}` : ''
      }, whereas ${bestMoveSan} ${bestRationale.headline.toLowerCase()}.`;
    } else if (verdict === 'slightly_worse') {
      whyWorseThanBest = `Playable (${altWhy.headline.toLowerCase()}), but -${gapPawns} less accurate than ${bestMoveSan}${
        oppReply ? ` after opponent replies ${oppReply}` : ''
      }.`;
    } else {
      whyWorseThanBest = `Very close alternative (${evalGapCp === 0 ? 'equal eval' : `-${gapPawns}`}, ${altWhy.headline.toLowerCase()}), though ${bestMoveSan} gives slightly cleaner initiative.`;
    }

    return {
      rank: idx + 2,
      moveUci: altUci,
      moveSan: altSan,
      scoreCpWhite: line.scoreCpWhite,
      mateWhite: line.mateWhite,
      evalGapCp,
      winProbGap,
      verdict,
      whyWorseThanBest,
      pvUci: line.pvUci.slice(0, 6),
      pvSan: line.pvSan.slice(0, 6),
    };
  });

  // Build concise top-level comparative summary
  const altNames = alternatives.map((a) => a.moveSan);
  const secondGap = alternatives[0]?.evalGapCp ?? 0;
  let whyBestSummary = '';

  if (alternatives.length === 0) {
    whyBestSummary = `${bestMoveSan} is the only strong legal option here — ${bestRationale.headline.toLowerCase()}.`;
  } else if (secondGap >= 70) {
    whyBestSummary = `${bestMoveSan} stands clearly above ${altNames.join(', ')} (+${(secondGap / 100).toFixed(1)} ahead of #2 ${altNames[0]}). It ${bestRationale.headline.toLowerCase()}, while the other moves concede significant advantage or counterplay.`;
  } else if (secondGap >= 25) {
    whyBestSummary = `${bestMoveSan} is the cleanest choice ahead of ${altNames.join(', ')}: it ${bestRationale.headline.toLowerCase()} and keeps a +${(secondGap / 100).toFixed(1)} edge over ${altNames[0]}.`;
  } else {
    whyBestSummary = `${bestMoveSan} edges out ${altNames.join(', ')} as Stockfish's #1 choice (${bestRationale.headline.toLowerCase()}). ${altNames[0]} is a close backup, but ${bestMoveSan} keeps slightly better coordination.`;
  }

  return {
    fen: analysis.fen,
    playerColor,
    bestMoveUci,
    bestMoveSan,
    scoreCpWhite: bestLine?.scoreCpWhite ?? analysis.scoreCpWhite,
    mateWhite: bestLine?.mateWhite ?? analysis.mateWhite,
    bestPvUci: (bestLine?.pvUci ?? [bestMoveUci]).slice(0, 6),
    bestPvSan: (bestLine?.pvSan ?? [bestMoveSan]).slice(0, 6),
    bestRationale,
    whyBestSummary,
    alternatives,
    isBookMove,
    bookComment,
  };
}
