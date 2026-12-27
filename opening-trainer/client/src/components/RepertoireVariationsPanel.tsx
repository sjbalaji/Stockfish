import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GitBranch,
  Plus,
  Check,
  Play,
  Clock,
  Flame,
  Sparkles,
  Loader2,
  Trash2,
  Shuffle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  OpeningWithStats,
  PlayerColor,
  RepertoireVariation,
  SuggestedVariation,
} from '../types';

export type RetestIntervalChoice = '10m' | '1h' | 'sm2' | '3d';

export function intervalChoiceToMinutes(choice: RetestIntervalChoice): number | undefined {
  if (choice === '10m') return 10;
  if (choice === '1h') return 60;
  if (choice === '3d') return 4320;
  return undefined; // SM-2 default (1d -> 3d -> 7d -> 18d)
}

export function formatDueCountdown(iso: string, nowMs: number): { label: string; isDue: boolean } {
  const diffMs = new Date(iso).getTime() - nowMs;
  if (diffMs <= 0) return { label: 'Due now', isDue: true };
  const mins = Math.ceil(diffMs / 60000);
  if (mins < 60) return { label: `In ${mins}m`, isDue: false };
  const hours = Math.ceil(mins / 60);
  if (hours < 24) return { label: `In ${hours}h`, isDue: false };
  const days = Math.ceil(hours / 24);
  return { label: `In ${days}d`, isDue: false };
}

interface RepertoireVariationsPanelProps {
  opening: OpeningWithStats | null;
  parentOpeningId: string | null;
  playerColor: PlayerColor;
  movesUci: string[];
  mainLineAccurateCount: number;
  mainLineMastered: boolean;
  activeVariationId: string | null;
  retestIntervalChoice: RetestIntervalChoice;
  onChangeRetestInterval: (choice: RetestIntervalChoice) => void;
  startVariationAtBranch: boolean;
  onChangeStartAtBranch: (val: boolean) => void;
  refreshSignal: number;
  onLaunchVariation: (variation: RepertoireVariation, options: { blindRetest: boolean; surprise?: boolean }) => void;
  onSavedVariationsChange?: (variations: RepertoireVariation[]) => void;
  onRepertoireChanged: () => void;
}

