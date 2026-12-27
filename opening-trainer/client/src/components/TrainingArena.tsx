import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  RotateCcw,
  Lightbulb,
  Flag,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FlipVertical2,
  Play,
  BookmarkPlus,
  CheckCircle2,
  AlertCircle,
  Swords,
  Loader2,
  Sparkles,
  ExternalLink,
  ArrowLeft,
  ArrowRight,
  ListChecks,
} from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { EvalBar, formatEvalLabel } from './EvalBar';
import { EvalChart } from './EvalChart';
import { WhyMoveButton } from './WhyMoveButton';
import { HintCard } from './HintCard';
import {
  RepertoireVariationsPanel,
  intervalChoiceToMinutes,
  type RetestIntervalChoice,
} from './RepertoireVariationsPanel';
import { api } from '../api/client';
import type {
  BoardArrow,
  ChessComGameRecord,
  CoachChatBoardContext,
  FeedbackMode,
  HintComparison,
  LocalGameRecord,
  MoveClassification,
  MoveEvaluation,
  OpeningWithStats,
  OpponentStrengthPreset,
  PlayerColor,
  RepertoireVariation,
} from '../types';
import type { LaunchConfig } from './OpeningBrowser';

export interface ReviewSessionInput {
  title: string;
  subtitle?: string;
  playerColor: PlayerColor;
  movesUci: string[];
  evaluations: MoveEvaluation[];
  openingAccuracy?: number;
  overallAccuracy?: number;
  estimatedOpeningElo?: number;
  sparringEloDelta?: number;
  externalUrl?: string;
}

export interface VariationLaunchInput {
  variation: RepertoireVariation;
  blindRetest: boolean;
  surprise?: boolean;
  nonce: number;
}

interface TrainingArenaProps {
  isVisible: boolean;
  openings: OpeningWithStats[];
  launchConfig: LaunchConfig | null;
  reviewInput: ReviewSessionInput | null;
  variationLaunch?: VariationLaunchInput | null;
  opponentPresets: OpponentStrengthPreset[];
  backLabel?: string | null;
  onGoBack?: () => void;
  onBoardContextChange?: (ctx: CoachChatBoardContext | null) => void;
  onDataChanged: () => void;
  onRepertoireChanged?: () => void;
  onDrillFinished?: (info: { openingId: string; variationId?: string; playerColor: PlayerColor }) => void;
  coachFixQueueCount?: number;
  coachFixQueueActive?: boolean;
  onStartCoachFixQueue?: () => void;
  onGoToOpenings: () => void;
}

const CLASSIFICATION_PILL: Record<MoveClassification, string> = {
  book: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  best: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  good: 'bg-teal-500/20 text-teal-300 border-teal-500/40',
  inaccuracy: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40',
  mistake: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  blunder: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
};

function buildFenTimeline(movesUci: string[]): { fens: string[]; sans: string[] } {
  const chess = new Chess();
  const fens = [chess.fen()];
  const sans: string[] = [];
  for (const uci of movesUci) {
    const m = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length >= 5 ? uci[4] : undefined,
    });
    if (!m) break;
    sans.push(m.san);
    fens.push(chess.fen());
  }
  return { fens, sans };
}

