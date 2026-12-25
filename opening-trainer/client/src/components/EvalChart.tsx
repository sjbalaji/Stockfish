import React from 'react';
import type { MoveEvaluation } from '../types';

interface EvalChartProps {
  evaluations: MoveEvaluation[];
  activePly: number;
  onSelectPly: (ply: number) => void;
}

export const EvalChart: React.FC<EvalChartProps> = ({ evaluations, activePly, onSelectPly }) => {
  if (evaluations.length === 0) return null;

  const width = 420;
  const height = 96;
  const padX = 8;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const clampCp = (cp: number, mate: number | null) => {
    if (mate !== null) return mate >= 0 ? 600 : -600;
    return Math.max(-600, Math.min(600, cp));
  };

  const points = evaluations.map((ev, idx) => {
    const x =
      evaluations.length === 1
        ? padX + innerW / 2
        : padX + (idx / (evaluations.length - 1)) * innerW;
    const cp = clampCp(ev.evalAfterCpWhite, ev.mateAfterWhite);
    const y = midY - (cp / 600) * (innerH / 2);
    return { x, y, ev };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${points[0].x.toFixed(1)},${midY} L ${points
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' L ')} L ${points[points.length - 1].x.toFixed(1)},${midY} Z`;

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2">
      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1 px-1">
        <span className="font-medium">Advantage Timeline</span>
        <span>Click any point to inspect</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-24 overflow-visible">
        <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="#334155" strokeDasharray="3 3" />
        <path d={areaPath} fill="rgba(148, 163, 184, 0.16)" />
        <polyline fill="none" stroke="#e2e8f0" strokeWidth="2" points={polyline} />
        {points.map(({ x, y, ev }) => {
          const isCurrent = ev.ply === activePly;
          const isBad =
            ev.classification === 'blunder' ||
            ev.classification === 'mistake' ||
            ev.classification === 'inaccuracy';
          const dotColor =
            ev.classification === 'blunder'
              ? '#f43f5e'
              : ev.classification === 'mistake'
                ? '#f97316'
                : ev.classification === 'inaccuracy'
                  ? '#facc15'
                  : '#10b981';

          return (
            <g
              key={ev.ply}
              className="cursor-pointer"
              onClick={() => onSelectPly(ev.ply)}
            >
              <circle cx={x} cy={y} r={9} fill="transparent" />
              {(isBad || isCurrent) && (
                <circle
                  cx={x}
                  cy={y}
                  r={isCurrent ? 5.5 : 3.8}
                  fill={dotColor}
                  stroke={isCurrent ? '#ffffff' : '#0f172a'}
                  strokeWidth={isCurrent ? 2 : 1.2}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
