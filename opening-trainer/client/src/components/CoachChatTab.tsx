import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  KeyRound,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  User,
  GraduationCap,
  LayoutGrid,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  CoachChatBoardContext,
  CoachChatMessage,
  CoachChatState,
  CoachResponse,
} from '../types';

interface CoachChatTabProps {
  coach: CoachResponse | null;
  boardContext: CoachChatBoardContext | null;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-bold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 font-mono text-[11px]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const FormattedCoachText: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs sm:text-sm leading-relaxed text-slate-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (line.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-sm font-bold text-emerald-300 pt-1.5">
              {renderInlineFormatting(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-base font-extrabold text-white pt-2">
              {renderInlineFormatting(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h3 key={idx} className="text-base font-extrabold text-emerald-300 pt-2">
              {renderInlineFormatting(line.slice(2))}
            </h3>
          );
        }

        const bulletMatch = /^[-*•]\s+(.+)$/.exec(line);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-emerald-400 shrink-0">•</span>
              <span>{renderInlineFormatting(bulletMatch[1])}</span>
            </div>
          );
        }

        const numMatch = /^(\d+\.)\s+(.+)$/.exec(line);
        if (numMatch) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-sky-400 font-semibold shrink-0">{numMatch[1]}</span>
              <span>{renderInlineFormatting(numMatch[2])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineFormatting(line)}</p>;
      })}
    </div>
  );
};

