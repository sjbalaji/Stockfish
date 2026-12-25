import React, { useCallback, useEffect, useState } from 'react';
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
} from 'lucide-react';
import { api } from './api/client';
import { OpeningBrowser, type LaunchConfig } from './components/OpeningBrowser';
import { TrainingArena, type ReviewSessionInput } from './components/TrainingArena';
import { MistakeTrainer } from './components/MistakeTrainer';
import { ProgressDashboard } from './components/ProgressDashboard';
import { ChessComHub } from './components/ChessComHub';
import { CoachTab } from './components/CoachTab';
import { CoachChatTab } from './components/CoachChatTab';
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
  const [boardContext, setBoardContext] = useState<CoachChatBoardContext | null>(null);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [stoppingApp, setStoppingApp] = useState(false);
  const [appStopped, setAppStopped] = useState(false);

  const refreshAll = useCallback(async () => {
    try {
      const [h, opData, progData, coachData] = await Promise.all([
        api.health(),
        api.getOpenings(),
        api.getProgress(),
        api.getCoach(),
      ]);
      setHealth({ ready: h.ready, engineName: h.engineName });
      setHealthError(null);
      setOpenings(opData.openings);
      setOpponentPresets(opData.opponentPresets);
      setProgress(progData);
      setCoach(coachData);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Backend unavailable');
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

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

  const handleLaunchOpening = (cfg: LaunchConfig) => {
    setReviewInput(null);
    setLaunchConfig({ ...cfg });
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
    if (task.actionType === 'play_test_game') {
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
        feedbackMode: 'test',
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
                { id: 'arena', label: 'Play / Drill', icon: Swords },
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
          </div>
        </div>
      </header>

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
            onRefresh={refreshAll}
            onExecuteTask={handleExecuteCoachTask}
            onPracticeOpening={handlePracticeOpeningById}
            onOpenMistakes={() => navigateToTab('mistakes')}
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
          <TrainingArena
            isVisible={activeTab === 'arena'}
            launchConfig={launchConfig}
            reviewInput={reviewInput}
            opponentPresets={opponentPresets}
            backLabel={backLabel}
            onGoBack={goBackTab}
            onBoardContextChange={setBoardContext}
            onDataChanged={() => void refreshAll()}
            onGoToOpenings={() => navigateToTab('openings')}
          />
        </div>

        {activeTab === 'mistakes' && (
          <MistakeTrainer onDataChanged={() => void refreshAll()} />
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
