import React from 'react';
import { Lightbulb, X, CheckCircle2, Play } from 'lucide-react';
import { formatEvalLabel } from './EvalBar';
import { WhyMoveButton } from './WhyMoveButton';
import type { HintAlternative, HintComparison } from '../types';

export interface PreviewLinePayload {
  label: string;
  baseFen: string;
  pvUci: string[];
  pvSan: string[];
  kind: 'best' | 'refutation';
}

interface HintCardProps {
  hint: HintComparison;
  onClose: () => void;
  onPreviewLine?: (payload: PreviewLinePayload) => void;
}

const VERDICT_STYLE: Record<HintAlternative['verdict'], { label: string; cls: string }> = {
  close: {
    label: 'Close backup',
    cls: 'bg-teal-500/15 text-teal-300 border-teal-500/35',
  },
  slightly_worse: {
    label: 'Slightly weaker',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  inaccurate: {
    label: 'Inaccurate',
    cls: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
  },
  bad: {
    label: 'Costly mistake',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  },
};

export const HintCard: React.FC<HintCardProps> = ({ hint, onClose, onPreviewLine }) => {
  return (
    <div className="bg-sky-950/35 border border-sky-500/45 rounded-xl p-4 space-y-3 shadow-xl">
      {/* Header: #1 Best Move */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-sky-300">
              <Lightbulb className="w-4 h-4 text-sky-400" />
              Hint — Best Move: <span className="font-mono text-white">{hint.bestMoveSan}</span>
            </span>
            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
              ★ #1 ({formatEvalLabel(hint.scoreCpWhite, hint.mateWhite)})
            </span>
            {hint.isBookMove && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                📖 Book Move
              </span>
            )}
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{hint.whyBestSummary}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white p-1 shrink-0"
          title="Close hint"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Why #1 Works (Bullet Reasons) + See on Board */}
      <div className="bg-slate-950/75 border border-slate-800 rounded-lg p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            Why {hint.bestMoveSan} Makes Sense ({hint.bestRationale.headline})
          </div>
          {onPreviewLine && hint.bestPvUci.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onPreviewLine({
                  label: `Best Line (#1 ${hint.bestMoveSan})`,
                  baseFen: hint.fen,
                  pvUci: hint.bestPvUci,
                  pvSan: hint.bestPvSan,
                  kind: 'best',
                })
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold shrink-0 transition"
            >
              <Play className="w-2.5 h-2.5" />
              See on Board
            </button>
          )}
        </div>
        <ul className="space-y-1 text-[11px] text-slate-200 leading-relaxed">
          {hint.bestRationale.reasons.map((r, i) => (
            <li key={i} className="flex gap-1.5">
              <span className="text-emerald-400 shrink-0">•</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
        {hint.bestPvSan.length > 1 && (
          <div className="text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
            Best line: {hint.bestPvSan.join(' ')}
          </div>
        )}
      </div>

      {/* Comparison Against 3 Other Possible Moves */}
      {hint.alternatives.length > 0 && (
        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Why {hint.bestMoveSan} Beats {hint.alternatives.length} Other Possible Move
            {hint.alternatives.length === 1 ? '' : 's'} (Click ▶ to Run on Board)
          </div>
          <div className="space-y-1.5">
            {hint.alternatives.map((alt) => {
              const style = VERDICT_STYLE[alt.verdict];
              return (
                <div
                  key={alt.rank}
                  className="bg-slate-950/80 border border-slate-800/90 hover:border-slate-700 rounded-lg p-2.5 space-y-1 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono text-slate-500">#{alt.rank}</span>
                      <span className="font-mono text-xs font-bold text-white">{alt.moveSan}</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        ({formatEvalLabel(alt.scoreCpWhite, alt.mateWhite)})
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${style.cls}`}
                      >
                        {style.label}
                        {alt.evalGapCp > 0 ? ` -${(alt.evalGapCp / 100).toFixed(1)}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onPreviewLine && alt.pvUci.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreviewLine({
                              label: `Alternative #${alt.rank}: ${alt.moveSan}`,
                              baseFen: hint.fen,
                              pvUci: alt.pvUci,
                              pvSan: alt.pvSan,
                              kind: alt.verdict === 'bad' || alt.verdict === 'inaccurate' ? 'refutation' : 'best',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border border-amber-500/35 text-[10px] font-bold transition"
                          title={`Run ${alt.moveSan} line on board`}
                        >
                          <Play className="w-2.5 h-2.5" />
                          Run Line
                        </button>
                      )}
                      <WhyMoveButton
                        fenBefore={hint.fen}
                        moveUci={alt.moveUci}
                        moveSan={alt.moveSan}
                        pvSan={alt.pvSan}
                        compact
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {alt.whyWorseThanBest}
                  </p>
                  {alt.pvSan.length > 1 && (
                    <div className="text-[10px] font-mono text-slate-500">
                      Line: {alt.pvSan.join(' ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