export const CoachChatTab: React.FC<CoachChatTabProps> = ({ coach, boardContext }) => {
  const [chatState, setChatState] = useState<CoachChatState | null>(null);
  const [messages, setMessages] = useState<CoachChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [includeProfile, setIncludeProfile] = useState(true);
  const [attachBoard, setAttachBoard] = useState(true);

  const [showSettings, setShowSettings] = useState(false);
  const [providerInput, setProviderInput] = useState<'agy' | 'gemini_api'>('agy');
  const [agyEffortInput, setAgyEffortInput] = useState<'low' | 'medium' | 'high'>('low');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('gemini-2.5-flash');
  const [savingConfig, setSavingConfig] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const loadChat = async () => {
    try {
      const data = await api.getCoachChat();
      setChatState(data);
      setMessages(data.messages);
      setProviderInput(data.provider);
      setAgyEffortInput(data.agyEffort);
      setModelInput(data.model);
      if (!data.configured) {
        setShowSettings(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Coach Chat');
    }
  };

  useEffect(() => {
    void loadChat();
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const starterPrompts = useMemo(() => {
    const prompts: string[] = [];
    const weakWhite = coach?.whiteBreakdown.openingsToFix[0];
    const weakBlack = coach?.blackBreakdown.openingsToFix[0];

    if (weakWhite) {
      prompts.push(
        `Why am I struggling in ${weakWhite.openingName} as White (${weakWhite.winRate}% score), and what exact plan should I follow in the first 8 moves?`,
      );
    } else {
      prompts.push('What is the easiest, most reliable White opening to master first and its main ideas?');
    }

    if (weakBlack) {
      prompts.push(
        `How should I play ${weakBlack.openingName} as Black so I stop falling behind early? Give me the key ideas and traps to avoid.`,
      );
    } else {
      prompts.push('How should I defend as Black against 1. e4 without memorizing tons of theory?');
    }

    prompts.push(
      'Look at my Chess.com stats and saved mistakes—what are the top 3 habits I should fix first to jump +200 Elo?',
    );

    if (boardContext?.fen) {
      const moveMatch = boardContext.evalSummary?.match(
        /^Move\s+(\S+)\s+\(([^)]+)\),\s+Best:\s+(\S+)/,
      );
      if (moveMatch && moveMatch[1] !== moveMatch[3] && moveMatch[2] !== 'book' && moveMatch[2] !== 'best') {
        prompts.unshift(
          `In my current board (${boardContext.openingName ?? 'drill'}), I played ${moveMatch[1]} (${moveMatch[2]}), while best was ${moveMatch[3]}. Why is ${moveMatch[1]} not the best move here?`,
        );
      }
      prompts.push(
        `Explain my current board position (${boardContext.openingName ?? 'active game'}) and what my best next plan is.`,
      );
    } else {
      prompts.push('Give me a simple 15-minute daily chess opening study routine I can follow.');
    }

    return prompts;
  }, [coach, boardContext]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const payload: {
        provider: 'agy' | 'gemini_api';
        agyEffort: 'low' | 'medium' | 'high';
        apiKey?: string;
        model?: string;
      } = {
        provider: providerInput,
        agyEffort: agyEffortInput,
        model: modelInput,
      };
      if (apiKeyInput.trim()) {
        payload.apiKey = apiKeyInput.trim();
      }
      const updated = await api.saveCoachChatConfig(payload);
      setChatState(updated);
      setApiKeyInput('');
      setNoticeMsg(
        updated.provider === 'agy'
          ? `Switched to Local Antigravity (agy • ${updated.agyEffort} effort) — no API key needed!`
          : `Saved Gemini API settings (${updated.model}).`,
      );
      if (updated.configured) {
        setShowSettings(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || sending) return;

    setSending(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!customText) setInput('');

    // Optimistic user bubble
    const tempUser: CoachChatMessage = {
      id: `temp-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
      boardContextSummary:
        attachBoard && boardContext?.fen
          ? `${boardContext.openingName ?? 'Current board'} (${boardContext.movesSan?.length ?? 0} plies)`
          : undefined,
    };
    setMessages((prev) => [...prev, tempUser]);

    try {
      const res = await api.sendCoachChatMessage({
        message: text,
        includeUserProfile: includeProfile,
        boardContext: attachBoard ? boardContext : null,
      });
      setMessages(res.messages);
    } catch (err) {
      // Remove optimistic message on failure so user can fix key/retry cleanly
      setMessages((prev) => prev.filter((m) => m.id !== tempUser.id));
      if (!customText) setInput(text);
      const msg = err instanceof Error ? err.message : 'Gemini request failed';
      setErrorMsg(msg);
      if (msg.toLowerCase().includes('api key')) {
        setShowSettings(true);
      }
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    await api.clearCoachChat();
    setMessages([]);
    setNoticeMsg('Started a fresh conversation.');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header & Controls */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950 shadow-lg shadow-sky-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white flex items-center gap-2 flex-wrap">
                Chat with the Coach
                {chatState?.provider === 'agy' ? (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Local agy • No API Key
                  </span>
                ) : (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    Gemini API
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400">
                Ask detailed opening, strategy, or blunder questions—your Coach sees your Chess.com stats, mistakes, plan, and active board.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowSettings((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                chatState?.configured
                  ? 'bg-slate-950 border-slate-700 text-slate-200 hover:border-emerald-400'
                  : 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {chatState?.provider === 'agy'
                ? `Local agy (${chatState.agyEffort})`
                : chatState?.configured
                  ? `Gemini (${chatState.model})`
                  : 'Configure AI Provider'}
            </button>

            {messages.length > 0 && (
              <button
                onClick={() => void handleClear()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                New Chat
              </button>
            )}
          </div>
        </div>

        {/* Context Toggles */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800 text-xs">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeProfile}
              onChange={(e) => setIncludeProfile(e.target.checked)}
              className="accent-emerald-500"
            />
            Include my Chess.com stats, mistakes & plan
          </label>

          {boardContext?.fen && (
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-950/40 border border-indigo-500/35 text-indigo-200 cursor-pointer">
              <input
                type="checkbox"
                checked={attachBoard}
                onChange={(e) => setAttachBoard(e.target.checked)}
                className="accent-indigo-400"
              />
              <LayoutGrid className="w-3.5 h-3.5 text-indigo-300" />
              Attach active board: <strong>{boardContext.openingName ?? 'Active Game'}</strong> (
              {boardContext.movesSan?.length ?? 0} plies)
            </label>
          )}
        </div>

        {/* Collapsible AI Provider Settings */}
        {showSettings && (
          <form
            onSubmit={handleSaveConfig}
            className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                Coach AI Provider Settings
              </div>
              <div className="flex bg-slate-900 p-1 rounded-lg border border-slate-800 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setProviderInput('agy')}
                  className={`px-3 py-1 rounded-md transition ${
                    providerInput === 'agy'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Local Antigravity (agy)
                </button>
                <button
                  type="button"
                  onClick={() => setProviderInput('gemini_api')}
                  className={`px-3 py-1 rounded-md transition ${
                    providerInput === 'gemini_api'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Gemini API Key
                </button>
              </div>
            </div>

            {providerInput === 'agy' ? (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-6 text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2">
                  {chatState?.agyAvailable ? (
                    <span className="text-emerald-300">
                      ✓ Found local <code className="font-mono">agy</code> CLI ({chatState.agyPath}). Uses your signed-in Antigravity account—no separate API key needed!
                    </span>
                  ) : (
                    <span className="text-amber-300">
                      Local <code className="font-mono">agy</code> CLI was not detected in PATH. Install it or switch to Gemini API Key.
                    </span>
                  )}
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[11px] text-slate-400 mb-1">Reasoning Effort</label>
                  <select
                    value={agyEffortInput}
                    onChange={(e) => setAgyEffortInput(e.target.value as 'low' | 'medium' | 'high')}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                  >
                    <option value="low">Low (Fastest Replies — Recommended)</option>
                    <option value="medium">Medium (More Thorough)</option>
                    <option value="high">High (Deepest Analysis)</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
                  >
                    {savingConfig ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex justify-end">
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-sky-400 hover:underline inline-flex items-center gap-1"
                  >
                    Get a Gemini API key at Google AI Studio <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  <div className="md:col-span-6">
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Gemini API Key {chatState?.keyHint ? `(Saved: ${chatState.keyHint})` : ''}
                    </label>
                    <input
                      type="password"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={
                        chatState?.geminiKeyConfigured
                          ? 'Leave blank to keep saved key, or paste new key...'
                          : 'Paste your Gemini API key here'
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-[11px] text-slate-400 mb-1">Gemini Model</label>
                    <select
                      value={modelInput}
                      onChange={(e) => setModelInput(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                    >
                      {(chatState?.availableModels ?? [
                        { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Recommended)' },
                        { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
                        { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
                      ]).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2 flex items-end">
                    <button
                      type="submit"
                      disabled={savingConfig}
                      className="w-full py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
                    >
                      {savingConfig ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </form>
        )}

        {noticeMsg && (
          <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{noticeMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Chat Viewport */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl flex flex-col h-[560px]">
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-2xl mx-auto space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                <GraduationCap className="w-8 h-8 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Ask Your Chess Coach Anything</h3>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Get detailed explanations on openings, pawn structures, why a specific Stockfish move works, or how to fix your Chess.com weaknesses.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left">
                {starterPrompts.map((prompt, i) => (
                  <button
                    key={i}
                    onClick={() => void handleSend(prompt)}
                    disabled={sending}
                    className="p-3 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-emerald-500/40 text-xs text-slate-200 transition text-left leading-relaxed"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/35 flex items-center justify-center shrink-0 mt-0.5">
                        <GraduationCap className="w-4 h-4 text-emerald-300" />
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 space-y-1.5 ${
                        isUser
                          ? 'bg-emerald-600/25 border border-emerald-500/40 text-slate-100'
                          : 'bg-slate-950/90 border border-slate-800 text-slate-200'
                      }`}
                    >
                      {msg.boardContextSummary && (
                        <div className="text-[10px] font-mono text-indigo-300 bg-indigo-950/50 border border-indigo-500/30 rounded px-2 py-0.5 inline-block">
                          Board attached: {msg.boardContextSummary}
                        </div>
                      )}
                      {isUser ? (
                        <p className="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed">
                          {msg.text}
                        </p>
                      ) : (
                        <FormattedCoachText text={msg.text} />
                      )}
                      <div className="text-[10px] text-slate-500 text-right">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>

                    {isUser && (
                      <div className="w-8 h-8 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                        <User className="w-4 h-4 text-slate-300" />
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && (
                <div className="flex gap-3 items-start">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/35 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4 text-emerald-300" />
                  </div>
                  <div className="bg-slate-950/90 border border-slate-800 rounded-2xl px-4 py-3 flex items-center gap-2 text-xs text-slate-300">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                    Coach is thinking through your position & stats...
                  </div>
                </div>
              )}
              <div ref={scrollEndRef} />
            </>
          )}
        </div>

        {/* Composer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/70 rounded-b-2xl">
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask your Coach anything... (e.g. 'How do I beat the French Defense as White?' — Press Enter to send)"
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 resize-none"
            />
            <button
              onClick={() => void handleSend()}
              disabled={sending || !input.trim()}
              className="px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center gap-1.5 transition disabled:opacity-40 shadow-lg shadow-emerald-500/20"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Ask</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
