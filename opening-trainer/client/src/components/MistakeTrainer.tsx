import React, { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Brain,
  CheckCircle2,
  XCircle,
  Lightbulb,
  Trash2,
  Play,
  RotateCcw,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Flame,
  MessageSquareWarning,
  Compass,
  Loader2,
} from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { WhyMoveButton } from './WhyMoveButton';
import { HintCard } from './HintCard';
import { MistakeMoveChat, renderInlineMarkdown } from './MistakeMoveChat';
import { buildWhyBadTextHint } from '../utils/whyBadHint';
import { api } from '../api/client';
import type { BoardArrow, DrillStreakStats, HintComparison, MistakeCard } from '../types';

interface MistakeTrainerProps {
  onDataChanged: () => void;
  focusMistake?: { id: string; nonce: number } | null;
  onMistakeSolved?: (mistakeId: string) => void;
}

export const MistakeTrainer: React.FC<MistakeTrainerProps> = ({
  onDataChanged,
  focusMistake,
  onMistakeSolved,
}) => {
  const [cards, setCards] = useState<MistakeCard[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [masteredCount, setMasteredCount] = useState(0);
  const [streaks, setStreaks] = useState<DrillStreakStats>({
    noHintCurrent: 0,
    noHintBest: 0,
    withHintCurrent: 0,
    withHintBest: 0,
  });
  const [loading, setLoading] = useState(true);

  const [sourceFilter, setSourceFilter] = useState<'all' | 'local' | 'chesscom'>('all');
  const [colorFilter, setColorFilter] = useState<'all' | 'w' | 'b'>('all');
  const [queueFilter, setQueueFilter] = useState<'all' | 'new' | 'reviews_due' | 'almost_mastered'>('all');
  const [hideOldMistake, setHideOldMistake] = useState(true);

  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [usedCue, setUsedCue] = useState(false);
  const [usedHint, setUsedHint] = useState(false);
  const [usedBest, setUsedBest] = useState(false);
  const [passedCardIdsInSession, setPassedCardIdsInSession] = useState<Record<string, boolean>>({});
  const [showTextHint, setShowTextHint] = useState(false);
  const [showPositionalCue, setShowPositionalCue] = useState(false);
  const [loadingCoachClue, setLoadingCoachClue] = useState(false);
  const [coachClueError, setCoachClueError] = useState<string | null>(null);
  const [showPlayedArrow, setShowPlayedArrow] = useState(false);
  const [hintArrow, setHintArrow] = useState<BoardArrow | null>(null);
  const [hintComparison, setHintComparison] = useState<HintComparison | null>(null);
  const [loadingHint, setLoadingHint] = useState(false);
  const [attemptResult, setAttemptResult] = useState<{
    passed: boolean;
    feedback: string;
    attemptedUci: string;
    attemptedSan: string;
    updatedCard: MistakeCard;
  } | null>(null);

  const [refutationStep, setRefutationStep] = useState<number | null>(null);
  const [linePreview, setLinePreview] = useState<{
    label: string;
    baseFen: string;
    pvUci: string[];
    pvSan: string[];
    kind: 'best' | 'refutation';
    step: number;
  } | null>(null);

  const orderMistakeQueue = (list: MistakeCard[], moveIdToBottom?: string): MistakeCard[] => {
    const now = Date.now();
    const neverTried: MistakeCard[] = [];
    const dueRetried: MistakeCard[] = [];
    const done: MistakeCard[] = [];
    let pushedToVeryEnd: MistakeCard | null = null;

    for (const c of list) {
      const isDue = new Date(c.nextReviewAt).getTime() <= now;
      if (moveIdToBottom && c.id === moveIdToBottom && !isDue) {
        pushedToVeryEnd = c;
      } else if (isDue && c.timesSeen === 0) {
        neverTried.push(c);
      } else if (isDue) {
        dueRetried.push(c);
      } else {
        done.push(c);
      }
    }

    if (pushedToVeryEnd) done.push(pushedToVeryEnd);
    return [...neverTried, ...dueRetried, ...done];
  };

  const fetchCards = async () => {
    setLoading(true);
    try {
      const data = await api.getMistakes({ source: sourceFilter, color: colorFilter });
      const ordered = orderMistakeQueue(data.mistakes);
      setCards(ordered);
      setDueCount(data.dueCount);
      setMasteredCount(data.masteredCount);
      if (data.streaks) setStreaks(data.streaks);

      if (ordered.length > 0) {
        const currentStillExists = ordered.some((c) => c.id === activeCardId);
        if (!currentStillExists) {
          setActiveCardId(ordered[0].id);
        }
      } else {
        setActiveCardId(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceFilter, colorFilter]);

  // Focus a specific mistake card when launched from Coach Fix Queue or Coach Tab
  useEffect(() => {
    if (!focusMistake?.id) return;
    if (sourceFilter !== 'all') setSourceFilter('all');
    if (colorFilter !== 'all') setColorFilter('all');
    if (queueFilter !== 'all') setQueueFilter('all');
    setActiveCardId(focusMistake.id);
    setAttemptResult(null);
    setHintArrow(null);
    setHintComparison(null);
    setShowTextHint(false);
    setShowPositionalCue(false);
    setShowPlayedArrow(false);
    setUsedCue(false);
    setUsedHint(false);
    setUsedBest(false);
    setRefutationStep(null);
    setLinePreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMistake]);

  const queueCounts = useMemo(() => {
    const now = Date.now();
    let newCount = 0;
    let reviewsDueCount = 0;
    let almostMasteredCount = 0;
    for (const c of cards) {
      const isDue = new Date(c.nextReviewAt).getTime() <= now;
      if (!isDue) continue;
      if (c.timesSeen === 0) newCount += 1;
      if (c.repetitions >= 1 && c.repetitions < 3) reviewsDueCount += 1;
      if (c.repetitions === 2) almostMasteredCount += 1;
    }
    return { newCount, reviewsDueCount, almostMasteredCount };
  }, [cards]);

  const filterCardsForQueue = (
    list: MistakeCard[],
    filter: 'all' | 'new' | 'reviews_due' | 'almost_mastered',
  ): MistakeCard[] => {
    const now = Date.now();
    if (filter === 'all') return list;
    if (filter === 'new') {
      return list.filter((c) => c.timesSeen === 0 && new Date(c.nextReviewAt).getTime() <= now);
    }
    if (filter === 'reviews_due') {
      return list
        .filter(
          (c) => c.repetitions >= 1 && c.repetitions < 3 && new Date(c.nextReviewAt).getTime() <= now,
        )
        .sort((a, b) => b.repetitions - a.repetitions);
    }
    return list.filter((c) => c.repetitions === 2 && new Date(c.nextReviewAt).getTime() <= now);
  };

  const visibleCards = useMemo(
    () => filterCardsForQueue(cards, queueFilter),
    [cards, queueFilter],
  );

  const activeCard = useMemo(
    () => cards.find((c) => c.id === activeCardId) ?? visibleCards[0] ?? cards[0] ?? null,
    [cards, visibleCards, activeCardId],
  );

  const handleChangeQueueFilter = (next: 'all' | 'new' | 'reviews_due' | 'almost_mastered') => {
    setQueueFilter(next);
    const filtered = filterCardsForQueue(cards, next);
    if (filtered.length > 0) {
      setActiveCardId(filtered[0].id);
      resetCurrentDrill();
    }
  };

  const whyBadHint = useMemo(
    () => (activeCard ? buildWhyBadTextHint(activeCard) : null),
    [activeCard],
  );

  const resetCurrentDrill = () => {
    setAttemptResult(null);
    setShowTextHint(false);
    setShowPositionalCue(false);
    setCoachClueError(null);
    setShowPlayedArrow(false);
    setHintArrow(null);
    setHintComparison(null);
    setUsedCue(false);
    setUsedHint(false);
    setUsedBest(false);
    setRefutationStep(null);
    setLinePreview(null);
  };

  const selectCard = (id: string) => {
    if (activeCard && activeCard.id !== id) {
      setCards((prev) => orderMistakeQueue(prev, activeCard.id));
    }
    setActiveCardId(id);
    resetCurrentDrill();
  };

  const refutationFens = useMemo(() => {
    if (!activeCard) return [];
    const chess = new Chess(activeCard.fen);
    try {
      chess.move({
        from: activeCard.playedMoveUci.slice(0, 2),
        to: activeCard.playedMoveUci.slice(2, 4),
        promotion: activeCard.playedMoveUci.length >= 5 ? activeCard.playedMoveUci[4] : undefined,
      });
    } catch {
      return [activeCard.fen];
    }
    const list = [chess.fen()];
    for (const uci of activeCard.refutationPvUci) {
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
  }, [activeCard]);

  const linePreviewFens = useMemo(() => {
    if (!linePreview) return [];
    const chess = new Chess(linePreview.baseFen);
    const list = [chess.fen()];
    for (const uci of linePreview.pvUci) {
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
  }, [linePreview]);

  const ensureCoachPositionalClue = async (card: MistakeCard, force = false) => {
    if (!force && card.coachPositionalClue && card.coachPositionalClue.trim().length > 0) return;
    if (loadingCoachClue) return;
    setLoadingCoachClue(true);
    setCoachClueError(null);
    try {
      const res = await api.getMistakeCoachClue(card.id, force);
      setCards((prev) => prev.map((c) => (c.id === res.mistake.id ? res.mistake : c)));
    } catch (err) {
      setCoachClueError(err instanceof Error ? err.message : 'Could not fetch Coach clue');
    } finally {
      setLoadingCoachClue(false);
    }
  };

  const handleTogglePositionalCue = () => {
    if (!activeCard) return;
    setShowPositionalCue((prev) => {
      const next = !prev;
      if (next) {
        if (!attemptResult) {
          setUsedCue(true);
          setStreaks((s) => ({ ...s, noHintCurrent: 0 }));
          void api
            .recordMistakeStreakEvent('used_cue')
            .then((res) => setStreaks(res.streaks))
            .catch(() => {});
        }
        if (!activeCard.coachPositionalClue) {
          void ensureCoachPositionalClue(activeCard);
        }
      }
      return next;
    });
  };

  const handleToggleHint = async () => {
    if (!activeCard || loadingHint) return;
    if (hintComparison || hintArrow) {
      setHintComparison(null);
      setHintArrow(null);
      setLinePreview(null);
      return;
    }
    setUsedHint(true);
    if (!attemptResult) {
      setStreaks((prev) => ({ ...prev, noHintCurrent: 0, withHintCurrent: 0 }));
      void api
        .recordMistakeStreakEvent('used_hint')
        .then((res) => setStreaks(res.streaks))
        .catch(() => {});
    }
    setHintArrow({
      from: activeCard.bestMoveUci.slice(0, 2),
      to: activeCard.bestMoveUci.slice(2, 4),
      color: 'hint',
    });
    setLoadingHint(true);
    try {
      const { hint } = await api.getHint({ fen: activeCard.fen, depth: 13 });
      setHintComparison(hint);
    } catch {
      // fallback arrow already shown
    } finally {
      setLoadingHint(false);
    }
  };

  const handleToggleBestLine = () => {
    if (!activeCard || (!activeCard.bestPvUci.length && !activeCard.bestMoveUci)) return;
    setRefutationStep(null);
    const isOpening = linePreview?.kind !== 'best';
    if (isOpening && !attemptResult) {
      // Showing the best line before attempting resets BOTH streaks
      setUsedBest(true);
      setStreaks((prev) => ({ ...prev, noHintCurrent: 0, withHintCurrent: 0 }));
      void api
        .recordMistakeStreakEvent('used_best')
        .then((res) => setStreaks(res.streaks))
        .catch(() => {});
    }
    setLinePreview((prev) => {
      if (prev?.kind === 'best') return null;
      const pvUci =
        activeCard.bestPvUci.length > 0 ? activeCard.bestPvUci : [activeCard.bestMoveUci];
      const pvSan =
        activeCard.bestPvSan.length > 0 ? activeCard.bestPvSan : [activeCard.bestMoveSan];
      return {
        label: `Best Line: ${activeCard.bestMoveSan}`,
        baseFen: activeCard.fen,
        pvUci,
        pvSan,
        kind: 'best',
        step: 1,
      };
    });
  };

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

      const key = e.key.toLowerCase();
      if (key === 'h' && activeCard && !attemptResult) {
        e.preventDefault();
        void handleToggleHint();
        return;
      }
      if (key === 's' && activeCard) {
        e.preventDefault();
        handleTogglePositionalCue();
        return;
      }
      if (key === 'p' && activeCard) {
        e.preventDefault();
        setShowPlayedArrow((prev) => {
          const next = !prev;
          setShowTextHint(next);
          return next;
        });
        return;
      }
      if (key === 'r' && activeCard) {
        e.preventDefault();
        resetCurrentDrill();
        return;
      }
      if (key === 'n' && activeCard) {
        e.preventDefault();
        handleNextCard();
        return;
      }
      if (key === 'w' && activeCard && activeCard.refutationPvUci.length > 0) {
        e.preventDefault();
        setLinePreview(null);
        setRefutationStep((prev) =>
          prev !== null ? null : refutationFens.length > 1 ? 1 : 0,
        );
        return;
      }
      if (key === 'b' && activeCard && (activeCard.bestPvUci.length > 0 || activeCard.bestMoveUci)) {
        e.preventDefault();
        handleToggleBestLine();
        return;
      }

      if (linePreview) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setLinePreview((p) => (p ? { ...p, step: Math.max(0, p.step - 1) } : null));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setLinePreview((p) =>
            p ? { ...p, step: Math.min(p.pvUci.length, p.step + 1) } : null,
          );
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setLinePreview(null);
        }
      } else if (refutationStep !== null) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setRefutationStep((s) => Math.max(0, (s ?? 0) - 1));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setRefutationStep((s) =>
            Math.min(Math.max(0, refutationFens.length - 1), (s ?? 0) + 1),
          );
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setRefutationStep(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, activeCard, attemptResult, hintComparison, hintArrow, loadingHint, linePreview, refutationStep, refutationFens.length]);

  const displayedFen = useMemo(() => {
    if (!activeCard) return new Chess().fen();
    if (linePreview && linePreviewFens[linePreview.step]) {
      return linePreviewFens[linePreview.step];
    }
    if (refutationStep !== null && refutationFens[refutationStep]) {
      return refutationFens[refutationStep];
    }
    if (attemptResult) {
      const chess = new Chess(activeCard.fen);
      try {
        chess.move({
          from: attemptResult.attemptedUci.slice(0, 2),
          to: attemptResult.attemptedUci.slice(2, 4),
          promotion:
            attemptResult.attemptedUci.length >= 5 ? attemptResult.attemptedUci[4] : undefined,
        });
        return chess.fen();
      } catch {
        return activeCard.fen;
      }
    }
    return activeCard.fen;
  }, [activeCard, attemptResult, refutationStep, refutationFens, linePreview, linePreviewFens]);

  const lastMoveHighlight = useMemo(() => {
    if (!activeCard) return null;
    if (linePreview && linePreview.step > 0) {
      const uci = linePreview.pvUci[linePreview.step - 1];
      return uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null;
    }
    if (refutationStep !== null) {
      const uci =
        refutationStep === 0
          ? activeCard.playedMoveUci
          : activeCard.refutationPvUci[refutationStep - 1];
      return uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null;
    }
    if (attemptResult) {
      const uci = attemptResult.attemptedUci;
      return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
    }
    if (activeCard.lastOpponentMoveUci && activeCard.lastOpponentMoveUci.length >= 4) {
      return {
        from: activeCard.lastOpponentMoveUci.slice(0, 2),
        to: activeCard.lastOpponentMoveUci.slice(2, 4),
      };
    }
    return null;
  }, [activeCard, linePreview, refutationStep, attemptResult]);

  const arrows = useMemo<BoardArrow[]>(() => {
    if (!activeCard) return [];
    if (linePreview) {
      const nextUci = linePreview.pvUci[linePreview.step];
      return nextUci
        ? [{ from: nextUci.slice(0, 2), to: nextUci.slice(2, 4), color: linePreview.kind }]
        : [];
    }
    if (refutationStep !== null) {
      const list: BoardArrow[] = [];
      if (refutationStep === 0 && activeCard.playedMoveUci) {
        list.push({
          from: activeCard.playedMoveUci.slice(0, 2),
          to: activeCard.playedMoveUci.slice(2, 4),
          color: 'played',
        });
      }
      const nextUci = activeCard.refutationPvUci[refutationStep];
      if (nextUci) {
        list.push({ from: nextUci.slice(0, 2), to: nextUci.slice(2, 4), color: 'refutation' });
      }
      return list;
    }
    const list: BoardArrow[] = [];
    if (showPlayedArrow && activeCard.playedMoveUci) {
      list.push({
        from: activeCard.playedMoveUci.slice(0, 2),
        to: activeCard.playedMoveUci.slice(2, 4),
        color: 'played',
      });
    }
    if (hintArrow) list.push(hintArrow);
    if (attemptResult) {
      list.push({
        from: activeCard.bestMoveUci.slice(0, 2),
        to: activeCard.bestMoveUci.slice(2, 4),
        color: 'best',
      });
      if (!attemptResult.passed) {
        const alreadyShown = list.some(
          (a) =>
            a.color === 'played' &&
            a.from === attemptResult.attemptedUci.slice(0, 2) &&
            a.to === attemptResult.attemptedUci.slice(2, 4),
        );
        if (!alreadyShown) {
          list.push({
            from: attemptResult.attemptedUci.slice(0, 2),
            to: attemptResult.attemptedUci.slice(2, 4),
            color: 'played',
          });
        }
      }
    }
    return list;
  }, [activeCard, showPlayedArrow, hintArrow, attemptResult, refutationStep, linePreview]);

  const handleMove = async (from: string, to: string, promotion?: string) => {
    if (!activeCard || attemptResult || refutationStep !== null) return;
    const moveUci = `${from}${to}${promotion ?? ''}`;
    try {
      const alreadyPassedHere = Boolean(passedCardIdsInSession[activeCard.id]);
      const res = await api.attemptMistake(
        activeCard.id,
        moveUci,
        usedCue,
        usedHint,
        usedBest,
        !alreadyPassedHere,
      );
      setAttemptResult({
        passed: res.passed,
        feedback: res.feedback,
        attemptedUci: moveUci,
        attemptedSan: res.attemptedSan,
        updatedCard: res.mistake,
      });
      if (res.streaks) {
        setStreaks(res.streaks);
      }
      if (res.passed && !usedBest) {
        setPassedCardIdsInSession((prev) => ({ ...prev, [activeCard.id]: true }));
      }
      setCards((prev) => {
        const next = prev.map((c) => (c.id === res.mistake.id ? res.mistake : c));
        const now = Date.now();
        setDueCount(next.filter((c) => new Date(c.nextReviewAt).getTime() <= now).length);
        setMasteredCount(next.filter((c) => c.repetitions >= 3).length);
        return next;
      });
      onDataChanged();
      if (res.passed) {
        onMistakeSolved?.(activeCard.id);
      }
    } catch {
      // ignore illegal
    }
  };

  const handleNextCard = () => {
    if (!activeCard) return;
    const reordered = orderMistakeQueue(cards, activeCard.id);
    setCards(reordered);

    const pool = filterCardsForQueue(reordered, queueFilter);
    if (pool.length === 0) {
      resetCurrentDrill();
      return;
    }
    if (pool.length === 1 && pool[0].id === activeCard.id) {
      resetCurrentDrill();
      return;
    }

    const now = Date.now();
    let nextCard: MistakeCard | undefined;
    if (queueFilter === 'all') {
      const nextNeverTried = pool.find(
        (c) => c.id !== activeCard.id && c.timesSeen === 0 && new Date(c.nextReviewAt).getTime() <= now,
      );
      const nextDue = pool.find(
        (c) => c.id !== activeCard.id && new Date(c.nextReviewAt).getTime() <= now,
      );
      nextCard = nextNeverTried ?? nextDue ?? pool.find((c) => c.id !== activeCard.id) ?? pool[0];
    } else {
      const curIdx = pool.findIndex((c) => c.id === activeCard.id);
      nextCard =
        curIdx >= 0
          ? pool[(curIdx + 1) % pool.length]
          : pool.find((c) => c.id !== activeCard.id) ?? pool[0];
    }

    setActiveCardId(nextCard.id);
    resetCurrentDrill();
  };

  const handleDelete = async (id: string) => {
    await api.deleteMistake(id);
    onDataChanged();
    await fetchCards();
  };

  const formatDueLabel = (iso: string) => {
    const diffMs = new Date(iso).getTime() - Date.now();
    if (diffMs <= 0) return 'Due now';
    const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    return `In ${days}d`;
  };

  return (
    <div className="space-y-4">
      {/* Top Stats & Filters */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Due for Drill</div>
            <div className="text-2xl font-bold text-rose-400">{dueCount}</div>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Total Saved</div>
            <div className="text-2xl font-bold text-white">{cards.length}</div>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Mastered (3+)</div>
            <div className="text-2xl font-bold text-emerald-400">{masteredCount}</div>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div
            className="bg-amber-950/35 border border-amber-500/35 rounded-lg px-3 py-1.5"
            title="Consecutive solves WITHOUT Positional Cue (S), Hint (H), or Show Best (B). Resets on S, H, B, or miss."
          >
            <div className="text-[10px] font-bold uppercase text-amber-300 flex items-center gap-1">
              <Flame className="w-3 h-3 text-amber-400" />
              Streak (No Clue)
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-white font-mono">
                {streaks.noHintCurrent}
              </span>
              <span className="text-[10px] text-amber-200/80 font-mono">
                Best: {streaks.noHintBest}
              </span>
            </div>
          </div>
          <div
            className="bg-teal-950/35 border border-teal-500/35 rounded-lg px-3 py-1.5"
            title="Consecutive solves with Positional Cue (S) allowed. Resets if Hint (H) or Show Best (B) is used, or on miss."
          >
            <div className="text-[10px] font-bold uppercase text-teal-300 flex items-center gap-1">
              <Compass className="w-3 h-3 text-teal-400" />
              Streak (With S Clue)
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-white font-mono">
                {streaks.withHintCurrent}
              </span>
              <span className="text-[10px] text-teal-200/80 font-mono">
                Best: {streaks.withHintBest}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
            {(
              [
                { id: 'all', label: 'All Sources' },
                { id: 'chesscom', label: 'Chess.com Games' },
                { id: 'local', label: 'Local Training' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                onClick={() => setSourceFilter(s.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  sourceFilter === s.id
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <select
            value={colorFilter}
            onChange={(e) => setColorFilter(e.target.value as 'all' | 'w' | 'b')}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="all">White & Black</option>
            <option value="w">White Mistakes</option>
            <option value="b">Black Mistakes</option>
          </select>

          <label className="flex items-center gap-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={hideOldMistake}
              onChange={(e) => setHideOldMistake(e.target.checked)}
              className="accent-emerald-500"
            />
            Hard mode (hide blunder)
          </label>
        </div>

        {/* Queue Focus Filter Pills */}
        <div className="w-full pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            Queue:
          </span>
          {(
            [
              { id: 'all', label: `All (${cards.length})`, activeCls: 'bg-emerald-500 text-slate-950 border-emerald-400' },
              { id: 'new', label: `New (${queueCounts.newCount})`, activeCls: 'bg-amber-400 text-slate-950 border-amber-300' },
              {
                id: 'reviews_due',
                label: `Due Reviews 1–2/3 (${queueCounts.reviewsDueCount})`,
                activeCls: 'bg-sky-400 text-slate-950 border-sky-300',
              },
              {
                id: 'almost_mastered',
                label: `Almost Mastered 2/3 (${queueCounts.almostMasteredCount})`,
                activeCls: 'bg-violet-400 text-slate-950 border-violet-300',
              },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => handleChangeQueueFilter(pill.id)}
              className={`px-2.5 py-1 rounded-lg border font-semibold transition ${
                queueFilter === pill.id
                  ? pill.activeCls
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-12 text-slate-400 text-sm">Loading your mistake bank...</div>
      ) : !activeCard ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-3">
          <Brain className="w-10 h-10 text-emerald-400 mx-auto" />
          <h3 className="text-lg font-bold text-white">No Mistakes Saved Yet!</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Play openings against Stockfish or analyze your past Chess.com games — every mistake and blunder is automatically collected here for spaced-repetition drilling.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Active Drill Board */}
          <div className="lg:col-span-7 space-y-3">
            <div className="max-w-[560px] mx-auto">
              <ChessBoard
                fen={displayedFen}
                orientation={activeCard.playerColor}
                interactive={!attemptResult && refutationStep === null && !linePreview}
                allowedColor={activeCard.playerColor}
                lastMove={lastMoveHighlight}
                arrows={arrows}
                badge={
                  refutationStep === 0 && activeCard
                    ? {
                        square: activeCard.playedMoveUci.slice(2, 4),
                        classification: activeCard.classification,
                      }
                    : attemptResult && !linePreview && refutationStep === null
                      ? {
                          square: attemptResult.attemptedUci.slice(2, 4),
                          classification: attemptResult.passed ? 'best' : 'blunder',
                        }
                      : null
                }
                onMove={handleMove}
              />
            </div>

            {linePreview && (
              <div className="max-w-[560px] mx-auto bg-amber-950/50 border border-amber-500/40 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-amber-300">
                    Running {linePreview.label} (Use ← / → keys)
                  </div>
                  <div className="font-mono text-xs text-slate-200 mt-1 flex flex-wrap gap-1.5">
                    {linePreview.pvSan.map((san, idx) => (
                      <button
                        key={idx}
                        onClick={() => setLinePreview({ ...linePreview, step: idx + 1 })}
                        className={`px-1.5 py-0.5 rounded ${
                          linePreview.step === idx + 1
                            ? 'bg-amber-400 text-slate-950 font-bold'
                            : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {san}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() =>
                      setLinePreview({ ...linePreview, step: Math.max(0, linePreview.step - 1) })
                    }
                    className="p-1.5 rounded bg-slate-900 text-white"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() =>
                      setLinePreview({
                        ...linePreview,
                        step: Math.min(linePreview.pvUci.length, linePreview.step + 1),
                      })
                    }
                    className="p-1.5 rounded bg-slate-900 text-white"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setLinePreview(null)}
                    className="px-2.5 py-1 rounded bg-slate-800 text-xs text-white font-semibold"
                  >
                    Back to Puzzle
                  </button>
                </div>
              </div>
            )}

            {refutationStep !== null && (
              <div className="max-w-[560px] mx-auto bg-amber-950/50 border border-amber-500/40 rounded-xl p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-amber-300">
                    Why {activeCard.playedMoveSan} fails (Use ← / → keys to step)
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setRefutationStep((s) => Math.max(0, (s ?? 0) - 1))}
                      className="p-1.5 rounded bg-slate-900 text-white hover:bg-slate-800"
                      title="Previous move (←)"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() =>
                        setRefutationStep((s) =>
                          Math.min(Math.max(0, refutationFens.length - 1), (s ?? 0) + 1),
                        )
                      }
                      className="p-1.5 rounded bg-slate-900 text-white hover:bg-slate-800"
                      title="Next move (→)"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setRefutationStep(null)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-white font-semibold"
                    >
                      Back to Puzzle
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">{activeCard.explanation}</p>
                <div className="font-mono text-xs text-slate-200 flex flex-wrap gap-1.5">
                  <button
                    onClick={() => setRefutationStep(0)}
                    className={`px-1.5 py-0.5 rounded ${
                      refutationStep === 0
                        ? 'bg-rose-500 text-white font-bold'
                        : 'bg-slate-900 text-rose-300 hover:bg-slate-800'
                    }`}
                  >
                    {activeCard.playedMoveSan}??
                  </button>
                  {activeCard.refutationPvSan.slice(0, 6).map((san, idx) => (
                    <button
                      key={idx}
                      onClick={() => setRefutationStep(idx + 1)}
                      className={`px-1.5 py-0.5 rounded ${
                        refutationStep === idx + 1
                          ? 'bg-amber-400 text-slate-950 font-bold'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {san}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Drill Prompt + Mistake Queue */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                        activeCard.source === 'chesscom'
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                          : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                      }`}
                    >
                      {activeCard.source === 'chesscom' ? 'Chess.com Game' : 'Local Session'}
                    </span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30">
                      {activeCard.classification}
                    </span>
                    <span className="text-xs text-slate-400">
                      {activeCard.playerColor === 'w' ? '♔ White to move' : '♚ Black to move'}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-white mt-1.5">{activeCard.openingName}</h3>
                  {activeCard.sourceOpponent && (
                    <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                      <span>
                        vs {activeCard.sourceOpponent} ({activeCard.sourceOpponentElo})
                      </span>
                      {activeCard.sourceGameUrl && (
                        <a
                          href={activeCard.sourceGameUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-400 inline-flex items-center gap-0.5 hover:underline"
                        >
                          Game <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div
                    className="text-[10px] text-slate-400 flex items-center gap-1 justify-end"
                    title="Consecutive clean passes on this specific card (3 = Mastered)"
                  >
                    <Flame className="w-3 h-3 text-amber-400" />
                    Card Mastery: {activeCard.repetitions} / 3
                  </div>
                  <div className="text-[11px] font-mono text-emerald-400 mt-0.5">
                    {formatDueLabel(activeCard.nextReviewAt)}
                  </div>
                </div>
              </div>

              {!attemptResult ? (
                <div className="space-y-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-slate-200 space-y-1">
                    {activeCard.lastOpponentMoveSan && (
                      <div className="text-[11px] text-amber-300 font-medium">
                        Opponent just played{' '}
                        <span className="font-mono font-bold text-amber-200">
                          {activeCard.lastOpponentMoveSan}
                        </span>{' '}
                        (highlighted on board).
                      </div>
                    )}
                    {showPlayedArrow || !hideOldMistake ? (
                      <span>
                        Previously you played{' '}
                        <strong className="text-rose-400 font-mono">{activeCard.playedMoveSan}</strong>{' '}
                        (-{(activeCard.evalDropCp / 100).toFixed(1)} swing). Find a stronger move!
                      </span>
                    ) : (
                      <span>
                        Find a sound move for {activeCard.playerColor === 'w' ? 'White' : 'Black'} in this position.{' '}
                        <span className="text-slate-400">
                          (Press S for positional cue, P to reveal your previous move)
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={handleTogglePositionalCue}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                        showPositionalCue
                          ? 'bg-teal-400 text-slate-950 border-teal-300'
                          : 'bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border-teal-500/35'
                      }`}
                      title="Toggle Coach Chat positional clue without spoiling the answer (Shortcut: S)"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      {showPositionalCue ? 'Hide Cue (S)' : 'Positional Cue (S)'}
                    </button>
                    <button
                      onClick={() => setShowTextHint((v) => !v)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                        showTextHint
                          ? 'bg-violet-500 text-slate-950 border-violet-400'
                          : 'bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border-violet-500/35'
                      }`}
                      title="See a text explanation of why your old move was bad without spoiling the exact answer"
                    >
                      <MessageSquareWarning className="w-3.5 h-3.5" />
                      {showTextHint ? 'Hide Text Hint' : 'Text Hint (Why It’s Bad)'}
                    </button>
                    <button
                      onClick={() => void handleToggleHint()}
                      disabled={loadingHint}
                      title="Toggle hint (Shortcut: H)"
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold disabled:opacity-50"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      {loadingHint
                        ? 'Comparing 4 moves...'
                        : hintComparison || hintArrow
                          ? 'Hide Hint (H)'
                          : 'Show Hint (H)'}
                    </button>
                    {(activeCard.bestPvUci.length > 0 || activeCard.bestMoveUci) && (
                      <button
                        onClick={handleToggleBestLine}
                        title={
                          attemptResult
                            ? 'Toggle best line on board (Shortcut: B)'
                            : 'Show best line on board — resets both solve streaks (Shortcut: B)'
                        }
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Show Best (B)
                      </button>
                    )}
                    {activeCard.refutationPvUci.length > 0 && (
                      <button
                        onClick={() => {
                          setLinePreview(null);
                          setRefutationStep((prev) =>
                            prev !== null ? null : refutationFens.length > 1 ? 1 : 0,
                          );
                        }}
                        title="Toggle refutation preview (Shortcut: W)"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {showPlayedArrow || !hideOldMistake
                          ? `Why ${activeCard.playedMoveSan} Fails (W)`
                          : 'Why Old Move Fails (W)'}
                      </button>
                    )}
                    <button
                      onClick={() =>
                        setShowPlayedArrow((prev) => {
                          const next = !prev;
                          setShowTextHint(next);
                          return next;
                        })
                      }
                      title="Toggle red arrow + explanation of why your previously played move was bad (Shortcut: P)"
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                        showPlayedArrow
                          ? 'bg-rose-500 text-white border-rose-400'
                          : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/35'
                      }`}
                    >
                      {showPlayedArrow ? 'Hide Played (P)' : 'Show Played (P)'}
                    </button>
                    <button
                      onClick={resetCurrentDrill}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                      title="Reset board and retry this drill from scratch (Shortcut: R)"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Retry Drill (R)
                    </button>
                    <button
                      onClick={handleNextCard}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-semibold"
                      title="Move to the next drill (Shortcut: N)"
                    >
                      Next (N) →
                    </button>
                  </div>
                  {showTextHint && whyBadHint && (
                    <div className="rounded-xl bg-violet-950/35 border border-violet-500/40 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-violet-300 flex items-center gap-1.5">
                          <MessageSquareWarning className="w-3.5 h-3.5" />
                          Why {activeCard.playedMoveSan} is bad (No Spoiler)
                        </span>
                        <button
                          onClick={() => setShowTextHint(false)}
                          className="text-[11px] text-slate-400 hover:text-white"
                        >
                          Hide
                        </button>
                      </div>
                      <div className="text-xs font-semibold text-white">{whyBadHint.headline}</div>
                      <ul className="space-y-1 text-xs text-slate-200 leading-relaxed">
                        {whyBadHint.reasons.map((r, i) => (
                          <li key={i} className="flex gap-1.5">
                            <span className="text-violet-400 shrink-0">•</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-1.5 border-t border-violet-500/25 text-[11px] font-medium text-emerald-300">
                        {whyBadHint.nudge}
                      </div>
                    </div>
                  )}

                  {refutationStep !== null && (
                    <div className="rounded-xl bg-amber-950/40 border border-amber-500/40 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-300">
                          Why {activeCard.playedMoveSan} fails
                        </span>
                        <button
                          onClick={() => setRefutationStep(null)}
                          className="text-[11px] text-slate-300 hover:text-white underline"
                        >
                          Back to Puzzle
                        </button>
                      </div>
                      {whyBadHint ? (
                        <ul className="space-y-1 text-xs text-slate-200 leading-relaxed">
                          {whyBadHint.reasons.map((r, i) => (
                            <li key={i} className="flex gap-1.5">
                              <span className="text-amber-400 shrink-0">•</span>
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-200 leading-relaxed">{activeCard.explanation}</p>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="font-mono text-[11px] flex flex-wrap gap-1">
                          <button
                            onClick={() => setRefutationStep(0)}
                            className={`px-1.5 py-0.5 rounded ${
                              refutationStep === 0
                                ? 'bg-rose-500 text-white font-bold'
                                : 'bg-slate-900 text-rose-300 hover:bg-slate-800'
                            }`}
                          >
                            {activeCard.playedMoveSan}??
                          </button>
                          {activeCard.refutationPvSan.slice(0, 6).map((san, idx) => (
                            <button
                              key={idx}
                              onClick={() => setRefutationStep(idx + 1)}
                              className={`px-1.5 py-0.5 rounded ${
                                refutationStep === idx + 1
                                  ? 'bg-amber-400 text-slate-950 font-bold'
                                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                              }`}
                            >
                              {san}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => setRefutationStep((s) => Math.max(0, (s ?? 0) - 1))}
                            className="p-1 rounded bg-slate-900 text-white hover:bg-slate-800"
                            title="Previous (←)"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              setRefutationStep((s) =>
                                Math.min(Math.max(0, refutationFens.length - 1), (s ?? 0) + 1),
                              )
                            }
                            className="p-1 rounded bg-slate-900 text-white hover:bg-slate-800"
                            title="Next (→)"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  {hintComparison && (
                    <HintCard
                      hint={hintComparison}
                      onClose={() => {
                        setHintComparison(null);
                        setHintArrow(null);
                        setLinePreview(null);
                      }}
                      onPreviewLine={(payload) => {
                        setRefutationStep(null);
                        setLinePreview({
                          label: payload.label,
                          baseFen: payload.baseFen,
                          pvUci: payload.pvUci,
                          pvSan: payload.pvSan,
                          kind: payload.kind,
                          step: 1,
                        });
                      }}
                    />
                  )}
                </div>
              ) : (
                <div
                  className={`rounded-xl p-3.5 border space-y-2.5 ${
                    attemptResult.passed
                      ? 'bg-emerald-950/40 border-emerald-500/40'
                      : 'bg-rose-950/40 border-rose-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-sm">
                    <div className="flex items-center gap-2">
                      {attemptResult.passed ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                          <span className="text-emerald-300">
                            Solved! Next review in {attemptResult.updatedCard.intervalDays} day
                            {attemptResult.updatedCard.intervalDays > 1 ? 's' : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-5 h-5 text-rose-400" />
                          <span className="text-rose-300">Not quite — Best was {activeCard.bestMoveSan}</span>
                        </>
                      )}
                    </div>
                    <WhyMoveButton
                      fenBefore={activeCard.fen}
                      moveUci={activeCard.bestMoveUci}
                      moveSan={activeCard.bestMoveSan}
                      pvSan={activeCard.bestPvSan}
                      label={`Why ${activeCard.bestMoveSan}?`}
                    />
                  </div>

                  <p className="text-xs text-slate-200">{attemptResult.feedback}</p>
                  <p className="text-xs text-slate-400">{activeCard.explanation}</p>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() =>
                        setShowPlayedArrow((prev) => {
                          const next = !prev;
                          setShowTextHint(next);
                          return next;
                        })
                      }
                      title="Toggle red arrow + explanation of why your previously played move was bad (Shortcut: P)"
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                        showPlayedArrow
                          ? 'bg-rose-500 text-white border-rose-400'
                          : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/35'
                      }`}
                    >
                      {showPlayedArrow ? 'Hide Played (P)' : 'Show Played (P)'}
                    </button>
                    <button
                      onClick={resetCurrentDrill}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {attemptResult.passed ? 'Retry Drill' : 'Try Again'}
                    </button>
                    {(activeCard.bestPvUci.length > 0 || activeCard.bestMoveUci) && (
                      <button
                        onClick={handleToggleBestLine}
                        title={
                          attemptResult
                            ? 'Toggle best line on board (Shortcut: B)'
                            : 'Show best line on board — resets both solve streaks (Shortcut: B)'
                        }
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Show Best (B)
                      </button>
                    )}
                    {activeCard.refutationPvUci.length > 0 && (
                      <button
                        onClick={() => {
                          setLinePreview(null);
                          setRefutationStep((prev) =>
                            prev !== null ? null : refutationFens.length > 1 ? 1 : 0,
                          );
                        }}
                        title="Toggle refutation preview (Shortcut: W)"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Watch Refutation (W)
                      </button>
                    )}
                    <button
                      onClick={handleNextCard}
                      title="Move to the next drill (Shortcut: N)"
                      className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                    >
                      Next Mistake (N) →
                    </button>
                  </div>
                </div>
              )}

              {showPositionalCue && (
                <div className="rounded-xl bg-teal-950/40 border border-teal-500/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-teal-300 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5" />
                        Coach Positional Clue (No Spoiler)
                      </span>
                      {activeCard.positionalCue?.focusArea && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-200 border border-teal-500/30">
                          {activeCard.positionalCue.focusArea}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={loadingCoachClue}
                        onClick={() => void ensureCoachPositionalClue(activeCard, true)}
                        className="text-[11px] text-teal-300 hover:text-teal-200 disabled:opacity-40"
                        title="Re-ask Coach with this exact prompt"
                      >
                        {loadingCoachClue ? 'Refreshing...' : 'Regenerate'}
                      </button>
                      <button
                        onClick={() => setShowPositionalCue(false)}
                        className="text-[11px] text-slate-400 hover:text-white"
                      >
                        Hide (S)
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] italic text-teal-200/75 border-b border-teal-500/20 pb-1.5">
                    “Without naming the exact best move yet, what tactical or positional idea should{' '}
                    {activeCard.playerColor === 'w' ? 'White' : 'Black'} look for in this position?”
                  </div>

                  {activeCard.coachPositionalClue ? (
                    <div className="text-xs text-slate-100 space-y-1">
                      {renderInlineMarkdown(activeCard.coachPositionalClue)}
                    </div>
                  ) : loadingCoachClue ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs text-teal-300">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Generating Coach Chat positional clue and saving it...</span>
                      </div>
                      {activeCard.positionalCue && (
                        <p className="text-xs text-slate-300 leading-relaxed opacity-80">
                          {activeCard.positionalCue.clue}
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      {coachClueError && (
                        <div className="text-[11px] text-amber-300">{coachClueError}</div>
                      )}
                      {activeCard.positionalCue && (
                        <>
                          <p className="text-xs font-medium text-white leading-relaxed">
                            {activeCard.positionalCue.clue}
                          </p>
                          {activeCard.positionalCue.checklist.length > 0 && (
                            <ul className="space-y-1 text-xs text-slate-200 leading-relaxed pt-1 border-t border-teal-500/20">
                              {activeCard.positionalCue.checklist.map((item, idx) => (
                                <li key={idx} className="flex gap-1.5">
                                  <span className="text-teal-400 shrink-0">•</span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Inline Coach Q&A for Current Move / Best Line / Refutation */}
            <MistakeMoveChat
              activeCard={activeCard}
              displayedFen={displayedFen}
              revealPlayedMove={Boolean(attemptResult || showPlayedArrow || !hideOldMistake)}
              revealBestMove={Boolean(attemptResult || hintComparison || linePreview?.kind === 'best')}
              linePreview={linePreview}
              refutationStep={refutationStep}
              hintComparison={hintComparison}
              attemptResult={attemptResult}
            />

            {/* Mistake Bank List */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Mistake Queue ({visibleCards.length}
                  {queueFilter !== 'all' ? ` of ${cards.length}` : ''})
                </div>
                {queueFilter !== 'all' && visibleCards.length === 0 && (
                  <button
                    type="button"
                    onClick={() => handleChangeQueueFilter('all')}
                    className="text-[11px] text-emerald-400 hover:underline font-semibold"
                  >
                    Show All
                  </button>
                )}
              </div>
              {visibleCards.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-4">
                  All caught up in this queue filter! Switch to another queue pill above.
                </div>
              ) : (
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                {visibleCards.map((c) => {
                  const isDue = new Date(c.nextReviewAt).getTime() <= Date.now();
                  return (
                    <div
                      key={c.id}
                      onClick={() => selectCard(c.id)}
                      className={`p-2.5 rounded-lg border cursor-pointer flex items-center justify-between gap-2 transition ${
                        c.id === activeCard.id
                          ? 'bg-slate-800 border-emerald-500/60'
                          : isDue
                            ? 'bg-slate-950/70 border-slate-800/80 hover:border-slate-700'
                            : 'bg-slate-950/40 border-slate-800/50 opacity-65 hover:opacity-100 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {!isDue && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          )}
                          <span
                            className={`text-xs font-semibold truncate ${
                              isDue ? 'text-white' : 'text-slate-300'
                            }`}
                          >
                            {c.openingName}
                          </span>
                          {c.timesSeen === 0 && isDue && (
                            <span className="text-[10px] font-bold px-1.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                              New
                            </span>
                          )}
                          {c.repetitions >= 1 && (
                            <span
                              className={`text-[10px] font-mono font-bold px-1.5 rounded border shrink-0 ${
                                c.repetitions >= 3
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                                  : c.repetitions === 2
                                    ? 'bg-violet-500/20 text-violet-300 border-violet-500/35'
                                    : 'bg-sky-500/20 text-sky-300 border-sky-500/35'
                              }`}
                            >
                              {c.repetitions >= 3 ? '★ Mastered' : `${c.repetitions}/3`}
                            </span>
                          )}
                          <span
                            className={`text-[10px] px-1.5 rounded ${
                              c.source === 'chesscom'
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-indigo-500/20 text-indigo-300'
                            }`}
                          >
                            {c.source === 'chesscom' ? 'CC' : 'Local'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {c.playerColor === 'w' ? '♔' : '♚'} {c.playedMoveSan} → {c.bestMoveSan} •{' '}
                          <span className={isDue ? 'text-rose-400 font-semibold' : 'text-emerald-400'}>
                            {isDue ? 'Due now' : `Done • ${formatDueLabel(c.nextReviewAt)}`}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(c.id);
                        }}
                        className="p-1.5 text-slate-500 hover:text-rose-400 transition"
                        title="Delete mistake card"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
