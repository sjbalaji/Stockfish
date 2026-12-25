import { Chess } from 'chess.js';
import type { MoveClassification, PlayerColor } from '../types.js';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

function materialFor(chess: Chess, color: PlayerColor): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] ?? 0;
      total += sq.color === color ? val : -val;
    }
  }
  return total;
}

function applyUciMove(chess: Chess, uci: string) {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  try {
    return chess.move({ from, to, promotion });
  } catch {
    return null;
  }
}

export interface ExplainInput {
  fenBefore: string;
  fenAfter: string;
  playerColor: PlayerColor;
  playedMoveUci: string;
  playedMoveSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  classification: MoveClassification;
  mateBeforeWhite: number | null;
  mateAfterWhite: number | null;
  evalDropCp: number;
  refutationPvUci: string[];
  refutationPvSan: string[];
  bestPvUci: string[];
  bestPvSan: string[];
  bookMoveExpectedSan?: string;
  bookMoveComment?: string;
}

export function generateMoveExplanation(input: ExplainInput): string {
  const {
    fenBefore,
    fenAfter,
    playerColor,
    playedMoveSan,
    bestMoveSan,
    classification,
    mateBeforeWhite,
    mateAfterWhite,
    evalDropCp,
    refutationPvUci,
    refutationPvSan,
    bestPvUci,
    bestPvSan,
    bookMoveExpectedSan,
    bookMoveComment,
  } = input;

  if (classification === 'book') {
    return bookMoveComment
      ? `Book move: ${bookMoveComment}`
      : `${playedMoveSan} follows main-line opening theory.`;
  }

  if (classification === 'best') {
    return bookMoveComment
      ? `Top engine choice (${playedMoveSan}). ${bookMoveComment}`
      : `${playedMoveSan} is Stockfish's top move in this position.`;
  }

  if (classification === 'good') {
    return bestMoveSan && bestMoveSan !== playedMoveSan
      ? `Solid move. Stockfish slightly prefers ${bestMoveSan}, keeping a tiny edge.`
      : `Solid, accurate move maintaining your position.`;
  }

  const sign = playerColor === 'w' ? 1 : -1;
  const mateBeforeMine = mateBeforeWhite !== null ? mateBeforeWhite * sign : null;
  const mateAfterMine = mateAfterWhite !== null ? mateAfterWhite * sign : null;

  // 1. Forced mate allowed
  if (mateAfterMine !== null && mateAfterMine < 0) {
    const movesToMate = Math.abs(mateAfterMine);
    const refStart = refutationPvSan[0] ? ` starting with ${refutationPvSan[0]}` : '';
    return `Allows a forced checkmate in ${movesToMate}${refStart}. Play ${bestMoveSan} instead to stay safe.`;
  }

  // 2. Forced mate missed
  if (mateBeforeMine !== null && mateBeforeMine > 0 && (mateAfterMine === null || mateAfterMine <= 0)) {
    return `Missed a forced mate in ${mateBeforeMine}! ${bestMoveSan} starts the mating attack.`;
  }

  // 3. Simulate refutation line for material loss / hanging piece / check danger
  const beforeChess = new Chess(fenBefore);
  const startMat = materialFor(beforeChess, playerColor);

  const afterChess = new Chess(fenAfter);
  const refChess = new Chess(fenAfter);
  const firstRefMove = refutationPvUci[0] ? applyUciMove(refChess, refutationPvUci[0]) : null;
  let gaveCheck = false;
  if (firstRefMove) {
    if (refChess.inCheck()) gaveCheck = true;
    for (const uci of refutationPvUci.slice(1, 5)) {
      const m = applyUciMove(refChess, uci);
      if (!m) break;
    }
  }
  const refEndMat = materialFor(refChess, playerColor);
  const matLost = startMat - refEndMat;

  if (firstRefMove && firstRefMove.captured && matLost >= 2) {
    const capName = PIECE_NAMES[firstRefMove.captured] ?? 'piece';
    const seq = refutationPvSan.slice(0, 3).join(' ');
    return `Hangs your ${capName} on ${firstRefMove.to} — opponent punishes with ${seq}, costing you ~${matLost} points of material. ${bestMoveSan} avoids this.`;
  }

  if (matLost >= 2 && refutationPvSan.length > 0) {
    const seq = refutationPvSan.slice(0, 4).join(' ');
    return `Walks into a tactical sequence (${seq}) that loses ~${matLost} points of material. Play ${bestMoveSan} instead.`;
  }

  // 4. Simulate best line to see if player missed winning material
  const bestChess = new Chess(fenBefore);
  const bestFirst = bestPvUci[0] ? applyUciMove(bestChess, bestPvUci[0]) : null;
  if (bestFirst) {
    for (const uci of bestPvUci.slice(1, 5)) {
      const m = applyUciMove(bestChess, uci);
      if (!m) break;
    }
    const bestEndMat = materialFor(bestChess, playerColor);
    const matMissed = bestEndMat - materialFor(afterChess, playerColor);
    if (bestFirst.captured && matMissed >= 2) {
      const capName = PIECE_NAMES[bestFirst.captured] ?? 'piece';
      return `Missed winning a ${capName} with ${bestMoveSan} (${bestPvSan.slice(0, 3).join(' ')}).`;
    }
    if (matMissed >= 2) {
      return `Missed a strong tactical chance with ${bestMoveSan} (${bestPvSan.slice(0, 3).join(' ')}), which wins material.`;
    }
  }

  // 5. Castling rights lost or dangerous check allowed
  const beforeCastle = fenBefore.split(' ')[2] ?? '-';
  const afterCastle = fenAfter.split(' ')[2] ?? '-';
  const lostCastling =
    playerColor === 'w'
      ? (beforeCastle.includes('K') || beforeCastle.includes('Q')) &&
        !afterCastle.includes('K') &&
        !afterCastle.includes('Q') &&
        !playedMoveSan.startsWith('O-O')
      : (beforeCastle.includes('k') || beforeCastle.includes('q')) &&
        !afterCastle.includes('k') &&
        !afterCastle.includes('q') &&
        !playedMoveSan.startsWith('O-O');

  if (lostCastling) {
    return `${playedMoveSan} gives up castling rights prematurely, leaving your king vulnerable. Prefer ${bestMoveSan}.`;
  }

  if (gaveCheck && refutationPvSan[0]) {
    return `Exposes your king to an uncomfortable check (${refutationPvSan.slice(0, 3).join(' ')}). ${bestMoveSan} keeps control.`;
  }

  // 6. Opening theory deviation explanation
  if (bookMoveExpectedSan && bookMoveExpectedSan !== playedMoveSan && bookMoveComment) {
    return `Deviates from opening theory (${bookMoveExpectedSan}). ${bookMoveComment} Stockfish prefers ${bestMoveSan} (saves ~${(evalDropCp / 100).toFixed(1)} pawns).`;
  }

  // 7. Positional / structural fallback
  const refHint = refutationPvSan.length > 0 ? ` Opponent gains the upper hand via ${refutationPvSan.slice(0, 3).join(' ')}.` : '';
  const severityWord =
    classification === 'blunder'
      ? 'Serious blunder'
      : classification === 'mistake'
        ? 'Costly mistake'
        : 'Slight inaccuracy';

  return `${severityWord} (-${(evalDropCp / 100).toFixed(1)} eval swing).${refHint} Better was ${bestMoveSan}.`;
}