export const TrainingArena: React.FC<TrainingArenaProps> = ({
  isVisible,
  openings,
  launchConfig,
  reviewInput,
  variationLaunch,
  opponentPresets,
  backLabel,
  onGoBack,
  onBoardContextChange,
  onDataChanged,
  onRepertoireChanged,
  onDrillFinished,
  coachFixQueueCount = 0,
  coachFixQueueActive = false,
  onStartCoachFixQueue,
  onGoToOpenings,
}) => {
  const [opening, setOpening] = useState<OpeningWithStats | null>(launchConfig?.opening ?? null);
  const [parentOpeningId, setParentOpeningId] = useState<string | null>(
    launchConfig?.opening.id ?? null,
  );
  const [activeVariation, setActiveVariation] = useState<{
    variation: RepertoireVariation;
    isBlindRetest: boolean;
    surprise: boolean;
    hadMistake: boolean;
    resultRecorded?: { passed: boolean; nextReviewLabel: string };
  } | null>(null);
  const [retestIntervalChoice, setRetestIntervalChoice] = useState<RetestIntervalChoice>('sm2');
  const [startVariationAtBranch, setStartVariationAtBranch] = useState(false);
  const [repertoireRefreshSignal, setRepertoireRefreshSignal] = useState(0);
  const [savedSiblingVariations, setSavedSiblingVariations] = useState<RepertoireVariation[]>([]);
  const [playerColor, setPlayerColor] = useState<PlayerColor>(
    reviewInput?.playerColor ?? launchConfig?.playerColor ?? 'w',
  );
  const [orientation, setOrientation] = useState<PlayerColor>(
    reviewInput?.playerColor ?? launchConfig?.playerColor ?? 'w',
  );
  const [mode, setMode] = useState<'drill' | 'play'>(launchConfig?.mode ?? 'play');
  const [feedbackMode, setFeedbackMode] = useState<FeedbackMode>(
    reviewInput ? 'review' : launchConfig?.feedbackMode ?? 'coach',
  );
  const [opponentPresetId, setOpponentPresetId] = useState<string>(
    launchConfig?.opponentPresetId ?? 'club_1400',
  );
  const [stayInBook, setStayInBook] = useState<boolean>(launchConfig?.stayInBook ?? true);

  const [movesUci, setMovesUci] = useState<string[]>([]);
  const [evaluations, setEvaluations] = useState<Record<number, MoveEvaluation>>({});
  const [viewPly, setViewPly] = useState<number>(0);

  const [engineThinking, setEngineThinking] = useState(false);
  const [analyzingMove, setAnalyzingMove] = useState(false);
  const [reviewingGame, setReviewingGame] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [hintArrow, setHintArrow] = useState<BoardArrow | null>(null);
  const [hintComparison, setHintComparison] = useState<HintComparison | null>(null);
  const [usedHintsOrUndo, setUsedHintsOrUndo] = useState(false);
  const [drillCompleted, setDrillCompleted] = useState(false);
  const [drillDeviationMsg, setDrillDeviationMsg] = useState<string | null>(null);

  // Refutation / Best Line / Alternative Line interactive preview state
  const [pvPreview, setPvPreview] = useState<{
    kind: 'refutation' | 'best';
    label?: string;
    baseFen: string;
    pvUci: string[];
    pvSan: string[];
    step: number;
  } | null>(null);

  const [reviewMeta, setReviewMeta] = useState<{
    title: string;
    subtitle?: string;
    openingAccuracy?: number;
    overallAccuracy?: number;
    estimatedOpeningElo?: number;
    sparringEloDelta?: number;
    externalUrl?: string;
    result?: string;
  } | null>(null);

  const sessionNonceRef = useRef(0);
  const sessionAttemptIdRef = useRef<string>('');
  const sessionAttemptRecordedRef = useRef<boolean>(false);
  const sessionPerfectRecordedRef = useRef<boolean>(false);
  const hadDrillDeviationRef = useRef<boolean>(false);
  const [perfectRunAchieved, setPerfectRunAchieved] = useState(false);

  // Initialize from Review Input (e.g. opened from Chess.com Hub or Game History)
  useEffect(() => {
    if (!reviewInput) return;
    sessionNonceRef.current += 1;
    setOpening(null);
    setParentOpeningId(null);
    setActiveVariation(null);
    setPlayerColor(reviewInput.playerColor);
    setOrientation(reviewInput.playerColor);
    setMode('play');
    setFeedbackMode('review');
    setMovesUci(reviewInput.movesUci);
    const evalMap: Record<number, MoveEvaluation> = {};
    for (const ev of reviewInput.evaluations) {
      evalMap[ev.ply] = ev;
    }
    setEvaluations(evalMap);
    // Jump directly to first mistake if any, otherwise start
    const firstBad = reviewInput.evaluations.find(
      (e) =>
        e.playerColor === reviewInput.playerColor &&
        (e.classification === 'blunder' || e.classification === 'mistake'),
    );
    setViewPly(firstBad ? firstBad.ply : Math.min(reviewInput.movesUci.length, 1));
    setPvPreview(null);
    setHintArrow(null);
    setDrillCompleted(false);
    setDrillDeviationMsg(null);
    setReviewMeta({
      title: reviewInput.title,
      subtitle: reviewInput.subtitle,
      openingAccuracy: reviewInput.openingAccuracy,
      overallAccuracy: reviewInput.overallAccuracy,
      estimatedOpeningElo: reviewInput.estimatedOpeningElo,
      sparringEloDelta: reviewInput.sparringEloDelta,
      externalUrl: reviewInput.externalUrl,
    });
    setStatusMessage('Reviewing game with Stockfish analysis.');
  }, [reviewInput]);

  // Initialize from Opening Launch Config
  useEffect(() => {
    if (!launchConfig) return;
    startNewSession(launchConfig);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchConfig]);

  // Initialize from external Variation Retest launch (e.g. Coach Tab or Top Banner)
  useEffect(() => {
    if (!variationLaunch) return;
    launchVariationSession(variationLaunch.variation, {
      blindRetest: variationLaunch.blindRetest,
      surprise: variationLaunch.surprise,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variationLaunch]);

  const startNewSession = (cfg: LaunchConfig) => {
    const nonce = ++sessionNonceRef.current;
    sessionAttemptIdRef.current = `drill:${cfg.opening.id}:${Date.now()}:${nonce}`;
    sessionAttemptRecordedRef.current = false;
    sessionPerfectRecordedRef.current = false;
    hadDrillDeviationRef.current = false;
    setPerfectRunAchieved(false);
    setOpening(cfg.opening);
    setParentOpeningId(cfg.opening.id);
    setActiveVariation(null);
    setPlayerColor(cfg.playerColor);
    setOrientation(cfg.playerColor);
    setMode(cfg.mode);
    setFeedbackMode(cfg.feedbackMode);
    setOpponentPresetId(cfg.opponentPresetId);
    setStayInBook(cfg.stayInBook);
    setEvaluations({});
    setHintArrow(null);
    setHintComparison(null);
    setPvPreview(null);
    setUsedHintsOrUndo(false);
    setDrillCompleted(false);
    setDrillDeviationMsg(null);
    setReviewMeta(null);

    const initialMoves = cfg.startAtTabiya
      ? cfg.opening.moves.slice(0, cfg.opening.tabiyaPly).map((m) => m.uci)
      : [];

    setMovesUci(initialMoves);
    setViewPly(initialMoves.length);
    setStatusMessage(
      cfg.mode === 'drill'
        ? `Guided Drill: Play ${cfg.opening.name} (${cfg.opening.variation}) as ${cfg.playerColor === 'w' ? 'White' : 'Black'}.`
        : `Playing ${cfg.opening.name} as ${cfg.playerColor === 'w' ? 'White' : 'Black'} vs Stockfish.`,
    );

    // Check if it's opponent's turn immediately (e.g., player chose Black at Move 1, or Tabiya ended on player's move)
    const { fens } = buildFenTimeline(initialMoves);
    const currentFen = fens[fens.length - 1];
    const chess = new Chess(currentFen);
    if (chess.turn() !== cfg.playerColor && !chess.isGameOver()) {
      triggerOpponentReply(initialMoves, currentFen, cfg.mode, cfg.opening, cfg.opponentPresetId, cfg.stayInBook, nonce);
    }
  };

  const launchVariationSession = (
    variation: RepertoireVariation,
    options: { blindRetest: boolean; surprise?: boolean },
  ) => {
    const nonce = ++sessionNonceRef.current;
    const syntheticOpening: OpeningWithStats = {
      id: variation.catalogOpeningId ?? variation.parentOpeningId,
      name: variation.openingName,
      variation: variation.variationName,
      eco: variation.eco ?? '',
      recommendedSide: variation.playerColor,
      category: 'e4',
      difficulty: 'intermediate',
      summary: variation.whyOpponentPlaysIt,
      keyIdeasWhite: [],
      keyIdeasBlack: [],
      commonTraps: [],
      tabiyaPly: variation.branchPly,
      moves: variation.moves,
      stats: {
        localSessions: variation.timesPlayed,
        triedCount: variation.timesPlayed,
        perfectCount: variation.timesPassed,
        avgLocalAccuracy: variation.bestAccuracy || null,
        chessComGames: 0,
        chessComWinRate: null,
        savedMistakes: 0,
      },
    };

    sessionAttemptIdRef.current = `variation:${variation.id}:${Date.now()}:${nonce}`;
    sessionAttemptRecordedRef.current = false;
    sessionPerfectRecordedRef.current = false;
    hadDrillDeviationRef.current = false;
    setPerfectRunAchieved(false);

    setOpening(syntheticOpening);
    setParentOpeningId(variation.parentOpeningId);
    setActiveVariation({
      variation,
      isBlindRetest: options.blindRetest,
      surprise: Boolean(options.surprise),
      hadMistake: false,
    });
    setPlayerColor(variation.playerColor);
    setOrientation(variation.playerColor);
    setMode('drill');
    setFeedbackMode(options.blindRetest ? 'test' : 'coach');
    setStayInBook(true);
    setEvaluations({});
    setHintArrow(null);
    setHintComparison(null);
    setPvPreview(null);
    setUsedHintsOrUndo(false);
    setDrillCompleted(false);
    setDrillDeviationMsg(null);
    setReviewMeta(null);

    const startPly =
      startVariationAtBranch && variation.branchPly > 0
        ? Math.min(variation.branchPly, Math.max(0, variation.moves.length - 2))
        : 0;
    const initialMoves = variation.moves.slice(0, startPly).map((m) => m.uci);
    setMovesUci(initialMoves);
    setViewPly(initialMoves.length);
    setStatusMessage(
      options.blindRetest
        ? options.surprise
          ? `Surprise Blind Retest (${variation.openingName}): Watch for the opponent's sideline and play your response!`
          : `Blind Retest: ${variation.openingName} — ${variation.variationName}. Prove you remember the line!`
        : `Variation Drill: ${variation.openingName} — ${variation.variationName}. ${variation.whyOpponentPlaysIt}`,
    );

    const { fens } = buildFenTimeline(initialMoves);
    const currentFen = fens[fens.length - 1];
    const chess = new Chess(currentFen);
    if (chess.turn() !== variation.playerColor && !chess.isGameOver()) {
      void triggerOpponentReply(
        initialMoves,
        currentFen,
        'drill',
        syntheticOpening,
        opponentPresetId,
        true,
        nonce,
      );
    }
  };

  const recordActiveVariationOutcome = async (
    passed: boolean,
    usedHintFlag: boolean,
  ) => {
    if (!activeVariation || activeVariation.resultRecorded) return;
    try {
      const res = await api.recordVariationResult(activeVariation.variation.id, {
        passed,
        usedHint: usedHintFlag,
        accuracy: passed ? (usedHintFlag ? 88 : 100) : 55,
        retestDelayMinutes: intervalChoiceToMinutes(retestIntervalChoice),
      });
      setActiveVariation((prev) =>
        prev
          ? {
              ...prev,
              variation: res.variation,
              resultRecorded: { passed, nextReviewLabel: res.nextReviewLabel },
            }
          : null,
      );
      setRepertoireRefreshSignal((n) => n + 1);
      onRepertoireChanged?.();
    } catch {
      // non-fatal
    }
  };

  // Keyboard navigation: Left/Right arrows step moves (or refutation preview), Home/End jump to start/latest
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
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

      if (pvPreview) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setPvPreview((prev) => (prev ? { ...prev, step: Math.max(0, prev.step - 1) } : null));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setPvPreview((prev) =>
            prev ? { ...prev, step: Math.min(prev.pvUci.length, prev.step + 1) } : null,
          );
        } else if (
          e.key === 'Escape' ||
          (e.key.toLowerCase() === 'w' && pvPreview.kind === 'refutation') ||
          (e.key.toLowerCase() === 'b' && pvPreview.kind === 'best')
        ) {
          e.preventDefault();
          setPvPreview(null);
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewPly((p) => Math.min(movesUci.length, p + 1));
      } else if (e.key === 'Home' || e.key === 'ArrowUp') {
        e.preventDefault();
        setViewPly(0);
      } else if (e.key === 'End' || e.key === 'ArrowDown') {
        e.preventDefault();
        setViewPly(movesUci.length);
      } else if (e.key.toLowerCase() === 'h' && feedbackMode === 'coach' && isAtLatest && !engineThinking && !analyzingMove) {
        e.preventDefault();
        if (hintComparison || hintArrow) {
          setHintComparison(null);
          setHintArrow(null);
        } else {
          void handleHint();
        }
      } else if (e.key.toLowerCase() === 'w' && feedbackMode !== 'test') {
        const currentEv = evaluations[viewPly];
        if (currentEv && currentEv.refutationPvUci.length > 0) {
          e.preventDefault();
          openPvPreview('refutation', currentEv);
        }
      } else if (e.key.toLowerCase() === 'b' && feedbackMode !== 'test') {
        const currentEv = evaluations[viewPly];
        if (currentEv && currentEv.bestPvUci.length > 0) {
          e.preventDefault();
          openPvPreview('best', currentEv);
        } else if (hintComparison && hintComparison.bestPvUci.length > 0) {
          e.preventDefault();
          setPvPreview({
            kind: 'best',
            label: `Best Line: ${hintComparison.bestMoveSan}`,
            baseFen: hintComparison.fen,
            pvUci: hintComparison.bestPvUci,
            pvSan: hintComparison.bestPvSan,
            step: 1,
          });
        }
      } else if (e.key.toLowerCase() === 'r' && feedbackMode !== 'review' && !engineThinking) {
        e.preventDefault();
        if (drillCompleted && launchConfig) {
          startNewSession(launchConfig);
        } else if (movesUci.length > 0) {
          handleRetryLastUserMove();
        }
      } else if (e.key.toLowerCase() === 'v' && feedbackMode !== 'review' && !engineThinking) {
        e.preventDefault();
        handleNextVariant();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible, pvPreview, movesUci.length, feedbackMode, viewPly, evaluations, engineThinking, analyzingMove, hintComparison, hintArrow, drillCompleted, launchConfig, opening, activeVariation, savedSiblingVariations, openings]);

  const { fens, sans } = useMemo(() => buildFenTimeline(movesUci), [movesUci]);
  const liveFen = fens[fens.length - 1];
  const viewedFen = fens[viewPly] ?? liveFen;
  const isAtLatest = viewPly === movesUci.length;

  // Compute displayed FEN & arrows (accounting for PV Preview if active!)
  const pvTimeline = useMemo(() => {
    if (!pvPreview) return null;
    const chess = new Chess(pvPreview.baseFen);
    const list = [chess.fen()];
    for (const uci of pvPreview.pvUci) {
      try {
        const m = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length >= 5 ? uci[4] : undefined,
        });
        if (!m) break;
        list.push(chess.fen());
      } catch {
        break;
      }
    }
    return list;
  }, [pvPreview]);

  const displayedFen = pvPreview && pvTimeline ? (pvTimeline[pvPreview.step] ?? pvPreview.baseFen) : viewedFen;

  const activeEval = evaluations[viewPly] ?? null;
  const latestEval = useMemo(() => {
    for (let p = viewPly; p >= 1; p--) {
      if (evaluations[p]) return evaluations[p];
    }
    return null;
  }, [evaluations, viewPly]);

  // Publish live board context so "Chat with Coach" can reference the exact position the user is viewing
  useEffect(() => {
    if (!onBoardContextChange) return;
    if (!opening && !reviewMeta && movesUci.length === 0) {
      onBoardContextChange(null);
      return;
    }
    const evalSummary = activeEval
      ? `Move ${activeEval.playedMoveSan} (${activeEval.classification}), Best: ${activeEval.bestMoveSan}, Eval: ${formatEvalLabel(activeEval.evalAfterCpWhite, activeEval.mateAfterWhite)}. ${activeEval.explanation}`
      : latestEval
        ? `Eval: ${formatEvalLabel(latestEval.evalAfterCpWhite, latestEval.mateAfterWhite)}`
        : undefined;

    onBoardContextChange({
      fen: displayedFen,
      openingName: reviewMeta?.title ?? (opening ? `${opening.name} — ${opening.variation}` : undefined),
      playerColor,
      movesSan: sans.slice(0, viewPly),
      evalSummary,
    });
  }, [onBoardContextChange, displayedFen, opening, reviewMeta, playerColor, sans, viewPly, movesUci.length, activeEval, latestEval]);

  const lastMoveHighlight = useMemo(() => {
    if (pvPreview && pvPreview.step > 0) {
      const uci = pvPreview.pvUci[pvPreview.step - 1];
      return uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null;
    }
    if (viewPly <= 0) return null;
    const uci = movesUci[viewPly - 1];
    return uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null;
  }, [pvPreview, viewPly, movesUci]);

  const boardArrows = useMemo<BoardArrow[]>(() => {
    if (pvPreview) {
      const nextUci = pvPreview.pvUci[pvPreview.step];
      if (!nextUci) return [];
      return [
        {
          from: nextUci.slice(0, 2),
          to: nextUci.slice(2, 4),
          color: pvPreview.kind === 'refutation' ? 'refutation' : 'best',
        },
      ];
    }

    const list: BoardArrow[] = [];
    if (hintArrow) list.push(hintArrow);

    if (feedbackMode !== 'test' && activeEval) {
      const isBad =
        activeEval.classification === 'inaccuracy' ||
        activeEval.classification === 'mistake' ||
        activeEval.classification === 'blunder';
      if (isBad) {
        if (activeEval.bestMoveUci) {
          list.push({
            from: activeEval.bestMoveUci.slice(0, 2),
            to: activeEval.bestMoveUci.slice(2, 4),
            color: 'best',
          });
        }
        list.push({
          from: activeEval.playedMoveUci.slice(0, 2),
          to: activeEval.playedMoveUci.slice(2, 4),
          color: 'played',
        });
      }
    }

    return list;
  }, [pvPreview, hintArrow, feedbackMode, activeEval]);

  const boardBadge = useMemo(() => {
    if (pvPreview || feedbackMode === 'test' || !activeEval) return null;
    return {
      square: activeEval.playedMoveUci.slice(2, 4),
      classification: activeEval.classification,
    };
  }, [pvPreview, feedbackMode, activeEval]);

  const triggerOpponentReply = async (
    currentMovesUci: string[],
    currentFen: string,
    activeMode: 'drill' | 'play',
    activeOpening: OpeningWithStats | null,
    presetId: string,
    bookFlag: boolean,
    nonce: number,
  ) => {
    const chess = new Chess(currentFen);
    if (chess.isGameOver()) return;

    // In Guided Drill mode, reply automatically with the opening's book move
    if (activeMode === 'drill' && activeOpening) {
      const nextPlyIdx = currentMovesUci.length;
      if (nextPlyIdx >= activeOpening.moves.length) {
        setDrillCompleted(true);
        setStatusMessage(`Opening line mastered! You completed all ${activeOpening.moves.length} plies.`);
        return;
      }
      setEngineThinking(true);
      await new Promise((r) => setTimeout(r, 320));
      if (sessionNonceRef.current !== nonce) return;
      const bookMove = activeOpening.moves[nextPlyIdx];
      const nextMoves = [...currentMovesUci, bookMove.uci];
      setMovesUci(nextMoves);
      setViewPly(nextMoves.length);
      setEngineThinking(false);

      if (nextMoves.length >= activeOpening.moves.length) {
        setDrillCompleted(true);
        setStatusMessage(`Line complete! Ready to keep playing vs Stockfish from here?`);
      } else {
        setStatusMessage(
          activeVariation?.isBlindRetest
            ? `Opponent played ${bookMove.san}. Your turn!`
            : `Opponent played ${bookMove.san} — ${bookMove.comment}`,
        );
      }
      return;
    }

    // Play vs Stockfish mode
    setEngineThinking(true);
    try {
      const reply = await api.getEngineMove({
        fen: currentFen,
        presetId,
        openingId: activeOpening?.id,
        movesUci: currentMovesUci,
        stayInBook: bookFlag,
      });
      if (sessionNonceRef.current !== nonce) return;

      const nextMoves = [...currentMovesUci, reply.moveUci];
      setMovesUci(nextMoves);
      setViewPly(nextMoves.length);
      setStatusMessage(
        reply.isBook
          ? `Book reply: ${reply.moveSan}${reply.bookComment ? ` — ${reply.bookComment}` : ''}`
          : `Stockfish played ${reply.moveSan}.`,
      );

      // Check game over after opponent's move
      const afterChess = new Chess(reply.fenAfter);
      if (afterChess.isGameOver()) {
        handleGameEnded(nextMoves, afterChess);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Stockfish failed to respond');
    } finally {
      if (sessionNonceRef.current === nonce) setEngineThinking(false);
    }
  };

  const handleGameEnded = (finalMoves: string[], finalChess: Chess) => {
    let outcome: 'win' | 'loss' | 'draw' = 'draw';
    if (finalChess.isCheckmate()) {
      // Side whose turn it is has been checkmated
      const loser = finalChess.turn();
      outcome = loser === playerColor ? 'loss' : 'win';
    }
    setStatusMessage(
      outcome === 'win'
        ? 'Checkmate — You win! Click "Finish & Review" to record your rating & full analysis.'
        : outcome === 'loss'
          ? 'Checkmate — Stockfish wins. Click "Finish & Review" to inspect every turning point.'
          : 'Game drawn! Click "Finish & Review" to analyze your opening accuracy.',
    );
    if (feedbackMode === 'test') {
      void finishAndReviewGame(outcome, finalMoves);
    }
  };

  const handleUserMove = async (from: string, to: string, promotion?: string) => {
    if (engineThinking || analyzingMove || pvPreview || feedbackMode === 'review' || !isAtLatest) return;

    const chess = new Chess(liveFen);
    const applied = chess.move({ from, to, promotion });
    if (!applied) return;

    const playedUci = `${from}${to}${promotion ?? ''}`;
    const fenBefore = liveFen;
    const movesBefore = movesUci;
    const nextMoves = [...movesBefore, playedUci];
    const ply = nextMoves.length;
    const nonce = sessionNonceRef.current;

    setHintArrow(null);
    setHintComparison(null);
    setDrillDeviationMsg(null);

    // Record that the user tried this opening once per session (on first move)
    if (opening && !activeVariation && !sessionAttemptRecordedRef.current && sessionAttemptIdRef.current) {
      sessionAttemptRecordedRef.current = true;
      void api
        .recordOpeningAttempt(opening.id, {
          sessionId: sessionAttemptIdRef.current,
          playerColor,
          perfect: false,
          source: mode === 'drill' ? 'drill' : 'play',
        })
        .then(() => onDataChanged())
        .catch(() => {});
    }

    // GUIDED DRILL CHECK
    if (mode === 'drill' && opening && movesBefore.length < opening.moves.length) {
      const expected = opening.moves[movesBefore.length];
      if (playedUci === expected.uci) {
        // Perfect book move!
        setMovesUci(nextMoves);
        setViewPly(ply);
        setEvaluations((prev) => ({
          ...prev,
          [ply]: {
            ply,
            fenBefore,
            fenAfter: chess.fen(),
            playerColor,
            playedMoveUci: playedUci,
            playedMoveSan: applied.san,
            bestMoveUci: expected.uci,
            bestMoveSan: expected.san,
            classification: 'book',
            evalBeforeCpWhite: 20,
            evalAfterCpWhite: 20,
            mateBeforeWhite: null,
            mateAfterWhite: null,
            wdlBeforeWhite: { win: 350, draw: 400, loss: 250 },
            wdlAfterWhite: { win: 350, draw: 400, loss: 250 },
            winProbDrop: 0,
            evalDropCp: 0,
            accuracy: 100,
            explanation: `Book move: ${expected.comment}`,
            bookComment: expected.comment,
            isBookMove: true,
            refutationPvUci: [],
            refutationPvSan: [],
            bestPvUci: [expected.uci],
            bestPvSan: [expected.san],
            topLines: [],
          },
        }));

        if (nextMoves.length >= opening.moves.length) {
          setDrillCompleted(true);
          setStatusMessage(`Great job! You completed the ${opening.name} (${opening.variation}) line.`);
        } else {
          void triggerOpponentReply(nextMoves, chess.fen(), 'drill', opening, opponentPresetId, true, nonce);
        }
        return;
      } else {
        // Off-book deviation in drill -> evaluate with Stockfish so user learns WHY!
        hadDrillDeviationRef.current = true;
        setMovesUci(nextMoves);
        setViewPly(ply);
        setAnalyzingMove(true);
        try {
          const { evaluation } = await api.evaluateMove({
            ply,
            fenBefore,
            playedMoveUci: playedUci,
            movesUciBefore: movesBefore,
            openingId: opening.id,
            openingName: `${opening.name}: ${opening.variation}`,
            autoSaveMistake: true,
          });
          if (sessionNonceRef.current !== nonce) return;
          setEvaluations((prev) => ({ ...prev, [ply]: evaluation }));
          if (
            activeVariation &&
            evaluation.classification !== 'book' &&
            evaluation.classification !== 'best'
          ) {
            setActiveVariation((prev) => (prev ? { ...prev, hadMistake: true } : null));
          }
          setDrillDeviationMsg(
            `Expected book move: ${expected.san} (${expected.comment}). Your move ${applied.san} was rated "${evaluation.classification}". Retry to learn the book move, or switch to live Stockfish play!`,
          );
          if (evaluation.savedMistakeId) onDataChanged();
        } catch (err) {
          setDrillDeviationMsg(`Expected book move ${expected.san}. ${err instanceof Error ? err.message : ''}`);
        } finally {
          if (sessionNonceRef.current === nonce) setAnalyzingMove(false);
        }
        return;
      }
    }

    // PLAY VS STOCKFISH MODE
    setMovesUci(nextMoves);
    setViewPly(ply);

    if (chess.isGameOver()) {
      handleGameEnded(nextMoves, chess);
      return;
    }

    if (feedbackMode === 'coach') {
      setAnalyzingMove(true);
      try {
        const { evaluation } = await api.evaluateMove({
          ply,
          fenBefore,
          playedMoveUci: playedUci,
          movesUciBefore: movesBefore,
          openingId: opening?.id,
          openingName: opening ? `${opening.name}: ${opening.variation}` : 'Free Play',
          autoSaveMistake: true,
        });
        if (sessionNonceRef.current !== nonce) return;
        setEvaluations((prev) => ({ ...prev, [ply]: evaluation }));
        if (evaluation.savedMistakeId) onDataChanged();

        const isMajorError =
          evaluation.classification === 'mistake' || evaluation.classification === 'blunder';

        if (isMajorError) {
          // Pause before opponent replies so user can inspect the mistake, see refutation, or Retry!
          setStatusMessage(
            `${evaluation.classification.toUpperCase()}: ${applied.san} — Inspect the refutation or click "Retry Move", or click "Continue Anyway" to let Stockfish reply.`,
          );
          return;
        }
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : 'Evaluation error');
      } finally {
        if (sessionNonceRef.current === nonce) setAnalyzingMove(false);
      }
    }

    // Trigger Stockfish reply
    void triggerOpponentReply(nextMoves, chess.fen(), 'play', opening, opponentPresetId, stayInBook, nonce);
  };

  const handleRetryLastUserMove = () => {
    if (movesUci.length === 0) return;
    setPvPreview(null);
    setHintArrow(null);
    setHintComparison(null);
    setDrillDeviationMsg(null);
    setUsedHintsOrUndo(true);

    // Undo back to just before user's last move
    let cutTo = movesUci.length - 1;
    const chess = new Chess(fens[cutTo]);
    if (chess.turn() !== playerColor && cutTo > 0) {
      cutTo -= 1;
    }
    const trimmed = movesUci.slice(0, cutTo);
    setMovesUci(trimmed);
    setViewPly(trimmed.length);
    setStatusMessage('Move undone — try finding a stronger move!');
  };

  const handleContinueAfterMistake = () => {
    const nonce = sessionNonceRef.current;
    setPvPreview(null);
    setDrillDeviationMsg(null);
    if (mode === 'drill') {
      setMode('play');
      setStayInBook(false);
    }
    const chess = new Chess(liveFen);
    if (chess.turn() !== playerColor && !chess.isGameOver()) {
      void triggerOpponentReply(movesUci, liveFen, 'play', opening, opponentPresetId, false, nonce);
    }
  };

  const handleHint = async () => {
    if (feedbackMode === 'test' || pvPreview) return;
    if (hintComparison || hintArrow) {
      setHintComparison(null);
      setHintArrow(null);
      return;
    }
    setUsedHintsOrUndo(true);

    setAnalyzingMove(true);
    try {
      const { hint } = await api.getHint({
        fen: liveFen,
        openingId: mode === 'drill' ? opening?.id : undefined,
        movesUci,
        depth: 14,
      });
      setHintComparison(hint);
      if (hint.bestMoveUci) {
        setHintArrow({
          from: hint.bestMoveUci.slice(0, 2),
          to: hint.bestMoveUci.slice(2, 4),
          color: 'hint',
        });
      }
      setStatusMessage(
        hint.isBookMove
          ? `Book Hint: ${hint.bestMoveSan} — ${hint.whyBestSummary}`
          : `Stockfish Hint: ${hint.bestMoveSan} — ${hint.whyBestSummary}`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not compute hint');
    } finally {
      setAnalyzingMove(false);
    }
  };

  const finishAndReviewGame = async (
    explicitResult?: 'win' | 'loss' | 'draw' | 'incomplete',
    movesOverride?: string[],
  ) => {
    const finalMoves = movesOverride ?? movesUci;
    if (finalMoves.length === 0) return;

    setReviewingGame(true);
    setPvPreview(null);
    setHintArrow(null);

    let result: 'win' | 'loss' | 'draw' | 'incomplete' = explicitResult ?? 'incomplete';
    if (!explicitResult) {
      const finalChess = new Chess(fens[fens.length - 1]);
      if (finalChess.isCheckmate()) {
        result = finalChess.turn() === playerColor ? 'loss' : 'win';
      } else if (finalChess.isDraw()) {
        result = 'draw';
      }
    }

    try {
      const res = await api.reviewGame({
        openingId: opening?.id ?? 'free-play',
        openingName: opening ? `${opening.name}: ${opening.variation}` : 'Custom Game',
        playerColor,
        mode,
        feedbackMode,
        opponentPresetId,
        result,
        usedHintsOrUndo,
        movesUci: finalMoves,
        existingEvaluations: Object.values(evaluations),
      });

      const evalMap: Record<number, MoveEvaluation> = {};
      for (const ev of res.game.evaluations) {
        evalMap[ev.ply] = ev;
      }
      setEvaluations(evalMap);
      setFeedbackMode('review');
      setReviewMeta({
        title: res.game.openingName,
        subtitle: `vs Stockfish (${res.game.opponentElo} Elo) • ${res.game.result.toUpperCase()}`,
        openingAccuracy: res.game.openingAccuracy,
        overallAccuracy: res.game.overallAccuracy,
        estimatedOpeningElo: res.game.estimatedOpeningElo,
        sparringEloDelta: res.game.rated ? res.eloDelta : undefined,
        result: res.game.result,
      });

      const firstBad = res.game.evaluations.find(
        (e) =>
          e.playerColor === playerColor &&
          (e.classification === 'blunder' || e.classification === 'mistake'),
      );
      setViewPly(firstBad ? firstBad.ply : finalMoves.length);
      setStatusMessage(
        `Review complete! Opening Accuracy: ${res.game.openingAccuracy}% (Est. Opening Elo: ${res.game.estimatedOpeningElo}).`,
      );
      onDataChanged();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Game review failed');
    } finally {
      setReviewingGame(false);
    }
  };

  const openPvPreview = (kind: 'refutation' | 'best', ev: MoveEvaluation) => {
    const pvUci = kind === 'refutation' ? ev.refutationPvUci : ev.bestPvUci;
    const pvSan = kind === 'refutation' ? ev.refutationPvSan : ev.bestPvSan;
    if (pvUci.length === 0) return;
    setPvPreview({
      kind,
      baseFen: kind === 'refutation' ? ev.fenAfter : ev.fenBefore,
      pvUci,
      pvSan,
      step: 1,
    });
  };

  const bookmarkInaccuracy = async (ev: MoveEvaluation) => {
    try {
      const { mistake } = await api.saveMistake({
        fen: ev.fenBefore,
        playerColor: ev.playerColor,
        source: 'local',
        openingId: opening?.id ?? 'custom',
        openingName: opening ? `${opening.name}: ${opening.variation}` : reviewMeta?.title ?? 'Game Review',
        playedMoveUci: ev.playedMoveUci,
        playedMoveSan: ev.playedMoveSan,
        bestMoveUci: ev.bestMoveUci,
        bestMoveSan: ev.bestMoveSan,
        acceptedMovesUci: [ev.bestMoveUci],
        refutationPvUci: ev.refutationPvUci,
        refutationPvSan: ev.refutationPvSan,
        bestPvUci: ev.bestPvUci,
        bestPvSan: ev.bestPvSan,
        classification: ev.classification === 'inaccuracy' ? 'inaccuracy' : ev.classification === 'blunder' ? 'blunder' : 'mistake',
        evalDropCp: ev.evalDropCp,
        winProbDrop: ev.winProbDrop,
        explanation: ev.explanation,
      });
      setEvaluations((prev) => ({
        ...prev,
        [ev.ply]: { ...ev, savedMistakeId: mistake.id },
      }));
      onDataChanged();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not save mistake');
    }
  };

  const evalList = useMemo(
    () => Object.values(evaluations).sort((a, b) => a.ply - b.ply),
    [evaluations],
  );

  const mistakePlies = useMemo(
    () =>
      evalList
        .filter(
          (e) =>
            e.playerColor === playerColor &&
            (e.classification === 'blunder' ||
              e.classification === 'mistake' ||
              e.classification === 'inaccuracy'),
        )
        .map((e) => e.ply),
    [evalList, playerColor],
  );

  const jumpMistake = (dir: -1 | 1) => {
    if (mistakePlies.length === 0) return;
    setPvPreview(null);
    if (dir === 1) {
      const next = mistakePlies.find((p) => p > viewPly) ?? mistakePlies[0];
      setViewPly(next);
    } else {
      const prev = [...mistakePlies].reverse().find((p) => p < viewPly) ?? mistakePlies[mistakePlies.length - 1];
      setViewPly(prev);
    }
  };

  // Automatically record SM-2 spaced-repetition outcome when a saved variation drill/retest finishes,
  // and record Perfect Run for regular opening drills when completed cleanly without hints/deviations.
  useEffect(() => {
    if (!drillCompleted) return;
    if (activeVariation && !activeVariation.resultRecorded) {
      const isClean = !activeVariation.hadMistake && !usedHintsOrUndo;
      if (isClean) setPerfectRunAchieved(true);
      void recordActiveVariationOutcome(!activeVariation.hadMistake, usedHintsOrUndo);
      onDrillFinished?.({
        openingId: activeVariation.variation.parentOpeningId,
        variationId: activeVariation.variation.id,
        playerColor: activeVariation.variation.playerColor,
      });
      return;
    }
    if (
      opening &&
      !activeVariation &&
      !sessionPerfectRecordedRef.current &&
      sessionAttemptIdRef.current
    ) {
      sessionPerfectRecordedRef.current = true;
      const isPerfect = !hadDrillDeviationRef.current && !usedHintsOrUndo;
      setPerfectRunAchieved(isPerfect);
      onDrillFinished?.({
        openingId: opening.id,
        playerColor,
      });
      void api
        .recordOpeningAttempt(opening.id, {
          sessionId: sessionAttemptIdRef.current,
          playerColor,
          perfect: isPerfect,
          source: 'drill',
        })
        .then(() => onDataChanged())
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillCompleted, activeVariation, opening, playerColor, usedHintsOrUndo]);

  // Track main-line accuracy in Coach Mode so variations auto-unlock once user plays accurately
  const mainLineStats = useMemo(() => {
    const playerEvals = Object.values(evaluations).filter(
      (e) => e.playerColor === playerColor && e.ply <= movesUci.length,
    );
    const accurateCount = playerEvals.filter(
      (e) =>
        e.classification === 'book' ||
        e.classification === 'best' ||
        e.classification === 'good',
    ).length;
    const majorErrorCount = playerEvals.filter(
      (e) => e.classification === 'mistake' || e.classification === 'blunder',
    ).length;
    const mastered =
      Boolean(opening) &&
      ((drillCompleted && majorErrorCount === 0) ||
        (accurateCount >= 3 && majorErrorCount === 0));
    return { accurateCount, majorErrorCount, mastered };
  }, [evaluations, movesUci.length, playerColor, opening, drillCompleted]);

  // Build ordered cycle of sibling variants for the current opening (catalog variations + saved sidelines)
  const variantNav = useMemo(() => {
    if (!opening) return { items: [], currentIdx: -1, next: null };

    type VariantItem =
      | { key: string; label: string; kind: 'catalog'; opening: OpeningWithStats }
      | { key: string; label: string; kind: 'repertoire'; variation: RepertoireVariation };

    const items: VariantItem[] = [];
    const seenCatalogIds = new Set<string>();
    const seenMoveKeys = new Set<string>();

    // 1. If actively drilling a saved variation and there are multiple saved variations, prioritize them first
    if (activeVariation && savedSiblingVariations.length > 0) {
      for (const v of savedSiblingVariations) {
        const mk = v.moves.map((m) => m.uci).join(' ');
        if (seenMoveKeys.has(mk)) continue;
        seenMoveKeys.add(mk);
        items.push({
          key: `rep:${v.id}`,
          label: v.variationName,
          kind: 'repertoire',
          variation: v,
        });
      }
    }

    // 2. All catalog openings sharing the same opening family name (e.g. Sicilian Defense, Italian Game, Caro-Kann)
    const familyName = opening.name.toLowerCase();
    const sameFamilyCatalog = openings.filter((o) => o.name.toLowerCase() === familyName);
    for (const o of sameFamilyCatalog) {
      if (seenCatalogIds.has(o.id)) continue;
      const mk = o.moves.map((m) => m.uci).join(' ');
      if (seenMoveKeys.has(mk) && o.id !== opening.id) continue;
      seenCatalogIds.add(o.id);
      seenMoveKeys.add(mk);
      items.push({
        key: `cat:${o.id}`,
        label: o.variation,
        kind: 'catalog',
        opening: o,
      });
    }

    // 3. Any saved sidelines (e.g. Stockfish sidelines) for this opening not already in the list
    if (!activeVariation) {
      for (const v of savedSiblingVariations) {
        const mk = v.moves.map((m) => m.uci).join(' ');
        if (seenMoveKeys.has(mk)) continue;
        seenMoveKeys.add(mk);
        items.push({
          key: `rep:${v.id}`,
          label: v.variationName,
          kind: 'repertoire',
          variation: v,
        });
      }
    }

    // 4. Fallback: if this opening only has 1 entry under its exact name, include closely related lines sharing first 2 plies
    if (items.length <= 1 && opening.moves.length >= 2) {
      const p0 = opening.moves[0].uci;
      const p1 = opening.moves[1].uci;
      const related = openings.filter(
        (o) =>
          !seenCatalogIds.has(o.id) &&
          o.moves.length >= 2 &&
          o.moves[0].uci === p0 &&
          o.moves[1].uci === p1 &&
          o.recommendedSide === opening.recommendedSide,
      );
      for (const o of related.slice(0, 8)) {
        seenCatalogIds.add(o.id);
        items.push({
          key: `cat:${o.id}`,
          label: `${o.name}: ${o.variation}`,
          kind: 'catalog',
          opening: o,
        });
      }
    }

    if (items.length <= 1) {
      return { items, currentIdx: items.length === 1 ? 0 : -1, next: null };
    }

    const activeKey = activeVariation ? `rep:${activeVariation.variation.id}` : `cat:${opening.id}`;
    const currentIdx = items.findIndex((it) => it.key === activeKey);
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % items.length : 0;
    const next = items[nextIdx] ?? null;

    return { items, currentIdx, next };
  }, [opening, activeVariation, savedSiblingVariations, openings]);

  const handleNextVariant = () => {
    const next = variantNav.next;
    if (!next) return;
    if (next.kind === 'repertoire') {
      launchVariationSession(next.variation, {
        blindRetest: activeVariation?.isBlindRetest ?? false,
      });
      return;
    }
    startNewSession({
      opening: next.opening,
      playerColor,
      mode,
      feedbackMode: feedbackMode === 'review' ? 'coach' : feedbackMode,
      startAtTabiya: launchConfig?.startAtTabiya ?? false,
      opponentPresetId,
      stayInBook,
    });
  };

  // Waiting on opponent reply after a paused mistake?
  const waitingForContinue = useMemo(() => {
    if (feedbackMode !== 'coach' || !isAtLatest || engineThinking || analyzingMove || pvPreview) return false;
    const chess = new Chess(liveFen);
    return !chess.isGameOver() && chess.turn() !== playerColor;
  }, [feedbackMode, isAtLatest, engineThinking, analyzingMove, pvPreview, liveFen, playerColor]);

  if (!opening && !reviewMeta && movesUci.length === 0) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-4">
        <Swords className="w-10 h-10 text-emerald-400 mx-auto" />
        <h2 className="text-xl font-bold text-white">Pick an Opening to Start Training</h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Choose any famous opening as White or Black, drill its book moves, or spar against Stockfish with real-time coaching or exam mode.
        </p>
        <button
          onClick={onGoToOpenings}
          className="px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition"
        >
          Browse Famous Openings
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Arena Top Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          {backLabel && onGoBack && (
            <button
              onClick={onGoBack}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-semibold transition shrink-0"
              title={`Return to ${backLabel}`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to {backLabel}
            </button>
          )}
          <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-base font-bold text-white">
              {reviewMeta?.title ??
                (activeVariation?.surprise && movesUci.length <= activeVariation.variation.branchPly
                  ? `${activeVariation.variation.openingName} — Surprise Variation Retest`
                  : opening
                    ? `${opening.name} — ${opening.variation}`
                    : 'Training Session')}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700">
              {playerColor === 'w' ? '♔ Playing White' : '♚ Playing Black'}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 uppercase">
              {feedbackMode === 'review'
                ? 'Review'
                : activeVariation?.isBlindRetest
                  ? 'Blind Retest'
                  : mode === 'drill'
                    ? 'Guided Drill'
                    : 'Play vs Stockfish'}
            </span>
            {variantNav.items.length > 1 && variantNav.currentIdx >= 0 && feedbackMode !== 'review' && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Variant {variantNav.currentIdx + 1} / {variantNav.items.length}
              </span>
            )}
            {feedbackMode === 'coach' &&
              !coachFixQueueActive &&
              coachFixQueueCount > 0 &&
              onStartCoachFixQueue && (
                <button
                  type="button"
                  onClick={onStartCoachFixQueue}
                  className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/40 transition"
                  title="Launch your stitched Coach Drill Fix Queue (opening leaks, mistakes & due retests)"
                >
                  <ListChecks className="w-3 h-3" />
                  Coach Fix Queue ({coachFixQueueCount})
                </button>
              )}
          </div>
          {reviewMeta?.subtitle && (
            <div className="flex items-center gap-3 text-xs text-slate-400 mt-0.5">
              <span>{reviewMeta.subtitle}</span>
              {reviewMeta.externalUrl && (
                <a
                  href={reviewMeta.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                >
                  Chess.com <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
          </div>
        </div>

        {/* Feedback Mode Toggle: Coach | Test | Review */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs font-semibold">
            {(
              [
                { id: 'coach', label: 'Coach Mode' },
                { id: 'test', label: 'Test Mode' },
                { id: 'review', label: 'Review' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  setPvPreview(null);
                  setFeedbackMode(tab.id);
                }}
                className={`px-3 py-1.5 rounded-md transition ${
                  feedbackMode === tab.id
                    ? tab.id === 'coach'
                      ? 'bg-emerald-500 text-slate-950'
                      : tab.id === 'test'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {feedbackMode !== 'review' && (
            <select
              value={opponentPresetId}
              onChange={(e) => setOpponentPresetId(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
              title="Opponent Stockfish strength"
            >
              {opponentPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-600"
            title="Flip board"
          >
            <FlipVertical2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Board + Coaching Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Center: Eval Bar + Board + Controls */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex gap-2.5 items-stretch max-w-[600px] mx-auto">
            <div className="shrink-0">
              <EvalBar
                scoreCpWhite={latestEval?.evalAfterCpWhite ?? 20}
                mateWhite={latestEval?.mateAfterWhite ?? null}
                wdlWhite={latestEval?.wdlAfterWhite}
                orientation={orientation}
                hidden={feedbackMode === 'test'}
              />
            </div>
            <div className="flex-1 min-w-0">
              <ChessBoard
                fen={displayedFen}
                orientation={orientation}
                interactive={feedbackMode !== 'review' && isAtLatest && !engineThinking && !analyzingMove && !pvPreview}
                allowedColor={playerColor}
                lastMove={lastMoveHighlight}
                arrows={boardArrows}
                badge={boardBadge}
                onMove={handleUserMove}
              />
            </div>
          </div>

          {/* PV Preview Banner */}
          {pvPreview && (
            <div className="max-w-[600px] mx-auto bg-amber-950/50 border border-amber-500/40 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-amber-300">
                  {pvPreview.label
                    ? `Running ${pvPreview.label} (Use ← / → keys to step)`
                    : pvPreview.kind === 'refutation'
                      ? 'Inspecting Stockfish Refutation Line (Use ← / → keys to step)'
                      : 'Inspecting Stockfish Best Continuation (Use ← / → keys to step)'}
                </div>
                <div className="font-mono text-xs text-slate-200 mt-1 flex flex-wrap gap-1.5">
                  {pvPreview.pvSan.map((san, idx) => (
                    <button
                      key={idx}
                      onClick={() => setPvPreview({ ...pvPreview, step: idx + 1 })}
                      className={`px-1.5 py-0.5 rounded ${
                        pvPreview.step === idx + 1
                          ? 'bg-amber-400 text-slate-950 font-bold'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {san}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() =>
                    setPvPreview({ ...pvPreview, step: Math.max(0, pvPreview.step - 1) })
                  }
                  className="p-1.5 rounded bg-slate-900 text-slate-200 hover:bg-slate-800"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() =>
                    setPvPreview({
                      ...pvPreview,
                      step: Math.min(pvPreview.pvUci.length, pvPreview.step + 1),
                    })
                  }
                  className="p-1.5 rounded bg-slate-900 text-slate-200 hover:bg-slate-800"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPvPreview(null)}
                  className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                >
                  Back to Game
                </button>
              </div>
            </div>
          )}

          {/* Board Action Bar */}
          <div className="max-w-[600px] mx-auto bg-slate-900 border border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
            {/* Navigation controls */}
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  setPvPreview(null);
                  setViewPly(0);
                }}
                className="p-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300"
                title="Start"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setPvPreview(null);
                  setViewPly((p) => Math.max(0, p - 1));
                }}
                className="p-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300"
                title="Previous move (← Left Arrow)"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono text-slate-400 px-2" title="Use ← and → arrow keys to step moves">
                {viewPly} / {movesUci.length}
              </span>
              <button
                onClick={() => {
                  setPvPreview(null);
                  setViewPly((p) => Math.min(movesUci.length, p + 1));
                }}
                className="p-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300"
                title="Next move (→ Right Arrow)"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setPvPreview(null);
                  setViewPly(movesUci.length);
                }}
                className="p-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300"
                title="Latest move"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>

            {/* Training controls */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {feedbackMode !== 'review' && (
                <>
                  {feedbackMode === 'coach' && (
                    <button
                      onClick={handleHint}
                      disabled={engineThinking || analyzingMove || !isAtLatest}
                      title="Toggle hint (Shortcut: H)"
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold disabled:opacity-40"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      {hintComparison || hintArrow ? 'Hide Hint (H)' : 'Hint (H)'}
                    </button>
                  )}
                  <button
                    onClick={handleRetryLastUserMove}
                    disabled={movesUci.length === 0 || engineThinking}
                    title="Retry / undo move (Shortcut: R)"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry (R)
                  </button>
                  {variantNav.next && (
                    <button
                      onClick={handleNextVariant}
                      disabled={engineThinking}
                      title={`Switch to next variant: ${variantNav.next.label} (Shortcut: V)`}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/40 text-xs font-semibold disabled:opacity-40"
                    >
                      <span>Next Variant (V)</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => finishAndReviewGame()}
                    disabled={movesUci.length === 0 || reviewingGame}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold disabled:opacity-40"
                  >
                    {reviewingGame ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Flag className="w-3.5 h-3.5" />
                    )}
                    Finish & Review
                  </button>
                </>
              )}

              {feedbackMode === 'review' && mistakePlies.length > 0 && (
                <>
                  <button
                    onClick={() => jumpMistake(-1)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold"
                  >
                    ← Prev Mistake
                  </button>
                  <button
                    onClick={() => jumpMistake(1)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold"
                  >
                    Next Mistake →
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Coach / Review / Move List Panel */}
        <div className="lg:col-span-5 space-y-3">
          {/* Status / Thinking indicator */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-200">
              <div className="flex items-center gap-2 min-w-0">
                {engineThinking || analyzingMove || reviewingGame ? (
                  <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>
                  {reviewingGame
                    ? 'Stockfish is analyzing all moves of your game...'
                    : engineThinking
                      ? 'Stockfish is thinking...'
                      : analyzingMove
                        ? 'Evaluating your move with Stockfish...'
                        : statusMessage || 'Make your move on the board.'}
                </span>
              </div>

              {feedbackMode !== 'test' && viewPly > 0 && !activeEval && movesUci[viewPly - 1] && (
                <WhyMoveButton
                  fenBefore={fens[viewPly - 1]}
                  moveUci={movesUci[viewPly - 1]}
                  moveSan={sans[viewPly - 1] ?? movesUci[viewPly - 1]}
                  bookComment={
                    opening && opening.moves[viewPly - 1]?.uci === movesUci[viewPly - 1]
                      ? opening.moves[viewPly - 1].comment
                      : undefined
                  }
                />
              )}
            </div>

            {/* Drill progress bar */}
            {mode === 'drill' && opening && feedbackMode !== 'review' && (
              <div className="mt-3 pt-3 border-t border-slate-800">
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Opening Book Progress</span>
                  <span>
                    {Math.min(movesUci.length, opening.moves.length)} / {opening.moves.length} plies
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, (movesUci.length / opening.moves.length) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Rich 4-Move Hint Comparison Card */}
          {hintComparison && feedbackMode !== 'test' && (
            <HintCard
              hint={hintComparison}
              onClose={() => {
                setHintComparison(null);
                setHintArrow(null);
              }}
              onPreviewLine={(payload) =>
                setPvPreview({
                  kind: payload.kind,
                  label: payload.label,
                  baseFen: payload.baseFen,
                  pvUci: payload.pvUci,
                  pvSan: payload.pvSan,
                  step: 1,
                })
              }
            />
          )}

          {/* Drill Completed Banner */}
          {drillCompleted && opening && (
            <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  {activeVariation?.isBlindRetest
                    ? activeVariation.hadMistake
                      ? 'Variation Retest Finished (Needed Retry)'
                      : 'Blind Retest Passed!'
                    : 'Opening Line Completed!'}
                </div>
                {perfectRunAchieved && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/40">
                    ★ Perfect Run!
                  </span>
                )}
              </div>
              {activeVariation?.resultRecorded && (
                <div
                  className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border ${
                    activeVariation.resultRecorded.passed
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  }`}
                >
                  Spaced Retest Scheduled: {activeVariation.resultRecorded.nextReviewLabel} (Streak:{' '}
                  {activeVariation.variation.repetitions})
                </div>
              )}
              <p className="text-xs text-slate-300">
                You reached the end of the curated {opening.name} ({opening.variation}) line.
                {!activeVariation
                  ? ' Add opponent variations below to expand your repertoire, or keep playing vs Stockfish!'
                  : ' Now test another variation below or continue the middlegame against Stockfish!'}
              </p>
              <div className="flex flex-wrap gap-2">
                {variantNav.next && (
                  <button
                    onClick={handleNextVariant}
                    title={`Move to next variant: ${variantNav.next.label} (Shortcut: V)`}
                    className="w-full py-2 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
                  >
                    <span>Next Variant: {variantNav.next.label} (V)</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                )}
                <button
                  onClick={() => {
                    setDrillCompleted(false);
                    setMode('play');
                    setStayInBook(false);
                    const chess = new Chess(liveFen);
                    if (chess.turn() !== playerColor && !chess.isGameOver()) {
                      void triggerOpponentReply(
                        movesUci,
                        liveFen,
                        'play',
                        opening,
                        opponentPresetId,
                        false,
                        sessionNonceRef.current,
                      );
                    } else {
                      setStatusMessage('Now playing live vs Stockfish! Your turn.');
                    }
                  }}
                  className="flex-1 py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-4 h-4" />
                  Continue vs Stockfish
                </button>
                <button
                  onClick={() =>
                    activeVariation
                      ? launchVariationSession(activeVariation.variation, {
                          blindRetest: activeVariation.isBlindRetest,
                          surprise: activeVariation.surprise,
                        })
                      : launchConfig && startNewSession(launchConfig)
                  }
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs"
                >
                  Drill Again
                </button>
              </div>
            </div>
          )}

          {/* Drill Deviation Banner */}
          {drillDeviationMsg && (
            <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-200">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{drillDeviationMsg}</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleRetryLastUserMove}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs"
                >
                  Retry Book Move
                </button>
                <button
                  onClick={handleContinueAfterMistake}
                  className="py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs"
                >
                  Keep Playing vs Stockfish
                </button>
              </div>
            </div>
          )}

          {/* Review Summary Card */}
          {feedbackMode === 'review' && reviewMeta && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-slate-950 rounded-lg p-2.5 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">Opening Acc</div>
                  <div className="text-lg font-bold text-emerald-400">
                    {reviewMeta.openingAccuracy !== undefined ? `${reviewMeta.openingAccuracy}%` : '—'}
                  </div>
                </div>
                <div className="bg-slate-950 rounded-lg p-2.5 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">Opening Elo</div>
                  <div className="text-lg font-bold text-sky-400">
                    {reviewMeta.estimatedOpeningElo ?? '—'}
                  </div>
                </div>
                <div className="bg-slate-950 rounded-lg p-2.5 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">
                    {reviewMeta.sparringEloDelta !== undefined ? 'Sparring Elo' : 'Mistakes'}
                  </div>
                  <div className="text-lg font-bold text-amber-300">
                    {reviewMeta.sparringEloDelta !== undefined
                      ? `${reviewMeta.sparringEloDelta >= 0 ? '+' : ''}${reviewMeta.sparringEloDelta}`
                      : mistakePlies.length}
                  </div>
                </div>
              </div>

              <EvalChart
                evaluations={evalList}
                activePly={viewPly}
                onSelectPly={(p) => {
                  setPvPreview(null);
                  setViewPly(p);
                }}
              />
            </div>
          )}

          {/* Live Move Coaching Card (Visible in Coach & Review Modes) */}
          {feedbackMode !== 'test' && activeEval && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-base font-bold text-white">
                    {Math.ceil(activeEval.ply / 2)}.{activeEval.playerColor === 'b' ? '..' : ''}{' '}
                    {activeEval.playedMoveSan}
                  </span>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full border capitalize ${
                      CLASSIFICATION_PILL[activeEval.classification]
                    }`}
                  >
                    {activeEval.classification}
                  </span>
                  <WhyMoveButton
                    fenBefore={activeEval.fenBefore}
                    moveUci={activeEval.playedMoveUci}
                    moveSan={activeEval.playedMoveSan}
                    pvSan={[activeEval.playedMoveSan, ...activeEval.refutationPvSan.slice(0, 4)]}
                    bookComment={activeEval.bookComment}
                    initialRationale={activeEval.playedMoveWhy}
                    label="Why?"
                  />
                </div>
                <span className="text-xs font-mono text-slate-400 shrink-0">
                  {formatEvalLabel(activeEval.evalBeforeCpWhite, activeEval.mateBeforeWhite)} →{' '}
                  <strong className="text-slate-100">
                    {formatEvalLabel(activeEval.evalAfterCpWhite, activeEval.mateAfterWhite)}
                  </strong>
                </span>
              </div>

              <p className="text-xs text-slate-200 leading-relaxed">{activeEval.explanation}</p>

              {/* Refutation & Best Line Buttons */}
              {(activeEval.classification === 'inaccuracy' ||
                activeEval.classification === 'mistake' ||
                activeEval.classification === 'blunder') && (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap gap-2">
                    {activeEval.refutationPvUci.length > 0 && (
                      <button
                        onClick={() => openPvPreview('refutation', activeEval)}
                        title="Toggle refutation line (Shortcut: W)"
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Show Refutation (W)
                      </button>
                    )}
                    {activeEval.bestPvUci.length > 0 && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openPvPreview('best', activeEval)}
                          title="Toggle best line on board (Shortcut: B)"
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Show Best ({activeEval.bestMoveSan}) (B)
                        </button>
                        <WhyMoveButton
                          fenBefore={activeEval.fenBefore}
                          moveUci={activeEval.bestMoveUci}
                          moveSan={activeEval.bestMoveSan}
                          pvSan={activeEval.bestPvSan}
                          initialRationale={activeEval.bestMoveWhy}
                          label={`Why ${activeEval.bestMoveSan}?`}
                        />
                      </div>
                    )}
                    {activeEval.savedMistakeId ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 text-emerald-300 text-xs">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        In Mistake Queue
                      </span>
                    ) : (
                      <button
                        onClick={() => bookmarkInaccuracy(activeEval)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Save to Drill
                      </button>
                    )}
                  </div>

                  {waitingForContinue && (
                    <div className="flex gap-2 pt-1 border-t border-slate-800">
                      <button
                        onClick={handleRetryLastUserMove}
                        className="flex-1 py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                      >
                        Retry Move
                      </button>
                      <button
                        onClick={handleContinueAfterMistake}
                        className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs"
                      >
                        Continue Anyway →
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Top 3 Stockfish Candidate Lines */}
              {activeEval.topLines.length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Stockfish Top Lines (Before Move)
                  </div>
                  {activeEval.topLines.slice(0, 3).map((line) => (
                    <div
                      key={line.multipv}
                      className="flex items-center justify-between gap-2 text-xs font-mono bg-slate-950/80 hover:bg-slate-950 px-2 py-1 rounded border border-slate-800/70"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-emerald-400 font-bold w-11 shrink-0">
                          {formatEvalLabel(line.scoreCpWhite, line.mateWhite)}
                        </span>
                        <span className="text-slate-300 truncate">{line.pvSan.slice(0, 6).join(' ')}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {line.pvUci.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPvPreview({
                                kind: line.multipv === 1 ? 'best' : 'refutation',
                                label: `Stockfish Line #${line.multipv}: ${line.pvSan[0] ?? line.pvUci[0]}`,
                                baseFen: activeEval.fenBefore,
                                pvUci: line.pvUci.slice(0, 8),
                                pvSan: line.pvSan.slice(0, 8),
                                step: 1,
                              })
                            }
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-[10px] font-sans font-semibold transition"
                            title={`Run ${line.pvSan[0] ?? line.pvUci[0]} line on board`}
                          >
                            <Play className="w-2.5 h-2.5" />
                            Run
                          </button>
                        )}
                        {line.pvUci[0] && (
                          <WhyMoveButton
                            fenBefore={activeEval.fenBefore}
                            moveUci={line.pvUci[0]}
                            moveSan={line.pvSan[0] ?? line.pvUci[0]}
                            pvSan={line.pvSan}
                            compact
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Move List */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Moves</span>
              {launchConfig && (
                <button
                  onClick={() => startNewSession(launchConfig)}
                  className="text-xs text-slate-400 hover:text-emerald-400 transition"
                >
                  Restart Session
                </button>
              )}
            </div>
            {sans.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 text-center">No moves yet — make your opening move!</p>
            ) : (
              <div className="grid grid-cols-2 gap-1 max-h-56 overflow-y-auto pr-1 text-xs font-mono">
                {Array.from({ length: Math.ceil(sans.length / 2) }).map((_, moveNum) => {
                  const wPly = moveNum * 2 + 1;
                  const bPly = moveNum * 2 + 2;
                  const wEv = evaluations[wPly];
                  const bEv = evaluations[bPly];

                  const dotFor = (ev?: MoveEvaluation) => {
                    if (!ev || feedbackMode === 'test') return null;
                    if (ev.classification === 'blunder') return <span className="text-rose-400 font-bold ml-1">??</span>;
                    if (ev.classification === 'mistake') return <span className="text-orange-400 font-bold ml-1">?</span>;
                    if (ev.classification === 'inaccuracy') return <span className="text-yellow-300 font-bold ml-1">?!</span>;
                    if (ev.classification === 'book') return <span className="text-amber-400 ml-1">📖</span>;
                    return null;
                  };

                  return (
                    <React.Fragment key={moveNum}>
                      <button
                        onClick={() => {
                          setPvPreview(null);
                          setViewPly(wPly);
                        }}
                        className={`flex items-center px-2 py-1 rounded text-left transition ${
                          viewPly === wPly
                            ? 'bg-emerald-500/25 text-white ring-1 ring-emerald-500/50'
                            : 'hover:bg-slate-800 text-slate-300'
                        }`}
                      >
                        <span className="text-slate-500 w-6">{moveNum + 1}.</span>
                        <span>{sans[wPly - 1]}</span>
                        {dotFor(wEv)}
                      </button>
                      {sans[bPly - 1] ? (
                        <button
                          onClick={() => {
                            setPvPreview(null);
                            setViewPly(bPly);
                          }}
                          className={`flex items-center px-2 py-1 rounded text-left transition ${
                            viewPly === bPly
                              ? 'bg-emerald-500/25 text-white ring-1 ring-emerald-500/50'
                              : 'hover:bg-slate-800 text-slate-300'
                          }`}
                        >
                          <span>{sans[bPly - 1]}</span>
                          {dotFor(bEv)}
                        </button>
                      ) : (
                        <div />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>

          {/* Opening Variations & Spaced Retest Panel (Coach Mode & Retest Mode) */}
          {feedbackMode !== 'review' && (
            <RepertoireVariationsPanel
              opening={opening}
              parentOpeningId={parentOpeningId}
              playerColor={playerColor}
              movesUci={movesUci}
              mainLineAccurateCount={mainLineStats.accurateCount}
              mainLineMastered={mainLineStats.mastered}
              activeVariationId={activeVariation?.variation.id ?? null}
              retestIntervalChoice={retestIntervalChoice}
              onChangeRetestInterval={setRetestIntervalChoice}
              startVariationAtBranch={startVariationAtBranch}
              onChangeStartAtBranch={setStartVariationAtBranch}
              refreshSignal={repertoireRefreshSignal}
              onLaunchVariation={launchVariationSession}
              onSavedVariationsChange={setSavedSiblingVariations}
              onRepertoireChanged={() => {
                setRepertoireRefreshSignal((n) => n + 1);
                onRepertoireChanged?.();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
