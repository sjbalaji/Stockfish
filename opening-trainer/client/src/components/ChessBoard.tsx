import React, { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { ChessPieceSvg } from './pieces';
import type { BoardArrow, MoveClassification, PlayerColor } from '../types';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const BADGE_STYLE: Record<MoveClassification, { symbol: string; bg: string; text: string }> = {
  book: { symbol: '📖', bg: 'bg-amber-600', text: 'text-white' },
  best: { symbol: '★', bg: 'bg-emerald-500', text: 'text-slate-950' },
  good: { symbol: '✓', bg: 'bg-teal-500', text: 'text-slate-950' },
  inaccuracy: { symbol: '?!', bg: 'bg-amber-400', text: 'text-slate-950' },
  mistake: { symbol: '?', bg: 'bg-orange-500', text: 'text-white' },
  blunder: { symbol: '??', bg: 'bg-rose-600', text: 'text-white' },
};

const ARROW_COLOR: Record<BoardArrow['color'], string> = {
  best: 'rgba(16, 185, 129, 0.88)',       // emerald
  played: 'rgba(244, 63, 94, 0.84)',      // rose
  refutation: 'rgba(245, 158, 11, 0.88)', // amber
  hint: 'rgba(56, 189, 248, 0.88)',       // sky
};

interface ChessBoardProps {
  fen: string;
  orientation: PlayerColor;
  interactive?: boolean;
  allowedColor?: PlayerColor | 'both';
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  badge?: { square: string; classification: MoveClassification } | null;
  onMove?: (from: string, to: string, promotion?: string) => void;
}

function squareToCoord(sq: string, orientation: PlayerColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(sq[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(sq[1] as (typeof RANKS)[number]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  interactive = true,
  allowedColor = 'both',
  lastMove,
  arrows = [],
  badge,
  onMove,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: PlayerColor;
  } | null>(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalMovesFromSelected = useMemo(() => {
    if (!selectedSquare) return [];
    return chess.moves({ square: selectedSquare as Square, verbose: true });
  }, [chess, selectedSquare]);

  const legalTargets = useMemo(() => {
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    for (const m of legalMovesFromSelected) {
      map.set(m.to, {
        isCapture: Boolean(m.captured),
        isPromotion: Boolean(m.promotion),
      });
    }
    return map;
  }, [legalMovesFromSelected]);

  const checkedKingSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) {
          return cell.square;
        }
      }
    }
    return null;
  }, [chess]);

  const canMoveSide = (color: PlayerColor): boolean => {
    if (!interactive || !onMove) return false;
    if (chess.turn() !== color) return false;
    if (allowedColor !== 'both' && allowedColor !== color) return false;
    return true;
  };

  const attemptMove = (from: string, to: string) => {
    const piece = chess.get(from as Square);
    if (!piece || !canMoveSide(piece.color)) return;

    const moves = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    if (moves.length === 0) return;

    if (moves.some((m) => Boolean(m.promotion))) {
      setPendingPromotion({ from, to, color: piece.color });
      setSelectedSquare(null);
      return;
    }

    setSelectedSquare(null);
    onMove?.(from, to);
  };

  const handleSquareClick = (sq: string) => {
    if (!interactive || !onMove) return;

    if (selectedSquare && legalTargets.has(sq)) {
      attemptMove(selectedSquare, sq);
      return;
    }

    const piece = chess.get(sq as Square);
    if (piece && canMoveSide(piece.color)) {
      setSelectedSquare(selectedSquare === sq ? null : sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  return (
    <div className="relative aspect-square w-full select-none rounded-lg overflow-hidden shadow-2xl ring-1 ring-slate-700/80">
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRanks.map((rank, rowIdx) =>
          displayFiles.map((file, colIdx) => {
            const sq = `${file}${rank}`;
            const isLight = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
            const piece = chess.get(sq as Square);
            const isSelected = selectedSquare === sq;
            const isLastFrom = lastMove?.from === sq;
            const isLastTo = lastMove?.to === sq;
            const isCheck = checkedKingSquare === sq;
            const targetInfo = legalTargets.get(sq);
            const isDraggable = Boolean(piece && canMoveSide(piece.color));

            let bgClass = isLight ? 'bg-[#e8dcc2]' : 'bg-[#8b6b4a]';
            if (isSelected) {
              bgClass = 'bg-emerald-400/80';
            } else if (isLastTo) {
              bgClass = isLight ? 'bg-[#f6e36b] ring-2 ring-inset ring-amber-400/90' : 'bg-[#cca92b] ring-2 ring-inset ring-amber-300/85';
            } else if (isLastFrom) {
              bgClass = isLight ? 'bg-[#f2e49d]' : 'bg-[#b39b42]';
            }

            return (
              <div
                key={sq}
                data-square={sq}
                onClick={() => handleSquareClick(sq)}
                onDragOver={(e) => {
                  if (dragFrom) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom && dragFrom !== sq) {
                    attemptMove(dragFrom, sq);
                  }
                  setDragFrom(null);
                }}
                className={`relative flex items-center justify-center ${bgClass} ${
                  isDraggable || targetInfo ? 'cursor-pointer' : 'cursor-default'
                } transition-colors duration-100`}
              >
                {/* Check glow */}
                {isCheck && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(220,38,38,0.45) 50%, rgba(220,38,38,0) 80%)',
                    }}
                  />
                )}

                {/* Coordinates */}
                {colIdx === 0 && (
                  <span
                    className={`absolute top-0.5 left-1 text-[10px] font-bold leading-none pointer-events-none ${
                      isLight ? 'text-[#8b6b4a]' : 'text-[#e8dcc2]'
                    }`}
                  >
                    {rank}
                  </span>
                )}
                {rowIdx === 7 && (
                  <span
                    className={`absolute bottom-0.5 right-1 text-[10px] font-bold leading-none pointer-events-none ${
                      isLight ? 'text-[#8b6b4a]' : 'text-[#e8dcc2]'
                    }`}
                  >
                    {file}
                  </span>
                )}

                {/* Legal move hint dot or capture ring */}
                {targetInfo && !targetInfo.isCapture && (
                  <div className="w-[28%] h-[28%] rounded-full bg-slate-900/35 pointer-events-none z-10" />
                )}
                {targetInfo && targetInfo.isCapture && (
                  <div className="absolute inset-1 rounded-full border-[5px] border-slate-900/35 pointer-events-none z-10" />
                )}

                {/* Piece */}
                {piece && (
                  <div
                    draggable={isDraggable}
                    onDragStart={(e) => {
                      if (!isDraggable) return;
                      setDragFrom(sq);
                      setSelectedSquare(sq);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', sq);
                    }}
                    onDragEnd={() => setDragFrom(null)}
                    className="w-[88%] h-[88%] z-10 flex items-center justify-center"
                  >
                    <ChessPieceSvg color={piece.color} type={piece.type} />
                  </div>
                )}

                {/* Move quality badge */}
                {badge && badge.square === sq && (
                  <div
                    className={`absolute -top-0.5 -right-0.5 z-30 w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-extrabold shadow-md ring-2 ring-slate-950 ${BADGE_STYLE[badge.classification].bg} ${BADGE_STYLE[badge.classification].text}`}
                    title={badge.classification}
                  >
                    {BADGE_STYLE[badge.classification].symbol}
                  </div>
                )}
              </div>
            );
          }),
        )}
      </div>

      {/* SVG Arrows Overlay */}
      {arrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
        >
          <defs>
            {(['best', 'played', 'refutation', 'hint'] as const).map((key) => (
              <marker
                key={key}
                id={`arrow-${key}`}
                markerWidth="4.2"
                markerHeight="4.2"
                refX="2.7"
                refY="2.1"
                orient="auto"
              >
                <polygon points="0 0, 4.2 2.1, 0 4.2" fill={ARROW_COLOR[key]} />
              </marker>
            ))}
          </defs>
          {arrows.map((arrow, idx) => {
            if (!arrow.from || !arrow.to || arrow.from === arrow.to) return null;
            const start = squareToCoord(arrow.from, orientation);
            const end = squareToCoord(arrow.to, orientation);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;
            const ux = dx / len;
            const uy = dy / len;
            // Shorten slightly at start and end so arrowhead lands cleanly inside target square
            const x1 = start.x + ux * 20;
            const y1 = start.y + uy * 20;
            const x2 = end.x - ux * 24;
            const y2 = end.y - uy * 24;

            return (
              <line
                key={`${arrow.from}-${arrow.to}-${arrow.color}-${idx}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={ARROW_COLOR[arrow.color]}
                strokeWidth="15"
                strokeLinecap="round"
                markerEnd={`url(#arrow-${arrow.color})`}
              />
            );
          })}
        </svg>
      )}

      {/* Promotion Modal */}
      {pendingPromotion && (
        <div className="absolute inset-0 z-40 bg-slate-950/75 flex items-center justify-center">
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 shadow-2xl">
            <p className="text-xs font-semibold text-slate-300 mb-3 text-center">Choose Promotion</p>
            <div className="flex gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    onMove?.(pendingPromotion.from, pendingPromotion.to, p);
                    setPendingPromotion(null);
                  }}
                  className="w-14 h-14 p-1.5 rounded-lg bg-slate-800 hover:bg-emerald-600/30 border border-slate-700 hover:border-emerald-400 transition"
                >
                  <ChessPieceSvg color={pendingPromotion.color} type={p} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
