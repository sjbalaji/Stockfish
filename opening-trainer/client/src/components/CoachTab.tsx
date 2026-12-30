import React, { useEffect, useRef, useState } from 'react';
import {
  GraduationCap,
  CheckCircle2,
  Circle,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  ClipboardCheck,
  Play,
  ArrowRight,
  Loader2,
  Globe,
  MessageSquareText,
  Trophy,
  Cpu,
  Brain,
  ExternalLink,
  History,
  GitBranch,
  Shuffle,
  ListChecks,
  BookOpen,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { api } from '../api/client';
import { OpeningAccuracyGraph, type AccuracyPoint } from './OpeningAccuracyGraph';
import type { CoachFixQueueItem } from '../utils/coachFixQueue';
import type {
  CoachColorBreakdown,
  CoachPlanTask,
  CoachResponse,
  PlayerColor,
  RepertoireVariation,
} from '../types';

interface CoachTabProps {
  coach: CoachResponse | null;
  accuracyTimeline?: AccuracyPoint[];
  trainingStartedAt?: string;
  dueVariations?: RepertoireVariation[];
  fixQueueItems?: CoachFixQueueItem[];
  fixQueueCompletedIds?: string[];
  fixQueueColorFilter?: 'all' | PlayerColor;
  onChangeFixQueueColorFilter?: (color: 'all' | PlayerColor) => void;
  onStartFixQueue?: (startIndex?: number) => void;
  onRefresh: () => Promise<void>;
  onExecuteTask: (task: CoachPlanTask) => void;
  onPracticeOpening: (catalogId: string, color: PlayerColor) => void;
  onStartVariationRetest?: (
    variation: RepertoireVariation,
    options?: { blindRetest: boolean; surprise?: boolean },
  ) => void;
  onOpenMistakes: () => void;
  onOpenMistakeById?: (mistakeId: string) => void;
}

export const CoachTab: React.FC<CoachTabProps> = ({
  coach,
  accuracyTimeline = [],
  trainingStartedAt,
  dueVariations = [],
  fixQueueItems = [],
  fixQueueCompletedIds = [],
  fixQueueColorFilter = 'all',
  onChangeFixQueueColorFilter,
  onStartFixQueue,
  onRefresh,
  onExecuteTask,
  onPracticeOpening,
  onStartVariationRetest,
  onOpenMistakes,
  onOpenMistakeById,
}) => {
  const [usernameInput, setUsernameInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [journalTab, setJournalTab] = useState<'journal' | 'past_plans'>('journal');

  // Inline Stockfish Batch Scanner state (right inside Coach tab!)
  const [scanCount, setScanCount] = useState(15);
  const [scanRunning, setScanRunning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    current: number;
    total: number;
    label: string;
    mistakesFound: number;
  } | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    return () => {
      esRef.current?.close();
    };
  }, []);

  const startInlineStockfishScan = (limit = scanCount) => {
    if (scanRunning) return;
    setScanRunning(true);
    setErrorMsg(null);
    setBannerMsg(null);
    setScanProgress({
      current: 0,
      total: limit,
      label: 'Starting Stockfish opening scan on your recent Chess.com games...',
      mistakesFound: 0,
    });

    const qs = new URLSearchParams({
      limit: String(limit),
      timeClass: 'all',
      onlyUnanalyzed: 'true',
      depth: '12',
    });
    const es = new EventSource(`/api/chesscom/analyze-batch?${qs.toString()}`);
    esRef.current = es;

    let runningMistakes = 0;

    es.addEventListener('start', (evt) => {
      const data = JSON.parse((evt as MessageEvent).data) as { total: number };
      if (data.total === 0) {
        setScanRunning(false);
        setScanProgress(null);
        setBannerMsg('All your Chess.com games are already analyzed by Stockfish!');
        es.close();
      } else {
        setScanProgress({
          current: 0,
          total: data.total,
          label: `Scanning ${data.total} recent Chess.com games (moves 1–14)...`,
          mistakesFound: 0,
        });
      }
    });

    es.addEventListener('progress', (evt) => {
      const data = JSON.parse((evt as MessageEvent).data) as {
        current: number;
        total: number;
        openingName: string;
        opponent: string;
      };
      setScanProgress({
        current: data.current,
        total: data.total,
        label: `Analyzing ${data.openingName} vs ${data.opponent}...`,
        mistakesFound: runningMistakes,
      });
    });

    es.addEventListener('gameAnalyzed', (evt) => {
      const data = JSON.parse((evt as MessageEvent).data) as {
        current: number;
        total: number;
        openingName: string;
        openingAccuracy: number;
        mistakesFound: number;
      };
      runningMistakes += data.mistakesFound;
      setScanProgress({
        current: data.current,
        total: data.total,
        label: `Scanned ${data.openingName} (${data.openingAccuracy}% acc • +${data.mistakesFound} mistake${
          data.mistakesFound === 1 ? '' : 's'
        })`,
        mistakesFound: runningMistakes,
      });
    });

    es.addEventListener('done', async (evt) => {
      const data = JSON.parse((evt as MessageEvent).data) as {
        analyzedCount: number;
        totalMistakesExtracted: number;
      };
      es.close();
      setScanRunning(false);
      setScanProgress(null);
      await onRefresh();
      setBannerMsg(
        `Coach finished scanning ${data.analyzedCount} Chess.com games and extracted ${data.totalMistakesExtracted} real opening mistakes into your White & Black fix lists below!`,
      );
    });

    es.onerror = () => {
      es.close();
      setScanRunning(false);
    };
  };

  const stopInlineScan = async () => {
    esRef.current?.close();
    setScanRunning(false);
    setScanProgress(null);
    await onRefresh();
  };

  const handleQuickConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim()) return;
    setBusyAction('connect');
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const res = await api.connectChessCom(usernameInput.trim(), 6);
      await api.generateCoachPlan();
      await onRefresh();
      setBannerMsg(
        `Connected @${res.profile.username} (${res.totalGames} games imported) and built your personalized coaching plan!`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to connect to Chess.com');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncAndReassess = async () => {
    setBusyAction('sync');
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      if (coach?.hasChessCom) {
        const res = await api.syncChessCom(6);
        setBannerMsg(
          `Synced @${res.profile.username} (${res.newlyImportedCount} new game${
            res.newlyImportedCount === 1 ? '' : 's'
          }) and refreshed your Coach assessment.`,
        );
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleNewPlan = async () => {
    setBusyAction('plan');
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      await api.generateCoachPlan();
      await onRefresh();
      setBannerMsg('Generated a fresh White & Black personalized training plan based on your latest games!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate plan');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckIn = async () => {
    setBusyAction('checkin');
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      await api.createCoachCheckIn();
      await onRefresh();
      setBannerMsg('Coach Check-In logged! Your latest rating, accuracy, and feedback are saved below.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not log check-in');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleTask = async (taskId: string) => {
    try {
      await api.toggleCoachTask(taskId);
      await onRefresh();
    } catch {
      // ignore
    }
  };

  if (!coach) {
    return (
      <div className="text-center py-12 text-slate-400 text-sm">
        Loading your Personal Chess Coach...
      </div>
    );
  }

  const {
    hasChessCom,
    unanalyzedChessComCount,
    analyzedChessComCount,
    headline,
    coachVerdict,
    nextBestAction,
    metrics,
    whiteBreakdown,
    blackBreakdown,
    strengths,
    activePlan,
    archivedPlans,
    planCompletionPct,
    deltasSincePlanStart,
    checkIns,
  } = coach;

  const renderColorPrescription = (bd: CoachColorBreakdown) => {
    const isWhite = bd.color === 'w';
    const sideTitle = isWhite ? 'Fix as White' : 'Fix as Black';
    const pieceIcon = isWhite ? '♔' : '♚';
    const accentBorder = isWhite ? 'border-slate-700' : 'border-indigo-500/35';

    return (
      <div className={`bg-slate-900 border ${accentBorder} rounded-xl p-5 space-y-4 shadow-lg`}>
        {/* Column Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <span className="text-lg">{pieceIcon}</span>
              {sideTitle}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {bd.totalGames} games •{' '}
              <strong className={bd.winRate >= 50 ? 'text-emerald-400' : 'text-rose-400'}>
                {bd.winRate}% score
              </strong>
              {bd.avgOpeningAccuracy !== null && (
                <span> • {bd.avgOpeningAccuracy}% opening accuracy</span>
              )}
            </p>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-950 border border-slate-800 text-slate-300">
            {bd.openingsToFix.length} opening leak{bd.openingsToFix.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Part A: Openings to Work On */}
        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            1. Openings to Fix ({isWhite ? 'White' : 'Black'})
          </div>
          {bd.openingsToFix.length === 0 ? (
            <p className="text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-lg p-3">
              No major {isWhite ? 'White' : 'Black'} opening leaks found yet.
            </p>
          ) : (
            <div className="space-y-2">
              {bd.openingsToFix.map((op, i) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">
                        {op.openingName}{' '}
                        {op.eco && (
                          <span className="text-[10px] font-mono text-slate-500">({op.eco})</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {op.games}g: {op.wins}W-{op.draws}D-{op.losses}L •{' '}
                        <span
                          className={
                            op.winRate < 45 ? 'text-rose-400 font-bold' : 'text-amber-300 font-bold'
                          }
                        >
                          {op.winRate}% score
                        </span>
                        {op.avgOpeningAccuracy !== undefined && (
                          <span className="text-sky-300 ml-1.5">({op.avgOpeningAccuracy}% acc)</span>
                        )}
                      </div>
                    </div>
                    {op.matchedCatalogId && (
                      <button
                        onClick={() => onPracticeOpening(op.matchedCatalogId!, bd.color)}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/35 text-[11px] font-semibold"
                      >
                        <Play className="w-3 h-3" /> Drill
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{op.coachNote}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Part B: Exact Move-by-Move Mistakes Found by Stockfish */}
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
              2. Specific {isWhite ? 'White' : 'Black'} Mistakes to Fix
            </span>
            {bd.topMistakes.length > 0 && (
              <button
                onClick={onOpenMistakes}
                className="text-[11px] text-emerald-400 hover:underline font-semibold"
              >
                Drill All in Queue →
              </button>
            )}
          </div>

          {bd.topMistakes.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-slate-950/75 border border-dashed border-slate-700 text-xs text-slate-300 space-y-2">
              <p>
                {analyzedChessComCount === 0 && hasChessCom
                  ? `I haven't run Stockfish on your Chess.com ${isWhite ? 'White' : 'Black'} games yet—scan them so I can show your exact blunders and better moves here.`
                  : `No saved ${isWhite ? 'White' : 'Black'} opening mistakes yet. Scan more Chess.com games or play vs Stockfish to capture mistakes here.`}
              </p>
              {hasChessCom && unanalyzedChessComCount > 0 && (
                <button
                  onClick={() => startInlineStockfishScan(15)}
                  disabled={scanRunning}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-50"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Scan 15 Recent Games Now
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {bd.topMistakes.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-xl bg-rose-950/20 border border-rose-500/30 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-rose-300">
                        {m.playedMoveSan} {m.classification === 'blunder' ? '??' : '?'}
                      </span>
                      <span className="text-slate-500 text-xs">→</span>
                      <span className="font-mono text-xs font-bold text-emerald-300">
                        Best: {m.bestMoveSan} ★
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        (-{(m.evalDropCp / 100).toFixed(1)})
                      </span>
                    </div>
                    <button
                      onClick={() => (onOpenMistakeById ? onOpenMistakeById(m.id) : onOpenMistakes())}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold"
                    >
                      <Brain className="w-3 h-3" /> Drill
                    </button>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-200 flex items-center gap-2">
                    <span>{m.openingName}</span>
                    {m.sourceGameUrl && (
                      <a
                        href={m.sourceGameUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-400 hover:underline inline-flex items-center gap-0.5 font-normal"
                      >
                        vs {m.sourceOpponent} <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{m.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Stitched Coach Drill Fix Queue */}
      {fixQueueItems.length > 0 && onStartFixQueue && (
        <div className="bg-gradient-to-br from-slate-900 via-emerald-950/25 to-slate-900 border border-emerald-500/40 rounded-2xl p-5 shadow-xl space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                <ListChecks className="w-5 h-5 text-emerald-300" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-extrabold text-white">
                    Stitched Coach Drill Fix Queue
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                    {fixQueueCompletedIds.filter((id) => fixQueueItems.some((it) => it.id === id)).length}{' '}
                    / {fixQueueItems.length} fixed
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  Flows straight through your top opening leaks, real game blunders, and due variation retests in one guided queue.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {onChangeFixQueueColorFilter && (
                <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px] font-semibold">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'w', label: '♔ White' },
                      { id: 'b', label: '♚ Black' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeFixQueueColorFilter(opt.id)}
                      className={`px-2 py-1 rounded transition ${
                        fixQueueColorFilter === opt.id
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const firstPending = fixQueueItems.findIndex(
                    (it) => !fixQueueCompletedIds.includes(it.id),
                  );
                  onStartFixQueue(firstPending >= 0 ? firstPending : 0);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs shadow-lg shadow-emerald-500/20"
              >
                <Play className="w-3.5 h-3.5" />
                {fixQueueCompletedIds.some((id) => fixQueueItems.some((it) => it.id === id))
                  ? 'Resume Fix Queue'
                  : `Start Fix Queue (${fixQueueItems.length})`}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {fixQueueItems.slice(0, 9).map((item, idx) => {
              const isDone = fixQueueCompletedIds.includes(item.id);
              const badgeCls =
                item.kind === 'opening_leak'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : item.kind === 'mistake_fix'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
              const kindLabel =
                item.kind === 'opening_leak'
                  ? 'Opening'
                  : item.kind === 'mistake_fix'
                    ? 'Mistake'
                    : 'Retest';
              const Icon =
                item.kind === 'opening_leak'
                  ? BookOpen
                  : item.kind === 'mistake_fix'
                    ? Brain
                    : GitBranch;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onStartFixQueue(idx)}
                  className={`text-left p-2.5 rounded-xl border flex items-center justify-between gap-2 transition ${
                    isDone
                      ? 'bg-slate-950/45 border-emerald-500/30 opacity-75 hover:opacity-100'
                      : 'bg-slate-950/85 border-slate-800 hover:border-emerald-500/50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono font-bold text-slate-300 flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {item.color === 'w' ? '♔' : '♚'} {item.title}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${badgeCls}`}
                  >
                    <Icon className="w-2.5 h-2.5" />
                    {kindLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Scheduled Opening Variations Due for Retest */}
      {dueVariations.length > 0 && onStartVariationRetest && (
        <div className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-4 space-y-3 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-amber-400" />
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  {dueVariations.length} Opening Variation{dueVariations.length === 1 ? '' : 's'} Due for Retest
                </h3>
                <p className="text-xs text-slate-300">
                  Time to prove you still remember your added sidelines without hints!
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                const picked = dueVariations[Math.floor(Math.random() * dueVariations.length)];
                onStartVariationRetest(picked, { blindRetest: true, surprise: true });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Start Surprise Retest
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {dueVariations.slice(0, 4).map((v) => (
              <div
                key={v.id}
                className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{v.variationName}</div>
                  <div className="text-[11px] text-slate-400">
                    {v.playerColor === 'w' ? '♔ White' : '♚ Black'} • {v.openingName} • Streak {v.repetitions}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => onStartVariationRetest(v, { blindRetest: false })}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold"
                  >
                    Drill
                  </button>
                  <button
                    onClick={() => onStartVariationRetest(v, { blindRetest: true })}
                    className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold"
                  >
                    Retest
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Coach Hero Card */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/35 border border-emerald-500/30 rounded-2xl p-5 shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 max-w-3xl">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0 shadow-lg shadow-emerald-500/10">
              <GraduationCap className="w-7 h-7 text-emerald-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Personal Chess Coach
                </span>
                {coach.chessComUsername && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    @{coach.chessComUsername} • {analyzedChessComCount} / {analyzedChessComCount + unanalyzedChessComCount} scanned
                  </span>
                )}
              </div>
              <h2 className="text-xl font-extrabold text-white mt-1">{headline}</h2>
              <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">{coachVerdict}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasChessCom && (
              <button
                onClick={handleSyncAndReassess}
                disabled={busyAction !== null}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition disabled:opacity-50"
              >
                {busyAction === 'sync' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                )}
                Sync Chess.com
              </button>
            )}
            <button
              onClick={handleCheckIn}
              disabled={busyAction !== null}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold transition disabled:opacity-50"
            >
              {busyAction === 'checkin' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ClipboardCheck className="w-3.5 h-3.5" />
              )}
              Log Check-In
            </button>
            <button
              onClick={handleNewPlan}
              disabled={busyAction !== null}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition disabled:opacity-50"
            >
              {busyAction === 'plan' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {activePlan ? 'Refresh Plan' : 'Build My Plan'}
            </button>
          </div>
        </div>

        {/* Inline Stockfish Scanner Bar right inside Coach Tab */}
        {hasChessCom && unanalyzedChessComCount > 0 && (
          <div className="bg-indigo-950/40 border border-indigo-500/40 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Cpu className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-white">
                    {analyzedChessComCount === 0
                      ? `Let Stockfish Scan Your Chess.com Games to Find Your Exact White & Black Mistakes`
                      : `${unanalyzedChessComCount} More Chess.com Games Ready for Stockfish Mistake Scanning`}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Scans moves 1–14 of your games (~1–2s per game) and populates your White & Black mistake fix lists below.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={scanCount}
                  onChange={(e) => setScanCount(Number(e.target.value))}
                  disabled={scanRunning}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value={10}>10 games</option>
                  <option value={15}>15 games</option>
                  <option value={25}>25 games</option>
                </select>
                {scanRunning ? (
                  <button
                    onClick={() => void stopInlineScan()}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    onClick={() => startInlineStockfishScan(scanCount)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs shadow-lg shadow-emerald-500/20"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    Scan {scanCount} Games Now
                  </button>
                )}
              </div>
            </div>

            {scanProgress && (
              <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
                    {scanProgress.label}
                  </span>
                  <span className="font-mono text-emerald-400">
                    {scanProgress.current}/{scanProgress.total} ({scanProgress.mistakesFound} mistakes)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        (scanProgress.current / Math.max(1, scanProgress.total)) * 100,
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Inline Chess.com Quick-Connect if not connected yet */}
        {!hasChessCom && (
          <form
            onSubmit={handleQuickConnect}
            className="bg-slate-950/90 border border-sky-500/35 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <Globe className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <div className="text-xs font-bold text-white">
                  Connect Chess.com so your Coach can inspect your real games
                </div>
                <div className="text-[11px] text-slate-400">
                  Public Data API only — enter your username (no password needed).
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Chess.com username"
                className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 w-52 focus:outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
              >
                {busyAction === 'connect' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Connect & Diagnose Me
              </button>
            </div>
          </form>
        )}

        {/* Next Best Step + Plan Deltas */}
        <div className="bg-slate-950/75 border border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-medium">{nextBestAction}</span>
          </div>
          {activePlan && (
            <span className="font-mono font-bold text-emerald-400">
              Plan Progress: {planCompletionPct}%
            </span>
          )}
        </div>

        {activePlan && deltasSincePlanStart && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3">
              <div className="text-[10px] uppercase text-slate-400">Plan Completion</div>
              <div className="text-xl font-extrabold text-emerald-400 mt-0.5">{planCompletionPct}%</div>
              <div className="h-1.5 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${planCompletionPct}%` }}
                />
              </div>
            </div>
            <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3">
              <div className="text-[10px] uppercase text-slate-400">Chess.com Rating Change</div>
              <div
                className={`text-xl font-extrabold mt-0.5 ${
                  (deltasSincePlanStart.ratingDelta ?? 0) > 0
                    ? 'text-emerald-400'
                    : (deltasSincePlanStart.ratingDelta ?? 0) < 0
                      ? 'text-rose-400'
                      : 'text-slate-200'
                }`}
              >
                {deltasSincePlanStart.ratingDelta !== null
                  ? `${deltasSincePlanStart.ratingDelta >= 0 ? '+' : ''}${deltasSincePlanStart.ratingDelta}`
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Baseline: {activePlan.baseline.chessComRating ?? 'N/A'} ({activePlan.baseline.chessComTimeClass})
              </div>
            </div>
            <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3">
              <div className="text-[10px] uppercase text-slate-400">Opening Accuracy</div>
              <div className="text-xl font-extrabold text-violet-300 mt-0.5">
                {metrics.avgOpeningAccuracy !== null ? `${metrics.avgOpeningAccuracy}%` : '—'}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {deltasSincePlanStart.accuracyDelta !== null
                  ? `Shift: ${deltasSincePlanStart.accuracyDelta >= 0 ? '+' : ''}${deltasSincePlanStart.accuracyDelta}%`
                  : 'Scan games to track'}
              </div>
            </div>
            <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3">
              <div className="text-[10px] uppercase text-slate-400">Castled ≤ Move 10</div>
              <div className="text-xl font-extrabold text-sky-400 mt-0.5">
                {metrics.castleByMove10Rate !== null ? `${metrics.castleByMove10Rate}%` : '—'}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {metrics.castleByMove10WinRate !== null
                  ? `Win ${metrics.castleByMove10WinRate}% castled`
                  : 'King safety discipline'}
              </div>
            </div>
          </div>
        )}

        {bannerMsg && (
          <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Accuracy & Blunder Control Focus Panel */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/35 flex items-center justify-center shrink-0">
              <Target className="w-5 h-5 text-violet-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold text-white">
                  Accuracy & Blunder Control Focus
                </h3>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-950 border border-slate-800 text-slate-300">
                  {metrics.analyzedSampleSize} analyzed game{metrics.analyzedSampleSize === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Eliminating blunders (??) and mistakes (?) while playing active, safe moves is your highest-ROI path to climbing Elo.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenMistakes}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-xs font-bold transition"
          >
            <Brain className="w-3.5 h-3.5" />
            Drill My Blunders
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* 1. Opening Accuracy vs Target */}
          <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] uppercase text-slate-400">
              <span>Opening Accuracy</span>
              <span className="text-violet-300 font-semibold">Goal {metrics.targetAccuracy}%</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-violet-300">
                {metrics.avgOpeningAccuracy !== null ? `${metrics.avgOpeningAccuracy}%` : '—'}
              </span>
              {metrics.accuracyTrendDelta !== null && (
                <span
                  className={`text-[11px] font-mono font-bold ${
                    metrics.accuracyTrendDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {metrics.accuracyTrendDelta >= 0 ? '↑ +' : '↓ '}
                  {metrics.accuracyTrendDelta}%
                </span>
              )}
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-violet-400 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    metrics.avgOpeningAccuracy !== null
                      ? (metrics.avgOpeningAccuracy / Math.max(1, metrics.targetAccuracy)) * 100
                      : 0,
                  )}%`,
                }}
              />
            </div>
            <div className="text-[10px] text-slate-500">
              {metrics.recent10Accuracy !== null
                ? `Recent 10 avg: ${metrics.recent10Accuracy}%`
                : 'Scan games to track trend'}
            </div>
          </div>

          {/* 2. Blunders per Game */}
          <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] uppercase text-slate-400">
              <span>Blunders / Game</span>
              <span className="text-emerald-400 font-semibold">Goal &lt; 0.5</span>
            </div>
            <div
              className={`text-2xl font-extrabold font-mono ${
                metrics.blundersPerGame === null
                  ? 'text-slate-300'
                  : metrics.blundersPerGame <= 0.5
                    ? 'text-emerald-400'
                    : metrics.blundersPerGame <= 1.2
                      ? 'text-amber-300'
                      : 'text-rose-400'
              }`}
            >
              {metrics.blundersPerGame !== null ? `${metrics.blundersPerGame} ??` : '—'}
            </div>
            <div className="text-[10px] text-slate-500">
              {metrics.blundersPerGame === null
                ? 'Run Stockfish scan above'
                : metrics.blundersPerGame <= 0.5
                  ? 'Great blunder discipline!'
                  : 'Primary leak to eliminate'}
            </div>
          </div>

          {/* 3. Mistakes per Game */}
          <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] uppercase text-slate-400">
              <span>Mistakes / Game</span>
              <span className="text-amber-300 font-semibold">Goal &lt; 1.0</span>
            </div>
            <div
              className={`text-2xl font-extrabold font-mono ${
                metrics.mistakesPerGame === null
                  ? 'text-slate-300'
                  : metrics.mistakesPerGame <= 1.0
                    ? 'text-emerald-400'
                    : metrics.mistakesPerGame <= 2.0
                      ? 'text-amber-300'
                      : 'text-orange-400'
              }`}
            >
              {metrics.mistakesPerGame !== null ? `${metrics.mistakesPerGame} ?` : '—'}
            </div>
            <div className="text-[10px] text-slate-500">
              {metrics.inaccuraciesPerGame !== null
                ? `Inaccuracies: ${metrics.inaccuraciesPerGame} ?!/game`
                : 'Tracked across moves 1–14'}
            </div>
          </div>

          {/* 4. Blunder-Free Game Rate */}
          <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] uppercase text-slate-400">
              <span>Blunder-Free Games</span>
              <span className="text-emerald-400 font-semibold">Goal {metrics.targetBlunderFreeRate}%</span>
            </div>
            <div className="text-2xl font-extrabold text-emerald-400">
              {metrics.blunderFreeGameRate !== null ? `${metrics.blunderFreeGameRate}%` : '—'}
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{
                  width: `${Math.min(100, metrics.blunderFreeGameRate ?? 0)}%`,
                }}
              />
            </div>
            <div className="text-[10px] text-slate-500">
              {metrics.cleanGameRate !== null
                ? `Clean games (0 ??, ≤1 ?): ${metrics.cleanGameRate}%`
                : 'Games with zero blunders'}
            </div>
          </div>
        </div>

        {/* 3-Second Blunder Check Habit */}
        <div className="bg-emerald-950/25 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-200">
          <div className="flex items-center gap-2 font-semibold text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>3-Second Blunder Check Before Every Move:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-slate-300">
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
              1. Opponent&apos;s threat?
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
              2. Any undefended piece?
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
              3. Checks &amp; captures?
            </span>
          </div>
        </div>

        {/* Interactive Opening Accuracy Change Graph */}
        <div className="pt-2 border-t border-slate-800/80">
          <OpeningAccuracyGraph
            points={accuracyTimeline}
            targetAccuracy={metrics.targetAccuracy}
            trainingStartedAt={trainingStartedAt}
            compact
          />
        </div>
      </div>

      {/* Side-by-Side White & Black Action Prescriptions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {renderColorPrescription(whiteBreakdown)}
        {renderColorPrescription(blackBreakdown)}
      </div>

      {/* Personalized Plan to Follow + Review Journal / Past Plans */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">
                {activePlan ? activePlan.title : 'Your Personalized Training Plan'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {activePlan
                  ? `${activePlan.focusSummary} (Started ${new Date(activePlan.createdAt).toLocaleDateString()})`
                  : 'Click "Build My Plan" above to generate concrete auto-tracked goals.'}
              </p>
            </div>
            {activePlan && (
              <button
                onClick={handleNewPlan}
                disabled={busyAction !== null}
                className="text-xs text-emerald-400 hover:underline font-semibold"
              >
                Regenerate from Latest Data
              </button>
            )}
          </div>

          {activePlan && (
            <div className="space-y-3">
              {activePlan.tasks.map((task, idx) => {
                const pct = Math.min(
                  100,
                  Math.round((task.currentCount / Math.max(1, task.targetCount)) * 100),
                );
                return (
                  <div
                    key={task.id}
                    className={`p-3.5 rounded-xl border transition ${
                      task.completed
                        ? 'bg-emerald-950/20 border-emerald-500/35'
                        : 'bg-slate-950/75 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        onClick={() => void handleToggleTask(task.id)}
                        className="mt-0.5 shrink-0 text-slate-400 hover:text-emerald-400 transition"
                        title="Tasks auto-track, or click to toggle manually"
                      >
                        {task.completed ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                        ) : (
                          <Circle className="w-5 h-5" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div
                              className={`text-sm font-bold ${
                                task.completed ? 'text-emerald-200 line-through' : 'text-white'
                              }`}
                            >
                              Step {idx + 1}: {task.title}
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                              {task.why}
                            </p>
                          </div>

                          <button
                            onClick={() => {
                              if (task.actionType === 'scan_chesscom') {
                                startInlineStockfishScan(Math.max(10, task.targetCount));
                              } else {
                                onExecuteTask(task);
                              }
                            }}
                            disabled={task.actionType === 'scan_chesscom' && scanRunning}
                            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
                          >
                            <Play className="w-3 h-3" />
                            {task.actionType === 'scan_chesscom' ? 'Run Scan Here' : task.actionLabel}
                          </button>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                task.completed ? 'bg-emerald-400' : 'bg-sky-400'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono text-slate-300 shrink-0">
                            {task.currentCount} / {task.targetCount}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Strengths strip under plan */}
          {strengths.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" />
                What You’re Already Doing Well (Keep Playing These!)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {strengths.map((s, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-lg bg-emerald-950/20 border border-emerald-500/25 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1 font-bold text-emerald-200">
                      <span className="truncate">{s.title}</span>
                      <span className="text-[10px] shrink-0 text-emerald-400">{s.metricBadge}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{s.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Review Journal & Past Plans */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs font-semibold">
              <button
                onClick={() => setJournalTab('journal')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition ${
                  journalTab === 'journal'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                Feedback Journal ({checkIns.length})
              </button>
              <button
                onClick={() => setJournalTab('past_plans')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition ${
                  journalTab === 'past_plans'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Past Plans ({archivedPlans.length})
              </button>
            </div>
            {journalTab === 'journal' && (
              <button
                onClick={handleCheckIn}
                disabled={busyAction !== null}
                className="text-xs text-emerald-400 hover:underline font-semibold"
              >
                + Check-In
              </button>
            )}
          </div>

          {journalTab === 'journal' ? (
            checkIns.length === 0 ? (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-5 text-center space-y-2.5">
                <p className="text-xs text-slate-400 leading-relaxed">
                  Click <strong>Log Check-In</strong> after a few drills or Chess.com games to save your Coach’s feedback, rating snapshot, and next milestone so you can review your improvement over time.
                </p>
                <button
                  onClick={handleCheckIn}
                  disabled={busyAction !== null}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
                >
                  Log First Check-In
                </button>
              </div>
            ) : (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                {checkIns.map((ci) => (
                  <div
                    key={ci.id}
                    className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-400">
                        {new Date(ci.timestamp).toLocaleString()}
                      </span>
                      <span className="font-mono text-emerald-400 font-bold">
                        Plan {ci.planCompletionPct}%
                      </span>
                    </div>
                    <div className="text-xs font-bold text-white">{ci.headline}</div>
                    <p className="text-xs text-slate-300 leading-relaxed">{ci.feedback}</p>
                    <div className="text-[11px] text-emerald-300/90">{ci.nextStep}</div>
                    <div className="flex flex-wrap gap-2 pt-1 text-[10px] font-mono">
                      {ci.chessComRating !== null && (
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">
                          Chess.com {ci.chessComRating}
                        </span>
                      )}
                      {ci.openingAccuracy !== null && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                          Acc {ci.openingAccuracy}%
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        Sparring {ci.sparringElo}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : archivedPlans.length === 0 ? (
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-5 text-center text-xs text-slate-400">
              Completed or refreshed training plans will be archived here so you can review every training cycle.
            </div>
          ) : (
            <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
              {archivedPlans.map((ap) => (
                <div
                  key={ap.id}
                  className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{ap.title}</span>
                    <span className="text-[11px] font-mono text-emerald-400 font-bold">
                      {ap.finalCompletionPct ?? 0}% done
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{ap.focusSummary}</p>
                  <div className="text-[10px] text-slate-500">
                    {new Date(ap.createdAt).toLocaleDateString()} →{' '}
                    {ap.archivedAt ? new Date(ap.archivedAt).toLocaleDateString() : 'Archived'} •
                    Baseline Rating: {ap.baseline.chessComRating ?? 'N/A'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
