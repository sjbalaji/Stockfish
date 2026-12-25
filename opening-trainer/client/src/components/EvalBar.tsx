import React from 'react';
import type { PlayerColor, WdlScore } from '../types';

interface EvalBarProps {
  scoreCpWhite: number;
  mateWhite: number | null;
  wdlWhite?: WdlScore;
  orientation: PlayerColor;
  hidden?: boolean;
}

export function formatEvalLabel(scoreCpWhite: number, mateWhite: number | null): string {
  if (mateWhite !== null) {
    return `${mateWhite >= 0 ? '' : '-'}M${Math.abs(mateWhite)}`;
  }
  const pawns = scoreCpWhite / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

export const EvalBar: React.FC<EvalBarProps> = ({
  scoreCpWhite,
  mateWhite,
  wdlWhite,
  orientation,
  hidden = false,
}) => {
  if (hidden) {
    return (
      <div
        className="w-7 sm:w-8 h-full rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-[10px] font-semibold text-slate-500 [writing-mode:vertical-rl]"
        title="Evaluation hidden in Test Mode"
      >
        TEST MODE
      </div>
    );
  }

  let whitePct = 50;
  if (mateWhite !== null) {
    whitePct = mateWhite >= 0 ? 100 : 0;
  } else {
    // Smooth sigmoid mapping centipawns to bar fill percentage
    whitePct = 100 / (1 + Math.exp(-0.004 * scoreCpWhite));
    whitePct = Math.max(4, Math.min(96, whitePct));
  }

  const label = formatEvalLabel(scoreCpWhite, mateWhite);
  const whiteAdvantage = mateWhite !== null ? mateWhite >= 0 : scoreCpWhite >= 0;

  // If orientation is 'w', white is at the bottom; if 'b', white is at the top.
  const whiteFillStyle: React.CSSProperties =
    orientation === 'w'
      ? { height: `${whitePct}%`, bottom: 0 }
      : { height: `${whitePct}%`, top: 0 };

  const tooltip = wdlWhite
    ? `White Win ${(wdlWhite.win / 10).toFixed(1)}% | Draw ${(wdlWhite.draw / 10).toFixed(1)}% | Black Win ${(wdlWhite.loss / 10).toFixed(1)}%`
    : `Eval: ${label}`;

  return (
    <div
      title={tooltip}
      className="relative w-7 sm:w-8 h-full rounded-lg overflow-hidden bg-slate-800 border border-slate-700 shadow-inner flex flex-col justify-between"
    >
      <div
        className="absolute left-0 right-0 bg-slate-100 transition-all duration-500 ease-out"
        style={whiteFillStyle}
      />
      <span
        className={`relative z-10 text-[10px] font-bold text-center py-1.5 leading-none ${
          orientation === 'b' ? 'text-slate-900' : 'text-slate-100'
        }`}
      >
        {!whiteAdvantage && orientation === 'w' ? label : whiteAdvantage && orientation === 'b' ? label : ''}
      </span>
      <span
        className={`relative z-10 text-[10px] font-bold text-center py-1.5 leading-none ${
          orientation === 'w' ? 'text-slate-900' : 'text-slate-100'
        }`}
      >
        {whiteAdvantage && orientation === 'w' ? label : !whiteAdvantage && orientation === 'b' ? label : ''}
      </span>
    </div>
  );
};
