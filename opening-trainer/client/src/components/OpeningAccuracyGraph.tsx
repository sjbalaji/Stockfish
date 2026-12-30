import React, { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';

export interface AccuracyPoint {
  ts: string;
  acc: number;
  elo: number;
  source: 'local' | 'chesscom';
  openingName?: string;
  blunders?: number;
  mistakes?: number;
}

interface OpeningAccuracyGraphProps {
  points: AccuracyPoint[];
  targetAccuracy?: number;
  trainingStartedAt?: string;
  compact?: boolean;
}

export const OpeningAccuracyGraph: React.FC<OpeningAccuracyGraphProps> = ({
  points,
  targetAccuracy = 80,
  trainingStartedAt,
  compact = false,
}) => {
  const [sourceFilter, setSourceFilter] = useState<'all' | 'chesscom' | 'local'>('all');
  const [windowSize, setWindowSize] = useState<20 | 50 | 100>(50);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const bySource =
      sourceFilter === 'all' ? points : points.filter((p) => p.source === sourceFilter);
    return bySource.slice(-windowSize);
  }, [points, sourceFilter, windowSize]);

  // 5-game rolling average for each point so true accuracy change stands out cleanly
  const rollingAvg = useMemo(() => {
    return filtered.map((_, idx) => {
      const start = Math.max(0, idx - 4);
      const slice = filtered.slice(start, idx + 1);
      const avg = slice.reduce((s, p) => s + p.acc, 0) / slice.length;
      return Math.round(avg * 10) / 10;
    });
  }, [filtered]);

  const stats = useMemo(() => {
    if (filtered.length === 0) return null;
    const latest = filtered[filtered.length - 1].acc;
    const latestRolling = rollingAvg[rollingAvg.length - 1];
    const best = Math.max(...filtered.map((p) => p.acc));

    // Compare recent half (up to last 10) vs earlier half (up to first 10)
    let changeDelta: number | null = null;
    if (filtered.length >= 4) {
      const k = Math.min(10, Math.floor(filtered.length / 2));
      const earlyAvg = filtered.slice(0, k).reduce((s, p) => s + p.acc, 0) / k;
      const recentAvg = filtered.slice(-k).reduce((s, p) => s + p.acc, 0) / k;
      changeDelta = Math.round((recentAvg - earlyAvg) * 10) / 10;
    }

    return { latest, latestRolling, best, changeDelta };
  }, [filtered, rollingAvg]);

  const width = 680;
  const height = compact ? 185 : 220;
  const padL = 40;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const yMin = useMemo(() => {
    if (filtered.length === 0) return 40;
    const lowest = Math.min(...filtered.map((p) => p.acc), targetAccuracy - 15);
    return Math.max(0, Math.floor((lowest - 5) / 10) * 10);
  }, [filtered, targetAccuracy]);
  const yMax = 100;
  const ySpan = Math.max(20, yMax - yMin);

  const xOf = (idx: number) =>
    filtered.length <= 1 ? padL + innerW / 2 : padL + (idx / (filtered.length - 1)) * innerW;
  const yOf = (val: number) => padT + innerH - ((Math.max(yMin, Math.min(yMax, val)) - yMin) / ySpan) * innerH;

  const rawPolyline = filtered.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.acc).toFixed(1)}`).join(' ');
  const rollingPolyline = rollingAvg.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  const areaPath =
    filtered.length >= 2
      ? `M ${xOf(0).toFixed(1)},${(padT + innerH).toFixed(1)} ` +
        rollingAvg.map((v, i) => `L ${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ') +
        ` L ${xOf(filtered.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} Z`
      : '';

  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    const step = ySpan <= 40 ? 10 : 20;
    for (let v = yMin; v <= 100; v += step) {
      ticks.push(v);
    }
    if (ticks[ticks.length - 1] !== 100) ticks.push(100);
    return ticks;
  }, [yMin, ySpan]);

  // Optional "Started Training" vertical line index
  const startMarkerIdx = useMemo(() => {
    if (!trainingStartedAt || filtered.length < 3) return null;
    const startMs = new Date(trainingStartedAt).getTime();
    const firstMs = new Date(filtered[0].ts).getTime();
    const lastMs = new Date(filtered[filtered.length - 1].ts).getTime();
    if (startMs <= firstMs || startMs >= lastMs) return null;
    const idx = filtered.findIndex((p) => new Date(p.ts).getTime() >= startMs);
    return idx > 0 ? idx : null;
  }, [trainingStartedAt, filtered]);

  const activePoint = hoveredIdx !== null ? filtered[hoveredIdx] : null;
  const activeRolling = hoveredIdx !== null ? rollingAvg[hoveredIdx] : null;

  return (
    <div className="space-y-2.5">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-violet-400" />
              Opening Accuracy Change
            </h3>
            {stats?.changeDelta !== null && stats && (
              <span
                className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                  stats.changeDelta >= 0
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                }`}
              >
                {stats.changeDelta >= 0 ? '↑ +' : '↓ '}
                {stats.changeDelta}% trend
              </span>
            )}
          </div>
          <div className="flex items-center gap-3.5 text-[11px] text-slate-400 mt-0.5 flex-wrap">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-violet-400 inline-block" /> 5-game avg{' '}
              {stats ? `(${stats.latestRolling}%)` : ''}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" /> Per-game acc
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 border-t border-dashed border-amber-400 inline-block" />{' '}
              Goal ({targetAccuracy}%)
            </span>
            {stats && (
              <span className="text-slate-300">
                Best: <strong className="text-emerald-300 font-mono">{stats.best}%</strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'chesscom', label: 'Chess.com' },
                { id: 'local', label: 'Local' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSourceFilter(s.id);
                  setHoveredIdx(null);
                }}
                className={`px-2 py-1 rounded font-medium transition ${
                  sourceFilter === s.id
                    ? 'bg-violet-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px]">
            {([20, 50, 100] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => {
                  setWindowSize(n);
                  setHoveredIdx(null);
                }}
                className={`px-2 py-1 rounded font-mono transition ${
                  windowSize === n
                    ? 'bg-slate-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {n === 100 ? 'All' : `Last ${n}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Hover / Selected Point Details Bar */}
      {activePoint && (
        <div className="bg-slate-950/90 border border-violet-500/35 rounded-lg px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400 font-mono">
              {new Date(activePoint.ts).toLocaleDateString()}
            </span>
            {activePoint.openingName && (
              <span className="font-semibold text-white truncate max-w-[240px]">
                {activePoint.openingName}
              </span>
            )}
            <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 text-[10px]">
              {activePoint.source === 'chesscom' ? 'Chess.com' : 'Local'}
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono">
            <span
              className={`font-bold ${
                activePoint.acc >= 85
                  ? 'text-emerald-400'
                  : activePoint.acc >= 70
                    ? 'text-amber-300'
                    : 'text-rose-400'
              }`}
            >
              {activePoint.acc}% acc
            </span>
            {activeRolling !== null && (
              <span className="text-violet-300">5g avg: {activeRolling}%</span>
            )}
            {typeof activePoint.blunders === 'number' && (
              <span className={activePoint.blunders === 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {activePoint.blunders} ?? • {activePoint.mistakes ?? 0} ?
              </span>
            )}
          </div>
        </div>
      )}

      {/* SVG Graph */}
      {filtered.length < 2 ? (
        <div className="h-44 flex flex-col items-center justify-center text-center text-xs text-slate-400 bg-slate-950/60 rounded-lg border border-slate-800 px-4">
          <TrendingUp className="w-6 h-6 text-slate-600 mb-2" />
          <p>
            Analyze at least 2 games (via Chess.com Stockfish Scanner or Play vs Stockfish) to see your Opening Accuracy change graph.
          </p>
        </div>
      ) : (
        <div className="bg-slate-950/60 rounded-xl border border-slate-800/90 p-2">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full overflow-visible"
            style={{ height: compact ? '180px' : '215px' }}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              <linearGradient id="accAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines + Y labels */}
            {yTicks.map((tick) => {
              const y = yOf(tick);
              return (
                <g key={tick}>
                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1e293b" />
                  <text x={padL - 7} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                    {tick}%
                  </text>
                </g>
              );
            })}

            {/* Target accuracy dashed goal line */}
            {targetAccuracy >= yMin && targetAccuracy <= 100 && (
              <g>
                <line
                  x1={padL}
                  y1={yOf(targetAccuracy)}
                  x2={width - padR}
                  y2={yOf(targetAccuracy)}
                  stroke="#f59e0b"
                  strokeWidth="1.2"
                  strokeDasharray="5 4"
                  opacity="0.7"
                />
                <text
                  x={width - padR - 2}
                  y={yOf(targetAccuracy) - 4}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="#fbbf24"
                  fontWeight="600"
                >
                  Goal {targetAccuracy}%
                </text>
              </g>
            )}

            {/* Started training marker */}
            {startMarkerIdx !== null && (
              <g>
                <line
                  x1={xOf(startMarkerIdx)}
                  y1={padT}
                  x2={xOf(startMarkerIdx)}
                  y2={padT + innerH}
                  stroke="#10b981"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <text
                  x={xOf(startMarkerIdx) + 4}
                  y={padT + 10}
                  fontSize="9.5"
                  fill="#34d399"
                  fontWeight="600"
                >
                  Started Training
                </text>
              </g>
            )}

            {/* Area fill under 5-game rolling average */}
            {areaPath && <path d={areaPath} fill="url(#accAreaGrad)" />}

            {/* Raw per-game accuracy subtle line */}
            <polyline
              fill="none"
              stroke="#475569"
              strokeWidth="1.2"
              strokeOpacity="0.65"
              points={rawPolyline}
            />

            {/* 5-Game Rolling Average smooth trend line */}
            <polyline
              fill="none"
              stroke="#a78bfa"
              strokeWidth="2.6"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={rollingPolyline}
            />

            {/* Hovered vertical crosshair */}
            {hoveredIdx !== null && (
              <line
                x1={xOf(hoveredIdx)}
                y1={padT}
                x2={xOf(hoveredIdx)}
                y2={padT + innerH}
                stroke="#a78bfa"
                strokeWidth="1"
                strokeDasharray="3 3"
                opacity="0.7"
              />
            )}

            {/* Interactive per-game dots */}
            {filtered.map((pt, i) => {
              const cx = xOf(i);
              const cy = yOf(pt.acc);
              const fill = pt.acc >= 85 ? '#34d399' : pt.acc >= 70 ? '#fbbf24' : '#fb7185';
              const isHovered = hoveredIdx === i;
              return (
                <g
                  key={i}
                  onMouseEnter={() => setHoveredIdx(i)}
                  className="cursor-pointer"
                >
                  <circle cx={cx} cy={cy} r={isHovered ? 6 : 3.3} fill={fill} stroke="#0f172a" strokeWidth="1" />
                  {/* Larger invisible hit target for easy hover */}
                  <circle cx={cx} cy={cy} r={10} fill="transparent" />
                </g>
              );
            })}

            {/* Start, mid, end date labels */}
            <text x={padL} y={height - 6} fontSize="10" fill="#64748b">
              {new Date(filtered[0].ts).toLocaleDateString()}
            </text>
            {filtered.length >= 6 && (
              <text
                x={padL + innerW / 2}
                y={height - 6}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
              >
                {new Date(filtered[Math.floor(filtered.length / 2)].ts).toLocaleDateString()}
              </text>
            )}
            <text x={width - padR} y={height - 6} textAnchor="end" fontSize="10" fill="#64748b">
              {new Date(filtered[filtered.length - 1].ts).toLocaleDateString()}
            </text>
          </svg>
        </div>
      )}
    </div>
  );
};
