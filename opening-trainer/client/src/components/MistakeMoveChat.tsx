import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageCircle,
  Send,
  Loader2,
  Sparkles,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { api } from '../api/client';
import type { CoachChatBoardContext, HintComparison, MistakeCard } from '../types';

interface InlineChatMsg {
  id: string;
  role: 'user' | 'model';
  text: string;
  moveContext?: string;
}

interface MistakeMoveChatProps {
  activeCard: MistakeCard;
  displayedFen: string;
  revealPlayedMove: boolean;
  revealBestMove: boolean;
  linePreview: {
    label: string;
    baseFen: string;
    pvUci: string[];
    pvSan: string[];
    kind: 'best' | 'refutation';
    step: number;
  } | null;
  refutationStep: number | null;
  hintComparison: HintComparison | null;
  attemptResult?: {
    passed: boolean;
    feedback: string;
    attemptedUci: string;
    attemptedSan: string;
  } | null;
}

export function renderInlineMarkdown(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={idx} className="h-1.5" />;

    const formatSpans = (s: string) =>
      s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={pIdx} className="text-white font-semibold">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code
              key={pIdx}
              className="px-1 py-0.5 rounded bg-slate-900 text-emerald-300 font-mono text-[11px]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={pIdx}>{part}</React.Fragment>;
      });

    if (/^#{1,3}\s+/.test(trimmed)) {
      return (
        <div key={idx} className="font-bold text-emerald-300 text-xs mt-1.5">
          {formatSpans(trimmed.replace(/^#{1,3}\s+/, ''))}
        </div>
      );
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      return (
        <div key={idx} className="flex gap-1.5 pl-1 leading-relaxed">
          <span className="text-emerald-400 shrink-0">•</span>
          <span>{formatSpans(trimmed.replace(/^[-*•]\s+/, ''))}</span>
        </div>
      );
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      return (
        <div key={idx} className="pl-1 leading-relaxed">
          {formatSpans(trimmed)}
        </div>
      );
    }
    return (
      <p key={idx} className="leading-relaxed">
        {formatSpans(trimmed)}
      </p>
    );
  });
}

