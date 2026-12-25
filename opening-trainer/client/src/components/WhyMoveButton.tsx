import React, { useEffect, useState } from 'react';
import { Info, Loader2, X, Lightbulb } from 'lucide-react';
import { api } from '../api/client';
import type { MoveRationale } from '../types';

interface WhyMoveButtonProps {
  fenBefore: string;
  moveUci: string;
  moveSan: string;
  pvSan?: string[];
  bookComment?: string;
  initialRationale?: MoveRationale;
  label?: string;
  compact?: boolean;
}

export const WhyMoveButton: React.FC<WhyMoveButtonProps> = ({
  fenBefore,
  moveUci,
  moveSan,
  pvSan,
  bookComment,
  initialRationale,
  label,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rationale, setRationale] = useState<MoveRationale | null>(initialRationale ?? null);

  // Reset when inspecting a different move/position
  useEffect(() => {
    setOpen(false);
    setRationale(initialRationale ?? null);
  }, [fenBefore, moveUci, initialRationale]);

  const handleToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (rationale) return;

    setLoading(true);
    try {
      const res = await api.explainMove({
        fenBefore,
        moveUci,
        pvSan,
        bookComment,
      });
      setRationale(res.rationale);
    } catch {
      setRationale({
        headline: `Why ${moveSan} makes sense`,
        reasons: ['Could not fetch detailed move rationale right now.'],
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={(e) => void handleToggle(e)}
        title={`Why does ${moveSan} make sense?`}
        className={
          compact
            ? `p-1 rounded-full transition ${
                open
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-sky-400 hover:bg-sky-500/20 hover:text-sky-300'
              }`
            : `inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold border transition ${
                open
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border-sky-500/35'
              }`
        }
      >
        <Info className="w-3.5 h-3.5 shrink-0" />
        {!compact && <span>{label ?? `Why ${moveSan}?`}</span>}
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 mt-1.5 z-40 w-72 sm:w-80 bg-slate-950 border border-sky-500/40 rounded-xl p-3.5 shadow-2xl text-left space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
              <Lightbulb className="w-3.5 h-3.5 shrink-0" />
              <span>Why {moveSan} makes sense</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-500 hover:text-white p-0.5"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
              Analyzing chess ideas behind {moveSan}...
            </div>
          ) : rationale ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-emerald-300">{rationale.headline}</div>
              <ul className="space-y-1.5 text-[11px] text-slate-200 leading-relaxed">
                {rationale.reasons.map((r, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-sky-400 shrink-0">•</span>
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
              {rationale.whatItSetsUp && (
                <div className="pt-1.5 border-t border-slate-800 text-[10px] font-mono text-slate-400">
                  {rationale.whatItSetsUp}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
