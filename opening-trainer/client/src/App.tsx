import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Swords,
  Brain,
  TrendingUp,
  Globe,
  Cpu,
  AlertTriangle,
  Power,
  CheckCircle2,
  Loader2,
  GraduationCap,
  ArrowLeft,
  MessageCircle,
  Keyboard,
  X,
  Info,
  Sparkles,
} from 'lucide-react';
import { api } from './api/client';
import { OpeningBrowser, type LaunchConfig } from './components/OpeningBrowser';
import {
  TrainingArena,
  type ReviewSessionInput,
  type VariationLaunchInput,
} from './components/TrainingArena';
import { MistakeTrainer } from './components/MistakeTrainer';
import { ProgressDashboard } from './components/ProgressDashboard';
import { ChessComHub } from './components/ChessComHub';
import { CoachTab } from './components/CoachTab';
import { CoachChatTab } from './components/CoachChatTab';
import { CoachFixQueueBar } from './components/CoachFixQueueBar';
import { buildCoachFixQueue, type CoachFixQueueItem } from './utils/coachFixQueue';
import {
  CHANGELOG_RELEASES,
  CURRENT_VERSION,
  LAST_RELEASE_TAG,
  type ChangelogCategory,
} from './data/changelog';
import type {
  ChessComGameRecord,
  CoachChatBoardContext,
  CoachPlanTask,
  CoachResponse,
  LocalGameRecord,
  OpeningWithStats,
  OpponentStrengthPreset,
  PlayerColor,
  ProgressResponse,
  RepertoireVariation,
} from './types';

type TabId = 'coach' | 'chat' | 'openings' | 'arena' | 'mistakes' | 'progress' | 'chesscom';

