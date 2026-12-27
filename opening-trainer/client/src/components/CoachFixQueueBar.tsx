import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ListChecks,
  X,
  BookOpen,
  Brain,
  GitBranch,
} from 'lucide-react';
import type { CoachFixQueueItem } from '../utils/coachFixQueue';

interface CoachFixQueueBarProps {
  items: CoachFixQueueItem[];
  currentIndex: number;
  completedIds: string[];
  onSelectIndex: (idx: number) => void;
  onMarkDoneAndNext: () => void;
  onExit: () => void;
}

const KIND_BADGE: Record<
  CoachFixQueueItem['kind'],
  { label: string; cls: string; icon: React.ComponentType<{ className?: string }> }
> = {
  opening_leak: {
    label: 'Opening Fix',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    icon: BookOpen,
  },
  mistake_fix: {
    label: 'Mistake Drill',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    icon: Brain,
  },
  variation_retest: {
    label: 'Variation Retest',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    icon: GitBranch,
  },
};

export const CoachFixQueueBar: React.FC<CoachFixQueueBarProps> = ({
  items,
  currentIndex,
  completedIds,
  onSelectIndex,
  onMarkDoneAndNext,
  onExit,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const active = items[currentIndex] ?? items[0];
  const completedSet = new Set(completedIds);
  const doneCount = items.filter((it) => completedSet.has(it.id)).length;
  const activeDone = completedSet.has(active.id);
  const allDone = doneCount >= items.length;
  const nextIndex = (currentIndex + 1) % items.length;
  const nextItem = items.length > 1 ? items[nextIndex] : null;
  const kindMeta = KIND_BADGE[active.kind];
  const KindIcon = kindMeta.icon;

  return (
    <div className="mb-4 bg-gradient-to-r from-slate-900 via-emerald-950/30 to-slate-900 border border-emerald-500/40 rounded-xl p-3 shadow-lg space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Active Fix Info */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
            <ListChecks className="w-4 h-4 text-emerald-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                Coach Fix Queue • {currentIndex + 1} / {items.length}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${kindMeta.cls}`}
              >
                <KindIcon className="w-3 h-3" />
                {kindMeta.label}
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {doneCount}/{items.length} fixed
              </span>
              {activeDone && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" /> Done!
                </span>
              )}
            </div>
            <div className="text-xs font-bold text-white truncate mt-0.5">
              {active.color === 'w' ? '♔' : '♚'} {active.title}{' '}
              <span className="font-normal text-slate-400">— {active.subtitle}</span>
            </div>
          </div>
        </div>

        {/* Right: Queue Controls */}
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
          >
            Queue ({items.length})
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {nextItem && (
            <button
              type="button"
              onClick={onMarkDoneAndNext}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeDone || allDone
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-md shadow-emerald-500/20'
                  : 'bg-indigo-500 hover:bg-indigo-400 text-white'
              }`}
              title={`Advance to: ${nextItem.title}`}
            >
              <span>
                {activeDone
                  ? `Next Fix: ${nextItem.title.slice(0, 22)}${nextItem.title.length > 22 ? '…' : ''}`
                  : 'Done & Next Fix'}
              </span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onExit}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800"
            title="Exit Coach Fix Queue"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progress Pips */}
      <div className="flex items-center gap-1">
        {items.map((it, idx) => {
          const isDone = completedSet.has(it.id);
          const isCurrent = idx === currentIndex;
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => onSelectIndex(idx)}
              title={`${idx + 1}. ${it.title} (${it.subtitle})`}
              className={`h-1.5 flex-1 rounded-full transition ${
                isCurrent
                  ? 'bg-emerald-400 ring-1 ring-emerald-300/60'
                  : isDone
                    ? 'bg-emerald-600/80 hover:bg-emerald-500'
                    : 'bg-slate-800 hover:bg-slate-700'
              }`}
            />
          );
        })}
      </div>

      {/* Expandable Stitched Queue List */}
      {expanded && (
        <div className="pt-2 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
          {items.map((it, idx) => {
            const isDone = completedSet.has(it.id);
            const isCurrent = idx === currentIndex;
            const meta = KIND_BADGE[it.kind];
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  onSelectIndex(idx);
                  setExpanded(false);
                }}
                className={`text-left p-2 rounded-lg border flex items-center justify-between gap-2 transition ${
                  isCurrent
                    ? 'bg-emerald-950/50 border-emerald-500/60'
                    : isDone
                      ? 'bg-slate-950/50 border-slate-800/70 opacity-75 hover:opacity-100'
                      : 'bg-slate-950/90 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isDone ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Circle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isCurrent ? 'text-emerald-400' : 'text-slate-600'
                      }`}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {idx + 1}. {it.color === 'w' ? '♔' : '♚'} {it.title}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">{it.subtitle}</div>
                  </div>
                </div>
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${meta.cls}`}>
                  {meta.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