export const MistakeMoveChat: React.FC<MistakeMoveChatProps> = ({
  activeCard,
  displayedFen,
  revealPlayedMove,
  revealBestMove,
  linePreview,
  refutationStep,
  hintComparison,
  attemptResult,
}) => {
  const [threads, setThreads] = useState<Record<string, InlineChatMsg[]>>({});
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const messages = threads[activeCard.id] ?? [];

  useEffect(() => {
    setError(null);
  }, [activeCard.id]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, sending, activeCard.id]);

  // Describe exact line & step the student is currently looking at on the board
  const activeStepInfo = useMemo(() => {
    if (linePreview) {
      const playedInLine = linePreview.pvSan.slice(0, linePreview.step);
      const currentMove = linePreview.step > 0 ? linePreview.pvSan[linePreview.step - 1] : null;
      const nextMove = linePreview.pvSan[linePreview.step] ?? null;
      return {
        badge: currentMove
          ? `${linePreview.label} • Step ${linePreview.step}: ${currentMove}`
          : `${linePreview.label} (Start)`,
        currentMove,
        nextMove,
        fullLineSan: linePreview.pvSan,
        playedInLine,
        kind: linePreview.kind,
      };
    }
    if (refutationStep !== null) {
      const fullRef = [activeCard.playedMoveSan, ...activeCard.refutationPvSan];
      const currentMove = fullRef[refutationStep] ?? null;
      const nextMove = fullRef[refutationStep + 1] ?? null;
      return {
        badge: currentMove
          ? `Refutation • Step ${refutationStep + 1}: ${currentMove}`
          : 'Refutation Preview',
        currentMove,
        nextMove,
        fullLineSan: fullRef,
        playedInLine: fullRef.slice(0, refutationStep + 1),
        kind: 'refutation' as const,
      };
    }
    return {
      badge: `Puzzle Position (${activeCard.playerColor === 'w' ? 'White' : 'Black'} to move)`,
      currentMove: null,
      nextMove: null,
      fullLineSan: activeCard.bestPvSan.length > 0 ? activeCard.bestPvSan : [activeCard.bestMoveSan],
      playedInLine: [] as string[],
      kind: 'puzzle' as const,
    };
  }, [linePreview, refutationStep, activeCard]);

  const buildBoardContext = (): CoachChatBoardContext => {
    const bestLine =
      activeCard.bestPvSan.length > 0 ? activeCard.bestPvSan.join(' ') : activeCard.bestMoveSan;
    const refLine = activeCard.refutationPvSan.join(' ');
    const side = activeCard.playerColor === 'w' ? 'White' : 'Black';

    const detailLines: string[] = [
      `Puzzle Start FEN (before student's move): ${activeCard.fen}`,
      `Currently Displayed Board FEN: ${displayedFen}`,
      `Student Side: ${side}`,
      `Opening: ${activeCard.openingName}`,
      `Best Move: ${activeCard.bestMoveSan}`,
      `Best Move Plan / Stockfish PV: ${bestLine}`,
      `Previously Played Mistake: ${activeCard.playedMoveSan} (${activeCard.classification}, -${(
        activeCard.evalDropCp / 100
      ).toFixed(1)} eval drop)`,
    ];

    if (refLine) {
      detailLines.push(`Opponent Refutation after ${activeCard.playedMoveSan}: ${refLine}`);
    }
    if (activeCard.explanation) {
      detailLines.push(`Stockfish Summary: ${activeCard.explanation}`);
    }
    if (attemptResult) {
      detailLines.push(
        `Student's Move Attempted Just Now in Drill: ${attemptResult.attemptedSan} (${
          attemptResult.passed ? 'Passed' : 'Not the best move'
        } — ${attemptResult.feedback})`,
      );
    }
    if (activeStepInfo.currentMove) {
      detailLines.push(
        `Student is currently inspecting "${activeStepInfo.badge}". Full line being viewed: ${activeStepInfo.fullLineSan.join(' ')}. Move just played on screen: ${activeStepInfo.currentMove}${
          activeStepInfo.nextMove ? `; next move in line: ${activeStepInfo.nextMove}` : ''
        }.`,
      );
    }
    if (hintComparison && hintComparison.alternatives.length > 0) {
      detailLines.push(
        `Top 4 Candidate Moves compared: 1. ${hintComparison.bestMoveSan} (best), ${hintComparison.alternatives
          .map((a) => `${a.rank}. ${a.moveSan} (${a.verdict}, -${(a.evalGapCp / 100).toFixed(1)})`)
          .join(', ')}`,
      );
    }
    detailLines.push(
      `Instruction: Explain clearly, concretely, and concisely in plain English for an improving club player. Break down each move's purpose (tactics, threats, piece activity, king safety) rather than dumping raw engine variations.`,
    );

    return {
      fen: displayedFen,
      openingName: `${activeCard.openingName} (Mistake Drill)`,
      playerColor: activeCard.playerColor,
      movesSan:
        activeStepInfo.playedInLine.length > 0
          ? activeStepInfo.playedInLine
          : activeCard.bestPvSan.slice(0, 8),
      evalSummary: detailLines.join('\n'),
    };
  };

  const quickQuestions = useMemo(() => {
    const list: Array<{ label: string; prompt: string; highlight?: boolean }> = [];

    if (attemptResult && attemptResult.attemptedSan !== activeCard.bestMoveSan) {
      if (!attemptResult.passed) {
        list.push({
          label: `Why is ${attemptResult.attemptedSan} not the best move?`,
          prompt: `In this drill position, I just played ${attemptResult.attemptedSan}, which wasn't the best move (best was ${activeCard.bestMoveSan}). Why is ${attemptResult.attemptedSan} not the best move here, what concrete drawback does it have, and how is ${activeCard.bestMoveSan} better?`,
          highlight: true,
        });
      } else {
        list.push({
          label: `Why is ${activeCard.bestMoveSan} better than ${attemptResult.attemptedSan}?`,
          prompt: `I played ${attemptResult.attemptedSan} in this drill (which was accepted), while Stockfish's #1 move is ${activeCard.bestMoveSan}. Why is ${activeCard.bestMoveSan} slightly stronger than ${attemptResult.attemptedSan}?`,
          highlight: true,
        });
      }
    }

    if (activeStepInfo.currentMove) {
      list.push({
        label: `Why ${activeStepInfo.currentMove}?`,
        prompt: `I'm looking at move ${activeStepInfo.currentMove} in "${activeStepInfo.badge}". Why is ${activeStepInfo.currentMove} played here, and what does it accomplish?`,
      });
    }

    list.push({
      label: 'Give me a positional clue (no spoiler)',
      prompt: `Without naming the exact best move yet, what tactical or positional idea should ${
        activeCard.playerColor === 'w' ? 'White' : 'Black'
      } look for in this position?`,
    });

    if (revealBestMove || linePreview?.kind === 'best') {
      list.push({
        label: `Explain ${activeCard.bestMoveSan} plan step-by-step`,
        prompt: `I'm having trouble understanding the best move plan (${
          activeCard.bestPvSan.length > 0 ? activeCard.bestPvSan.join(' ') : activeCard.bestMoveSan
        }). Can you walk me through each move in simple English and explain the overall plan?`,
      });
    }

    if (revealPlayedMove && revealBestMove && activeCard.playedMoveSan !== attemptResult?.attemptedSan) {
      list.push({
        label: `Why ${activeCard.bestMoveSan} > ${activeCard.playedMoveSan}?`,
        prompt: `Why is ${activeCard.bestMoveSan} so much better than my old move ${activeCard.playedMoveSan}? What concrete problem does ${activeCard.playedMoveSan} create?`,
      });
    } else if (revealPlayedMove && !revealBestMove) {
      list.push({
        label: `Why does ${activeCard.playedMoveSan} fail?`,
        prompt: `Why is ${activeCard.playedMoveSan} bad in this position? Explain the opponent's refutation plan in plain English.`,
      });
    }

    if (activeStepInfo.nextMove) {
      list.push({
        label: `Why follow with ${activeStepInfo.nextMove}?`,
        prompt: `After ${activeStepInfo.currentMove ?? 'this position'}, why is the next move ${activeStepInfo.nextMove} part of the plan?`,
      });
    }

    return list.slice(0, 5);
  }, [activeStepInfo, activeCard, revealBestMove, revealPlayedMove, linePreview, attemptResult]);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || sending) return;

    const cardId = activeCard.id;
    const contextBadge = activeStepInfo.badge;
    const priorHistory = (threads[cardId] ?? []).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const userMsg: InlineChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      moveContext: contextBadge,
    };

    setCollapsed(false);
    setInput('');
    setError(null);
    setSending(true);
    setThreads((prev) => ({
      ...prev,
      [cardId]: [...(prev[cardId] ?? []), userMsg],
    }));

    try {
      const res = await api.askCoachAboutPosition({
        message: trimmed,
        history: priorHistory,
        boardContext: buildBoardContext(),
      });
      const replyMsg: InlineChatMsg = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: res.replyText,
      };
      setThreads((prev) => ({
        ...prev,
        [cardId]: [...(prev[cardId] ?? []), replyMsg],
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not get reply from Coach');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-lg">
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-2 min-w-0 text-left"
        >
          <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <span>Ask Coach About This Line</span>
              {messages.length > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {Math.ceil(messages.length / 2)}
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-400 truncate">{activeStepInfo.badge}</div>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setThreads((prev) => ({
                  ...prev,
                  [activeCard.id]: [],
                }))
              }
              className="p-1 text-slate-500 hover:text-rose-400 transition"
              title="Clear chat for this puzzle"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="p-1 text-slate-400 hover:text-white transition"
            title={collapsed ? 'Expand Coach Chat' : 'Collapse Coach Chat'}
          >
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3 space-y-2.5">
          {/* Contextual Quick Question Chips */}
          <div className="flex flex-wrap gap-1.5">
            {quickQuestions.map((q) => (
              <button
                key={q.label}
                type="button"
                disabled={sending}
                onClick={() => void sendQuestion(q.prompt)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition disabled:opacity-50 ${
                  q.highlight
                    ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border-amber-500/40 font-semibold'
                    : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 border-emerald-500/30'
                }`}
              >
                <Sparkles
                  className={`w-3 h-3 shrink-0 ${q.highlight ? 'text-amber-400' : 'text-emerald-400'}`}
                />
                <span>{q.label}</span>
              </button>
            ))}
          </div>

          {/* Messages Area */}
          {messages.length > 0 && (
            <div
              ref={scrollRef}
              className="space-y-2 max-h-64 overflow-y-auto pr-1 bg-slate-950/60 border border-slate-800/80 rounded-lg p-2.5"
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg p-2.5 text-xs ${
                    m.role === 'user'
                      ? 'bg-indigo-500/15 border border-indigo-500/30 text-indigo-100 ml-4'
                      : 'bg-slate-900 border border-slate-800 text-slate-200 mr-2 space-y-1'
                  }`}
                >
                  {m.role === 'user' ? (
                    <div>
                      <div className="font-medium text-white">{m.text}</div>
                      {m.moveContext && (
                        <div className="text-[10px] text-indigo-300/80 mt-0.5">{m.moveContext}</div>
                      )}
                    </div>
                  ) : (
                    <div>{renderInlineMarkdown(m.text)}</div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-emerald-300 px-2 py-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Coach is analyzing this line...</span>
                </div>
              )}
            </div>
          )}

          {sending && messages.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 px-2 py-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Coach is analyzing this line...</span>
            </div>
          )}

          {error && (
            <div className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/35 rounded-lg px-2.5 py-1.5">
              {error}
            </div>
          )}

          {/* Free-form Question Input */}
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Ask why about any move in this line (e.g. why not capture?)"
              className="flex-1 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition disabled:opacity-40 shrink-0"
              title="Ask Coach"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Ask
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