export const RepertoireVariationsPanel: React.FC<RepertoireVariationsPanelProps> = ({
  opening,
  parentOpeningId,
  playerColor,
  movesUci,
  mainLineAccurateCount,
  mainLineMastered,
  activeVariationId,
  retestIntervalChoice,
  onChangeRetestInterval,
  startVariationAtBranch,
  onChangeStartAtBranch,
  refreshSignal,
  onLaunchVariation,
  onSavedVariationsChange,
  onRepertoireChanged,
}) => {
  const [savedVariations, setSavedVariations] = useState<RepertoireVariation[]>([]);
  const [allDueVariations, setAllDueVariations] = useState<RepertoireVariation[]>([]);
  const [mainLineSuggestion, setMainLineSuggestion] = useState<SuggestedVariation | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestedVariation[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [suggestionsLoadedForKey, setSuggestionsLoadedForKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [listView, setListView] = useState<'opening' | 'all_due'>('opening');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tick every 30s so short countdowns (e.g., 10m / 1h retests) turn "Due now" automatically
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const [allData, openingData] = await Promise.all([
        api.getRepertoire({ dueOnly: true }),
        parentOpeningId
          ? api.getRepertoire({ parentOpeningId, color: playerColor })
          : Promise.resolve({ variations: [], dueCount: 0, masteredCount: 0, totalCount: 0 }),
      ]);
      setAllDueVariations(allData.variations);
      setSavedVariations(openingData.variations);
      onSavedVariationsChange?.(openingData.variations);
    } catch {
      // ignore transient error
    }
  }, [parentOpeningId, playerColor, onSavedVariationsChange]);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved, refreshSignal]);

  const fetchSuggestions = useCallback(
    async (force = false) => {
      if (!parentOpeningId) return;
      const key = `${parentOpeningId}:${playerColor}`;
      if (!force && suggestionsLoadedForKey === key && suggestions.length > 0) return;

      setLoadingSuggestions(true);
      setStatusNote(null);
      try {
        const res = await api.suggestVariations({
          openingId: parentOpeningId,
          playerColor,
          movesUci,
          includeEngineSidelines: true,
        });
        setMainLineSuggestion(res.mainLine);
        setSuggestions(res.suggestions);
        setSavedVariations(res.existingVariations);
        setSuggestionsLoadedForKey(key);
      } catch (err) {
        setStatusNote(err instanceof Error ? err.message : 'Could not discover variations');
      } finally {
        setLoadingSuggestions(false);
      }
    },
    [parentOpeningId, playerColor, movesUci, suggestionsLoadedForKey, suggestions.length],
  );

  // Reset loaded suggestions when switching to a different opening or side
  useEffect(() => {
    setSuggestions([]);
    setMainLineSuggestion(null);
    setSuggestionsLoadedForKey(null);
    setStatusNote(null);
  }, [parentOpeningId, playerColor]);

  // Automatically discover variations once the user plays the main line accurately!
  useEffect(() => {
    if (!parentOpeningId || !mainLineMastered) return;
    const key = `${parentOpeningId}:${playerColor}`;
    if (suggestionsLoadedForKey === key || loadingSuggestions) return;
    void fetchSuggestions(false);
  }, [parentOpeningId, playerColor, mainLineMastered, suggestionsLoadedForKey, loadingSuggestions, fetchSuggestions]);

  const handleSaveMainLine = async () => {
    if (!opening || !parentOpeningId) return;
    setBusyKey('mainline');
    try {
      const payload = mainLineSuggestion ?? {
        parentOpeningId,
        openingName: opening.name,
        variationName: `Main Line: ${opening.variation}`,
        eco: opening.eco,
        playerColor,
        source: 'mainline' as const,
        catalogOpeningId: opening.id,
        branchPly: 0,
        whyOpponentPlaysIt: opening.summary,
        moves: opening.moves,
      };
      const delayMins = intervalChoiceToMinutes(retestIntervalChoice);
      await api.addRepertoireVariation({
        ...payload,
        initialPassed: mainLineMastered,
        accuracy: mainLineMastered ? 100 : 0,
        retestDelayMinutes: delayMins,
      });
      await loadSaved();
      onRepertoireChanged();
      setMainLineSuggestion((prev) => (prev ? { ...prev, alreadyAdded: true } : prev));
      setStatusNote(
        mainLineMastered
          ? `Main line saved & scheduled for retest (${retestIntervalChoice === 'sm2' ? 'in 1 day' : `in ${retestIntervalChoice}`})!`
          : 'Main line added to your repertoire queue.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSuggestion = async (s: SuggestedVariation, launchAfter: boolean) => {
    const key = `${s.branchPly}:${s.variationName}`;
    setBusyKey(key);
    try {
      const { variation } = await api.addRepertoireVariation({
        parentOpeningId: s.parentOpeningId,
        openingName: s.openingName,
        variationName: s.variationName,
        eco: s.eco,
        playerColor: s.playerColor,
        source: s.source,
        catalogOpeningId: s.catalogOpeningId,
        branchPly: s.branchPly,
        triggerMoveSan: s.triggerMoveSan,
        triggerMoveUci: s.triggerMoveUci,
        whyOpponentPlaysIt: s.whyOpponentPlaysIt,
        moves: s.moves,
        // New variations are due immediately so you can practice them now, or launch right away
        initialPassed: false,
      });
      setSuggestions((prev) =>
        prev.map((item) =>
          item.variationName === s.variationName
            ? { ...item, alreadyAdded: true, existingVariationId: variation.id }
            : item,
        ),
      );
      await loadSaved();
      onRepertoireChanged();
      if (launchAfter) {
        onLaunchVariation(variation, { blindRetest: false });
      } else {
        setStatusNote(`Added "${s.variationName}" to your variation drill queue!`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddAllSuggestions = async () => {
    const unadded = suggestions.filter((s) => !s.alreadyAdded);
    if (unadded.length === 0) return;
    setBusyKey('add_all');
    try {
      // Also save main line as passed if mastered and not saved yet
      const itemsToSave = [...unadded];
      if (mainLineSuggestion && !mainLineSuggestion.alreadyAdded) {
        itemsToSave.unshift(mainLineSuggestion);
      }
      await api.addRepertoireVariationsBulk({
        items: itemsToSave.map((item) => ({
          ...item,
          initialPassed: item.source === 'mainline' ? mainLineMastered : false,
          retestDelayMinutes:
            item.source === 'mainline' ? intervalChoiceToMinutes(retestIntervalChoice) : undefined,
        })),
      });
      await loadSaved();
      await fetchSuggestions(true);
      onRepertoireChanged();
      setStatusNote(
        `Added ${unadded.length} variation${unadded.length === 1 ? '' : 's'}! Drill them now or run a Surprise Retest.`,
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteRepertoireVariation(id);
    await loadSaved();
    onRepertoireChanged();
    setSuggestions((prev) =>
      prev.map((s) =>
        s.existingVariationId === id ? { ...s, alreadyAdded: false, existingVariationId: undefined } : s,
      ),
    );
  };

  const dueForOpening = useMemo(
    () => savedVariations.filter((v) => new Date(v.nextReviewAt).getTime() <= nowMs),
    [savedVariations, nowMs],
  );

  const unaddedCount = useMemo(
    () => suggestions.filter((s) => !s.alreadyAdded).length,
    [suggestions],
  );

  const launchSurpriseRetest = () => {
    const pool =
      listView === 'opening' && dueForOpening.length > 0
        ? dueForOpening
        : allDueVariations.length > 0
          ? allDueVariations
          : savedVariations;
    if (pool.length === 0) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    onLaunchVariation(picked, { blindRetest: true, surprise: true });
  };

  const displayedList = listView === 'opening' ? savedVariations : allDueVariations;

  if (!parentOpeningId && allDueVariations.length === 0) {
    return null;
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 shadow-lg">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <GitBranch className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Variations & Spaced Retest
            </h3>
            {allDueVariations.length > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40">
                {allDueVariations.length} due
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Play the main line accurately to unlock sidelines, then get tested again after a delay.
          </p>
        </div>

        {parentOpeningId && (
          <button
            type="button"
            onClick={() => void fetchSuggestions(true)}
            disabled={loadingSuggestions}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold shrink-0 disabled:opacity-50"
            title="Find catalog & Stockfish sidelines for this opening"
          >
            {loadingSuggestions ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
            {suggestions.length > 0 ? 'Refresh' : 'Find Variations'}
          </button>
        )}
      </div>

      {/* Main-line accuracy status banner */}
      {parentOpeningId && (
        <div
          className={`rounded-lg p-2.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${
            mainLineMastered
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-slate-950 border-slate-800 text-slate-300'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {mainLineMastered ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>
              {mainLineMastered
                ? `Main line solid (${mainLineAccurateCount} accurate moves)! Ready to add opponent variations & schedule retests.`
                : `Play ${Math.max(1, 3 - mainLineAccurateCount)} more accurate move${
                    3 - mainLineAccurateCount === 1 ? '' : 's'
                  } on the main line to auto-unlock variations (or click Find Variations).`}
            </span>
          </div>

          {!mainLineSuggestion?.alreadyAdded && opening && (
            <button
              type="button"
              onClick={() => void handleSaveMainLine()}
              disabled={busyKey === 'mainline'}
              className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] shrink-0 disabled:opacity-50"
            >
              {busyKey === 'mainline' ? 'Saving...' : '+ Save Main Line'}
            </button>
          )}
        </div>
      )}

      {/* Retest Timing & Start Point Settings */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/80 border border-slate-800/80 rounded-lg px-2.5 py-2 text-[11px]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Clock className="w-3.5 h-3.5 text-sky-400" />
          <span className="text-slate-400 font-medium">Retest after:</span>
          {(
            [
              { id: '10m', label: '10 min' },
              { id: '1h', label: '1 hr' },
              { id: 'sm2', label: '1d (SM-2)' },
              { id: '3d', label: '3 days' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeRetestInterval(opt.id)}
              className={`px-2 py-0.5 rounded font-semibold transition ${
                retestIntervalChoice === opt.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={startVariationAtBranch}
            onChange={(e) => onChangeStartAtBranch(e.target.checked)}
            className="accent-emerald-500"
          />
          Jump to branch
        </label>
      </div>

      {statusNote && (
        <div className="text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded-lg px-2.5 py-1.5">
          {statusNote}
        </div>
      )}

      {/* Suggested Variations (Auto-loaded when main line mastered or clicked) */}
      {loadingSuggestions && (
        <div className="flex items-center gap-2 text-xs text-slate-400 py-3 justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          Analyzing catalog lines & Stockfish sidelines...
        </div>
      )}

      {!loadingSuggestions && suggestions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              Suggested Variations ({suggestions.length})
            </span>
            {unaddedCount > 0 && (
              <button
                type="button"
                onClick={() => void handleAddAllSuggestions()}
                disabled={busyKey === 'add_all'}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold disabled:opacity-50"
              >
                <Plus className="w-3 h-3" />
                {busyKey === 'add_all' ? 'Adding...' : `Add All (${unaddedCount})`}
              </button>
            )}
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {suggestions.map((s) => {
              const key = `${s.branchPly}:${s.variationName}`;
              const isBusy = busyKey === key;
              const moveNum = Math.floor(s.branchPly / 2) + 1;
              const branchMoveLabel = s.triggerMoveSan
                ? `${moveNum}${s.branchPly % 2 === 0 ? '.' : '...'}${s.triggerMoveSan}`
                : null;
              const existing = s.existingVariationId
                ? savedVariations.find((v) => v.id === s.existingVariationId)
                : undefined;

              return (
                <div
                  key={key}
                  className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-white truncate">
                          {s.variationName}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                            s.source === 'catalog-variation'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                          }`}
                        >
                          {s.source === 'catalog-variation' ? 'GM Line' : 'Stockfish Sideline'}
                        </span>
                        {branchMoveLabel && (
                          <span className="text-[10px] font-mono text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30">
                            {branchMoveLabel}
                          </span>
                        )}
                        {s.evalLabel && (
                          <span className="text-[10px] font-mono text-slate-400">{s.evalLabel}</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                        {s.whyOpponentPlaysIt}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-0.5">
                    {s.alreadyAdded ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold px-2 py-0.5 rounded bg-emerald-500/10">
                          <Check className="w-3 h-3" />
                          Added
                        </span>
                        {existing && (
                          <button
                            type="button"
                            onClick={() => onLaunchVariation(existing, { blindRetest: false })}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold"
                          >
                            <Play className="w-3 h-3" />
                            Drill Now
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleAddSuggestion(s, false)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold disabled:opacity-50"
                        >
                          <Plus className="w-3 h-3" />
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddSuggestion(s, true)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold disabled:opacity-50"
                        >
                          <Play className="w-3 h-3" />
                          Add & Drill
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Saved Variations & Scheduled Retest Queue */}
      <div className="pt-2 border-t border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setListView('opening')}
              className={`px-2 py-1 rounded transition ${
                listView === 'opening'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              This Opening ({savedVariations.length})
            </button>
            <button
              type="button"
              onClick={() => setListView('all_due')}
              className={`px-2 py-1 rounded transition ${
                listView === 'all_due'
                  ? 'bg-rose-500/25 text-rose-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              All Due ({allDueVariations.length})
            </button>
          </div>

          {(dueForOpening.length > 0 || allDueVariations.length > 0 || savedVariations.length > 1) && (
            <button
              type="button"
              onClick={launchSurpriseRetest}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px]"
              title="Randomly pick a variation and test you blind without revealing which sideline is coming!"
            >
              <Shuffle className="w-3 h-3" />
              Surprise Retest
              {dueForOpening.length > 0
                ? ` (${dueForOpening.length} Due)`
                : allDueVariations.length > 0
                  ? ` (${allDueVariations.length} Due)`
                  : ''}
            </button>
          )}
        </div>

        {displayedList.length === 0 ? (
          <div className="text-[11px] text-slate-500 text-center py-2.5">
            {listView === 'opening'
              ? 'No saved variations for this opening yet. Play accurately or click "Find Variations" to add sidelines!'
              : 'All scheduled variation retests are caught up!'}
          </div>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {displayedList.map((v) => {
              const countdown = formatDueCountdown(v.nextReviewAt, nowMs);
              const isActive = v.id === activeVariationId;
              return (
                <div
                  key={v.id}
                  className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 transition ${
                    isActive
                      ? 'bg-emerald-950/35 border-emerald-500/60'
                      : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-white truncate">
                        {v.variationName}
                      </span>
                      {listView === 'all_due' && (
                        <span className="text-[10px] text-slate-400">({v.openingName})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10px] mt-0.5 flex-wrap">
                      <span className="text-slate-400">
                        {v.playerColor === 'w' ? '♔ White' : '♚ Black'} • {v.moves.length} plies
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-amber-300">
                        <Flame className="w-2.5 h-2.5" />
                        Streak {v.repetitions}
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          countdown.isDue ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {countdown.label}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLaunchVariation(v, { blindRetest: false })}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold"
                      title="Practice this variation with Coach Mode guidance"
                    >
                      Drill
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchVariation(v, { blindRetest: true })}
                      className={`px-2 py-1 rounded text-[11px] font-bold ${
                        countdown.isDue
                          ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          : 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/35'
                      }`}
                      title="Blind Retest (hides eval & hints and updates your spaced-repetition schedule)"
                    >
                      Retest
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(v.id)}
                      className="p-1 text-slate-500 hover:text-rose-400 transition"
                      title="Remove variation"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