const TAB_LABELS: Record<TabId, string> = {
  coach: 'Coach',
  chat: 'Chat with Coach',
  openings: 'Openings',
  arena: 'Play / Drill',
  mistakes: 'Mistakes',
  progress: 'Progress',
  chesscom: 'Chess.com',
};

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('openings');
  const [tabHistory, setTabHistory] = useState<TabId[]>([]);
  const [health, setHealth] = useState<{ ready: boolean; engineName: string } | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [openings, setOpenings] = useState<OpeningWithStats[]>([]);
  const [opponentPresets, setOpponentPresets] = useState<OpponentStrengthPreset[]>([]);
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [coach, setCoach] = useState<CoachResponse | null>(null);

  const [launchConfig, setLaunchConfig] = useState<LaunchConfig | null>(null);
  const [reviewInput, setReviewInput] = useState<ReviewSessionInput | null>(null);
  const [variationLaunch, setVariationLaunch] = useState<VariationLaunchInput | null>(null);
  const [dueVariations, setDueVariations] = useState<RepertoireVariation[]>([]);
  const [focusMistake, setFocusMistake] = useState<{ id: string; nonce: number } | null>(null);
  const [fixQueueColorFilter, setFixQueueColorFilter] = useState<'all' | PlayerColor>('all');
  const [fixQueueActive, setFixQueueActive] = useState(false);
  const [fixQueueIndex, setFixQueueIndex] = useState(0);
  const [fixQueueCompletedIds, setFixQueueCompletedIds] = useState<string[]>([]);
  const [boardContext, setBoardContext] = useState<CoachChatBoardContext | null>(null);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [showKeyMappings, setShowKeyMappings] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [hasUnreadChangelog, setHasUnreadChangelog] = useState(() => {
    try {
      return window.localStorage.getItem('openingforge_seen_version') !== CURRENT_VERSION;
    } catch {
      return true;
    }
  });
  const [stoppingApp, setStoppingApp] = useState(false);
  const [appStopped, setAppStopped] = useState(false);

  const refreshDueVariations = useCallback(async () => {
    try {
      const repData = await api.getRepertoire({ dueOnly: true });
      setDueVariations(repData.variations);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, opData, progData, coachData, repData] = await Promise.all([
        api.health(),
        api.getOpenings(),
        api.getProgress(),
        api.getCoach(),
        api.getRepertoire({ dueOnly: true }),
      ]);
      setHealth({ ready: h.ready, engineName: h.engineName });
      setHealthError(null);
      setOpenings(opData.openings);
      setOpponentPresets(opData.opponentPresets);
      setProgress(progData);
      setCoach(coachData);
      setDueVariations(repData.variations);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Backend unavailable');
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Periodically check for scheduled variation retests becoming due (e.g. 10m / 1h intervals)
  useEffect(() => {
    const timer = setInterval(() => {
      void refreshDueVariations();
    }, 60000);
    return () => clearInterval(timer);
  }, [refreshDueVariations]);

  // Global shortcut: Q / q toggles Keyboard Shortcuts modal, Esc closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'q') {
        e.preventDefault();
        setShowChangelog(false);
        setShowKeyMappings((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowKeyMappings(false);
        setShowChangelog(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigateToTab = useCallback((nextTab: TabId) => {
    setActiveTab((current) => {
      if (current === nextTab) return current;
      setTabHistory((hist) => [...hist.slice(-14), current]);
      return nextTab;
    });
  }, []);

  const goBackTab = useCallback(() => {
    setTabHistory((hist) => {
      if (hist.length === 0) return hist;
      const prev = hist[hist.length - 1];
      setActiveTab(prev);
      return hist.slice(0, -1);
    });
  }, []);

  const previousTab = tabHistory.length > 0 ? tabHistory[tabHistory.length - 1] : null;
  const backLabel = previousTab ? TAB_LABELS[previousTab] : null;

  const coachFixQueueItems = useMemo(
    () =>
      buildCoachFixQueue({
        coach,
        openings,
        dueVariations,
        colorFilter: fixQueueColorFilter,
      }),
    [coach, openings, dueVariations, fixQueueColorFilter],
  );

  const launchFixQueueAtIndex = useCallback(
    (items: CoachFixQueueItem[], idx: number) => {
      const item = items[idx];
      if (!item) return;
      setFixQueueActive(true);
      setFixQueueIndex(idx);

      if (item.kind === 'opening_leak' && item.catalogId) {
        const found = openings.find((o) => o.id === item.catalogId);
        if (found) {
          setReviewInput(null);
          setVariationLaunch(null);
          setLaunchConfig({
            opening: found,
            playerColor: item.color,
            mode: 'drill',
            feedbackMode: 'coach',
            startAtTabiya: false,
            opponentPresetId: progress?.settings.defaultOpponentPresetId ?? 'club_1400',
            stayInBook: true,
          });
          navigateToTab('arena');
          return;
        }
      }

      if (item.kind === 'variation_retest' && item.variation) {
        setReviewInput(null);
        setLaunchConfig(null);
        setVariationLaunch({
          variation: item.variation,
          blindRetest: true,
          surprise: false,
          nonce: Date.now(),
        });
        navigateToTab('arena');
        return;
      }

      if (item.kind === 'mistake_fix' && item.mistakeId) {
        setFocusMistake({ id: item.mistakeId, nonce: Date.now() });
        navigateToTab('mistakes');
      }
    },
    [openings, progress?.settings.defaultOpponentPresetId, navigateToTab],
  );

  const handleStartCoachFixQueue = (startIndex?: number) => {
    if (coachFixQueueItems.length === 0) return;
    const idx =
      startIndex !== undefined
        ? Math.max(0, Math.min(coachFixQueueItems.length - 1, startIndex))
        : Math.max(
            0,
            coachFixQueueItems.findIndex((it) => !fixQueueCompletedIds.includes(it.id)),
          );
    launchFixQueueAtIndex(coachFixQueueItems, idx);
  };

  const handleMarkFixDoneAndNext = () => {
    if (coachFixQueueItems.length === 0) return;
    const current = coachFixQueueItems[fixQueueIndex];
    if (current) {
      setFixQueueCompletedIds((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]));
    }
    const nextIdx = (fixQueueIndex + 1) % coachFixQueueItems.length;
    launchFixQueueAtIndex(coachFixQueueItems, nextIdx);
  };

  const handleOpenMistakeById = (mistakeId: string) => {
    setFocusMistake({ id: mistakeId, nonce: Date.now() });
    navigateToTab('mistakes');
  };

  const handleLaunchOpening = (cfg: LaunchConfig) => {
    setReviewInput(null);
    setVariationLaunch(null);
    setLaunchConfig({ ...cfg });
    navigateToTab('arena');
  };

  const handleStartVariationRetest = (
    variation: RepertoireVariation,
    options: { blindRetest: boolean; surprise?: boolean } = { blindRetest: true },
  ) => {
    setReviewInput(null);
    setLaunchConfig(null);
    setVariationLaunch({
      variation,
      blindRetest: options.blindRetest,
      surprise: options.surprise,
      nonce: Date.now(),
    });
    navigateToTab('arena');
  };

  const handlePracticeOpeningById = (catalogId: string, color: PlayerColor) => {
    const found = openings.find((o) => o.id === catalogId);
    if (!found) {
      navigateToTab('openings');
      return;
    }
    handleLaunchOpening({
      opening: found,
      playerColor: color,
      mode: 'drill',
      feedbackMode: 'coach',
      startAtTabiya: false,
      opponentPresetId: progress?.settings.defaultOpponentPresetId ?? 'club_1400',
      stayInBook: true,
    });
  };

  const handleExecuteCoachTask = (task: CoachPlanTask) => {
    if (task.actionType === 'scan_chesscom' || task.actionType === 'sync_chesscom') {
      navigateToTab('chesscom');
      return;
    }
    if (task.actionType === 'drill_mistakes') {
      navigateToTab('mistakes');
      return;
    }
    if (task.actionType === 'drill_opening' && task.catalogId) {
      handlePracticeOpeningById(task.catalogId, task.playerColor ?? 'w');
      return;
    }
    if (task.actionType === 'play_test_game' || task.actionType === 'clean_accuracy_game') {
      const targetOpening =
        (task.catalogId ? openings.find((o) => o.id === task.catalogId) : undefined) ?? openings[0];
      if (!targetOpening) {
        navigateToTab('openings');
        return;
      }
      const preset =
        opponentPresets.find((p) => task.targetElo && p.elo >= task.targetElo) ??
        opponentPresets[2] ??
        opponentPresets[0];
      handleLaunchOpening({
        opening: targetOpening,
        playerColor: task.playerColor ?? targetOpening.recommendedSide,
        mode: 'play',
        feedbackMode: task.actionType === 'clean_accuracy_game' ? 'coach' : 'test',
        startAtTabiya: false,
        opponentPresetId: preset?.id ?? 'club_1400',
        stayInBook: true,
      });
    }
  };

  const handleReviewChessComGame = (game: ChessComGameRecord) => {
    setLaunchConfig(null);
    setReviewInput({
      title: `${game.openingName} (${game.eco || 'Chess.com'})`,
      subtitle: `vs ${game.opponentUsername} (${game.opponentRating}) • ${game.result.toUpperCase()} • ${new Date(
        game.dateIso,
      ).toLocaleDateString()}`,
      playerColor: game.playerColor,
      movesUci: game.movesUci,
      evaluations: game.evaluations ?? [],
      openingAccuracy: game.openingAccuracy,
      overallAccuracy: game.overallAccuracy,
      estimatedOpeningElo: game.estimatedOpeningElo,
      externalUrl: game.url,
    });
    navigateToTab('arena');
  };

  const handleReviewLocalGame = (game: LocalGameRecord) => {
    setLaunchConfig(null);
    setReviewInput({
      title: game.openingName,
      subtitle: `vs Stockfish (${game.opponentElo} Elo) • ${game.result.toUpperCase()} • ${new Date(
        game.createdAt,
      ).toLocaleDateString()}`,
      playerColor: game.playerColor,
      movesUci: game.movesUci,
      evaluations: game.evaluations,
      openingAccuracy: game.openingAccuracy,
      overallAccuracy: game.overallAccuracy,
      estimatedOpeningElo: game.estimatedOpeningElo,
      sparringEloDelta:
        game.sparringEloAfter !== undefined && game.sparringEloBefore !== undefined
          ? game.sparringEloAfter - game.sparringEloBefore
          : undefined,
    });
    navigateToTab('arena');
  };

  const handleStopAll = async () => {
    setStoppingApp(true);
    try {
      await api.shutdown();
    } catch {
      // Server may close the connection immediately during shutdown
    } finally {
      setStoppingApp(false);
      setShowStopConfirm(false);
      setHealth({ ready: false, engineName: 'Stopped' });
      setAppStopped(true);
    }
  };

  const dueMistakes = progress?.summary.dueMistakes ?? 0;

  if (appStopped) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          </div>
          <h1 className="text-xl font-extrabold text-white">All Processes Stopped</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Both native Stockfish engine workers and the OpeningForge server have been cleanly shut down. Zero background processes remain running.
          </p>
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-left text-xs text-slate-300 space-y-1.5">
            <div className="font-semibold text-emerald-400">To start OpeningForge again:</div>
            <div>• Double-click <code className="text-white font-mono">OpeningForge.app</code></div>
            <div>
              • Or run <code className="text-white font-mono">cd opening-trainer && npm start</code>
            </div>
          </div>
          <button
            onClick={() => window.close()}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm transition"
          >
            Close Window
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation Header */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur border-b border-slate-800/90">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-slate-950 font-black text-base shadow-lg shadow-emerald-500/20">
              ♞
            </div>
            <div className="hidden xl:block">
              <h1 className="text-sm font-extrabold tracking-tight text-white leading-none">
                OpeningForge
              </h1>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Stockfish Opening Trainer
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto py-1">
            {(
              [
                { id: 'coach', label: 'Coach', icon: GraduationCap },
                { id: 'chat', label: 'Chat with Coach', icon: MessageCircle },
                { id: 'openings', label: 'Openings', icon: BookOpen },
                { id: 'arena', label: 'Play / Drill', icon: Swords, badge: dueVariations.length },
                { id: 'mistakes', label: 'Mistakes', icon: Brain, badge: dueMistakes },
                { id: 'progress', label: 'Progress', icon: TrendingUp },
                { id: 'chesscom', label: 'Chess.com', icon: Globe },
              ] as Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }>
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => navigateToTab(tab.id)}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                    isActive
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'text-slate-400 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white leading-none">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Engine, Elo & Stop All Button */}
          <div className="flex items-center gap-1.5 shrink-0">
            {progress && (
              <div className="hidden 2xl:block px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs whitespace-nowrap">
                <span className="text-slate-400">Est. Elo </span>
                <strong className="text-emerald-400 font-mono">
                  {progress.summary.estimatedOpeningElo}
                </strong>
              </div>
            )}
            <div
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                health?.ready
                  ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
              }`}
              title={health?.engineName ?? healthError ?? 'Connecting to Stockfish'}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span>{health?.ready ? 'Stockfish Live' : 'Offline'}</span>
            </div>
            <button
              onClick={() => setShowStopConfirm(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-xs font-semibold whitespace-nowrap transition"
              title="Stop server and all Stockfish processes"
            >
              <Power className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Stop All</span>
            </button>
            <button
              onClick={() => {
                setShowKeyMappings(false);
                setShowChangelog((v) => !v);
                setHasUnreadChangelog(false);
                try {
                  window.localStorage.setItem('openingforge_seen_version', CURRENT_VERSION);
                } catch {
                  // ignore
                }
              }}
              className={`relative flex items-center justify-center p-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap transition ${
                showChangelog
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
              }`}
              title={`What's New (${CURRENT_VERSION} — changes since ${LAST_RELEASE_TAG})`}
              aria-label="Changelog and version info"
            >
              <Info className="w-3.5 h-3.5 shrink-0" />
              {hasUnreadChangelog && (
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-950" />
              )}
            </button>
            <button
              onClick={() => {
                setShowChangelog(false);
                setShowKeyMappings((v) => !v);
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap transition ${
                showKeyMappings
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
              }`}
              title="Keyboard Shortcuts (Shortcut: Q)"
            >
              <Keyboard className="w-3.5 h-3.5 shrink-0" />
              <kbd className="font-mono text-[11px] font-bold">Q</kbd>
            </button>
          </div>
        </div>
      </header>

      {/* Info / Changelog Modal */}
      {showChangelog && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowChangelog(false)}
        >
          <div
            className="max-w-2xl w-full max-h-[85vh] flex flex-col bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5 text-sky-300" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-white">OpeningForge Changelog</h2>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                      {CURRENT_VERSION}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      (Changes since {LAST_RELEASE_TAG})
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Everything added since your last tagged release
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowChangelog(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {CHANGELOG_RELEASES.map((rel, rIdx) => {
                const catStyle: Record<ChangelogCategory, string> = {
                  Coach: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
                  Openings: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
                  Mistakes: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
                  Drills: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
                  Shortcuts: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
                };
                return (
                  <div
                    key={rel.version}
                    className={`rounded-xl border p-4 space-y-3 ${
                      rIdx === 0
                        ? 'bg-slate-950/90 border-emerald-500/35'
                        : 'bg-slate-950/50 border-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-extrabold text-white">
                          {rel.version}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            rIdx === 0
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {rel.badge}
                        </span>
                        {rel.previousVersion && (
                          <span className="text-[11px] text-slate-400">
                            ({rel.entries.length} updates since {rel.previousVersion})
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">{rel.date}</span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">{rel.summary}</p>

                    <div className="space-y-2 pt-1">
                      {rel.entries.map((entry, eIdx) => (
                        <div
                          key={eIdx}
                          className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 space-y-1"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                catStyle[entry.category]
                              }`}
                            >
                              {entry.category}
                            </span>
                            <span className="text-xs font-bold text-white">{entry.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            {entry.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal (Shortcut: Q) */}
      {showKeyMappings && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowKeyMappings(false)}
        >
          <div
            className="max-w-lg w-full bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <Keyboard className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Keyboard Shortcuts</h2>
                  <p className="text-xs text-slate-400">Case-insensitive — works with uppercase or lowercase</p>
                </div>
              </div>
              <button
                onClick={() => setShowKeyMappings(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
                title="Close (Q or Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {/* Mistake Drill Shortcuts */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-1">
                  Mistake Drill (Mistakes Tab)
                </div>
                {[
                  ['S', 'Toggle Positional Cue (preprocessed no-spoiler clue)'],
                  ['H', 'Toggle Hint (4-move Stockfish comparison + board arrow)'],
                  ['P', 'Toggle Played Move (red arrow, swing info & why it was bad)'],
                  ['W', 'Toggle Watch Refutation / Why Old Move Fails'],
                  ['B', 'Toggle Show Best Line on board'],
                  ['R', 'Retry / Reset current drill'],
                  ['N', 'Move to Next drill'],
                  ['← / →', 'Step backward / forward in Refutation or Best Line'],
                  ['Esc', 'Exit Refutation or Line Preview'],
                ].map(([k, desc]) => (
                  <div key={k} className="flex items-center justify-between gap-3 py-0.5">
                    <span className="text-slate-300">{desc}</span>
                    <kbd className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] font-bold text-white shrink-0">
                      {k}
                    </kbd>
                  </div>
                ))}
              </div>

              {/* Coach / Play / Review Shortcuts */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-sky-400 mb-1">
                  Play / Coach / Review (Play / Drill Tab)
                </div>
                {[
                  ['← / →', 'Step Previous / Next move (or line preview)'],
                  ['Home / End', 'Jump to Start / Latest move (also ↑ / ↓)'],
                  ['H', 'Toggle Hint (Coach Mode)'],
                  ['W', 'Toggle Show Refutation line'],
                  ['B', 'Toggle Show Best continuation on board'],
                  ['R', 'Retry / Undo last move (or restart finished drill)'],
                  ['V', 'Move to Next Variant of the current opening'],
                  ['Esc', 'Close active line preview'],
                ].map(([k, desc]) => (
                  <div key={k} className="flex items-center justify-between gap-3 py-0.5">
                    <span className="text-slate-300">{desc}</span>
                    <kbd className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] font-bold text-white shrink-0">
                      {k}
                    </kbd>
                  </div>
                ))}
              </div>

              {/* Global */}
              <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                <span className="text-slate-300">Toggle this Keyboard Shortcuts sheet anywhere</span>
                <kbd className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 font-mono text-[11px] font-bold text-emerald-300">
                  Q
                </kbd>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stop All Confirmation Modal */}
      {showStopConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                <Power className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Stop All Processes?</h2>
                <p className="text-xs text-slate-400">Cleanly shut down OpeningForge</p>
              </div>
            </div>
            <ul className="text-xs text-slate-300 space-y-1 bg-slate-950 border border-slate-800 rounded-lg p-3">
              <li>• Quits both native Stockfish UCI workers</li>
              <li>• Stops the local OpeningForge backend server</li>
              <li>• All your mistakes, games & Elo progress are saved</li>
            </ul>
            <div className="flex gap-2">
              <button
                onClick={() => setShowStopConfirm(false)}
                disabled={stoppingApp}
                className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleStopAll()}
                disabled={stoppingApp}
                className="flex-1 py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                {stoppingApp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />}
                Stop Everything
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-5">
        {healthError && (
          <div className="mb-4 p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              Unable to reach the OpeningForge Stockfish backend ({healthError}). Make sure the server is running (`npm run dev`).
            </span>
          </div>
        )}

        {backLabel && activeTab !== 'arena' && (
          <div className="mb-3">
            <button
              onClick={goBackTab}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-semibold transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to {backLabel}
            </button>
          </div>
        )}

        <div className={activeTab === 'coach' ? 'block' : 'hidden'}>
          <CoachTab
            coach={coach}
            accuracyTimeline={progress?.accuracyTimeline ?? []}
            trainingStartedAt={progress?.summary.trainingStartedAt}
            dueVariations={dueVariations}
            fixQueueItems={coachFixQueueItems}
            fixQueueCompletedIds={fixQueueCompletedIds}
            fixQueueColorFilter={fixQueueColorFilter}
            onChangeFixQueueColorFilter={setFixQueueColorFilter}
            onStartFixQueue={handleStartCoachFixQueue}
            onRefresh={refreshAll}
            onExecuteTask={handleExecuteCoachTask}
            onPracticeOpening={handlePracticeOpeningById}
            onStartVariationRetest={handleStartVariationRetest}
            onOpenMistakes={() => navigateToTab('mistakes')}
            onOpenMistakeById={handleOpenMistakeById}
          />
        </div>

        <div className={activeTab === 'chat' ? 'block' : 'hidden'}>
          <CoachChatTab coach={coach} boardContext={boardContext} />
        </div>

        {activeTab === 'openings' && (
          <OpeningBrowser
            openings={openings}
            opponentPresets={opponentPresets}
            defaultPresetId={progress?.settings.defaultOpponentPresetId ?? 'club_1400'}
            onLaunch={handleLaunchOpening}
          />
        )}

        <div className={activeTab === 'arena' ? 'block' : 'hidden'}>
          {fixQueueActive && coachFixQueueItems.length > 0 && (
            <CoachFixQueueBar
              items={coachFixQueueItems}
              currentIndex={Math.min(fixQueueIndex, coachFixQueueItems.length - 1)}
              completedIds={fixQueueCompletedIds}
              onSelectIndex={(idx) => launchFixQueueAtIndex(coachFixQueueItems, idx)}
              onMarkDoneAndNext={handleMarkFixDoneAndNext}
              onExit={() => setFixQueueActive(false)}
            />
          )}
          <TrainingArena
            isVisible={activeTab === 'arena'}
            openings={openings}
            launchConfig={launchConfig}
            reviewInput={reviewInput}
            variationLaunch={variationLaunch}
            opponentPresets={opponentPresets}
            backLabel={backLabel}
            onGoBack={goBackTab}
            onBoardContextChange={setBoardContext}
            onDataChanged={() => void refreshAll()}
            onRepertoireChanged={() => void refreshDueVariations()}
            onDrillFinished={(info) => {
              const matching = coachFixQueueItems.find(
                (it) =>
                  (info.variationId && it.id === `variation:${info.variationId}`) ||
                  it.id === `opening:${info.playerColor}:${info.openingId}`,
              );
              if (matching) {
                setFixQueueCompletedIds((prev) =>
                  prev.includes(matching.id) ? prev : [...prev, matching.id],
                );
              }
            }}
            coachFixQueueCount={coachFixQueueItems.length}
            coachFixQueueActive={fixQueueActive}
            onStartCoachFixQueue={() => handleStartCoachFixQueue()}
            onGoToOpenings={() => navigateToTab('openings')}
          />
        </div>

        {activeTab === 'mistakes' && (
          <>
            {fixQueueActive && coachFixQueueItems.length > 0 && (
              <CoachFixQueueBar
                items={coachFixQueueItems}
                currentIndex={Math.min(fixQueueIndex, coachFixQueueItems.length - 1)}
                completedIds={fixQueueCompletedIds}
                onSelectIndex={(idx) => launchFixQueueAtIndex(coachFixQueueItems, idx)}
                onMarkDoneAndNext={handleMarkFixDoneAndNext}
                onExit={() => setFixQueueActive(false)}
              />
            )}
            <MistakeTrainer
              onDataChanged={() => void refreshAll()}
              focusMistake={focusMistake}
              onMistakeSolved={(mistakeId) => {
                const targetId = `mistake:${mistakeId}`;
                setFixQueueCompletedIds((prev) =>
                  prev.includes(targetId) ? prev : [...prev, targetId],
                );
              }}
            />
          </>
        )}

        {activeTab === 'progress' && (
          <ProgressDashboard
            progress={progress}
            onRefresh={() => void refreshAll()}
            onPracticeOpening={handlePracticeOpeningById}
            onOpenMistakeTrainer={() => navigateToTab('mistakes')}
            onOpenChessCom={() => navigateToTab('chesscom')}
            onReviewLocalGame={handleReviewLocalGame}
          />
        )}

        <div className={activeTab === 'chesscom' ? 'block' : 'hidden'}>
          <ChessComHub
            profile={progress?.chessComProfile ?? null}
            onSynced={() => void refreshAll()}
            onReviewChessComGame={handleReviewChessComGame}
            onPracticeOpening={handlePracticeOpeningById}
          />
        </div>
      </main>
    </div>
  );
}

export default App;
