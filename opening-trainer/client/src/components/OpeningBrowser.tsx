import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Swords,
  Search,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import type {
  Difficulty,
  FeedbackMode,
  OpeningCategory,
  OpeningWithStats,
  OpponentStrengthPreset,
  PlayerColor,
} from '../types';

export interface LaunchConfig {
  opening: OpeningWithStats;
  playerColor: PlayerColor;
  mode: 'drill' | 'play';
  feedbackMode: FeedbackMode;
  startAtTabiya: boolean;
  opponentPresetId: string;
  stayInBook: boolean;
}

interface OpeningBrowserProps {
  openings: OpeningWithStats[];
  opponentPresets: OpponentStrengthPreset[];
  defaultPresetId: string;
  onLaunch: (config: LaunchConfig) => void;
}

export const OpeningBrowser: React.FC<OpeningBrowserProps> = ({
  openings,
  opponentPresets,
  defaultPresetId,
  onLaunch,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | OpeningCategory>('all');
  const [sideFilter, setSideFilter] = useState<'all' | PlayerColor>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | Difficulty>('all');
  const [gmTierFilter, setGmTierFilter] = useState<'all' | 'elite' | 'high-win'>('all');
  const [triedOnly, setTriedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'default' | 'gm_win_rate' | 'most_tried' | 'beginner_first' | 'eco'>('gm_win_rate');

  // Persistent launch preferences
  const [playSideOverride, setPlaySideOverride] = useState<'recommended' | PlayerColor>('recommended');
  const [startAtTabiya, setStartAtTabiya] = useState(false);
  const [opponentPresetId, setOpponentPresetId] = useState(defaultPresetId || 'club_1400');
  const [feedbackMode, setFeedbackMode] = useState<FeedbackMode>('coach');
  const [stayInBook, setStayInBook] = useState(true);

  const [selectedId, setSelectedId] = useState<string>(openings[0]?.id ?? '');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = openings.filter((o) => {
      if (categoryFilter !== 'all' && o.category !== categoryFilter) return false;
      if (sideFilter !== 'all' && o.recommendedSide !== sideFilter) return false;
      if (difficultyFilter !== 'all' && o.difficulty !== difficultyFilter) return false;
      if (gmTierFilter !== 'all' && o.gmTier !== gmTierFilter) return false;
      if (triedOnly && o.stats.triedCount <= 0) return false;
      if (
        q &&
        !o.name.toLowerCase().includes(q) &&
        !o.variation.toLowerCase().includes(q) &&
        !o.eco.toLowerCase().includes(q) &&
        !(o.famousGMs ?? []).some((gm) => gm.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'gm_win_rate') {
      return [...list].sort((a, b) => (b.gmWinRate ?? 50) - (a.gmWinRate ?? 50));
    }
    if (sortBy === 'most_tried') {
      return [...list].sort((a, b) => {
        if (b.stats.triedCount !== a.stats.triedCount) return b.stats.triedCount - a.stats.triedCount;
        return b.stats.perfectCount - a.stats.perfectCount;
      });
    }
    if (sortBy === 'beginner_first') {
      const rank = { beginner: 0, intermediate: 1, advanced: 2 };
      return [...list].sort((a, b) => rank[a.difficulty] - rank[b.difficulty]);
    }
    if (sortBy === 'eco') {
      return [...list].sort((a, b) => a.eco.localeCompare(b.eco));
    }
    return list;
  }, [openings, search, categoryFilter, sideFilter, difficultyFilter, gmTierFilter, triedOnly, sortBy]);

  const practiceTotals = useMemo(() => {
    let openingsTried = 0;
    let totalTries = 0;
    let totalPerfect = 0;
    for (const o of openings) {
      if (o.stats.triedCount > 0) openingsTried += 1;
      totalTries += o.stats.triedCount;
      totalPerfect += o.stats.perfectCount;
    }
    return { openingsTried, totalTries, totalPerfect };
  }, [openings]);

  const blackCount = useMemo(
    () => openings.filter((o) => o.recommendedSide === 'b').length,
    [openings],
  );

  const activeOpening = useMemo(
    () => openings.find((o) => o.id === selectedId) ?? filtered[0] ?? openings[0],
    [openings, filtered, selectedId],
  );

  const resolvedColor = (opening: OpeningWithStats): PlayerColor =>
    playSideOverride === 'recommended' ? opening.recommendedSide : playSideOverride;

  const launch = (opening: OpeningWithStats, mode: 'drill' | 'play') => {
    onLaunch({
      opening,
      playerColor: resolvedColor(opening),
      mode,
      feedbackMode: mode === 'drill' ? 'coach' : feedbackMode,
      startAtTabiya,
      opponentPresetId,
      stayInBook,
    });
  };

  return (
    <div className="space-y-5">
      {/* Global Training Configuration Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 shadow-lg">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-3">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Session Setup (Applies to Any Opening Below)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {/* Choose Side: White / Black / Auto */}
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Play As</label>
            <div className="grid grid-cols-3 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs font-medium">
              {(
                [
                  { id: 'w', label: '♔ White' },
                  { id: 'b', label: '♚ Black' },
                  { id: 'recommended', label: 'Auto' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setPlaySideOverride(opt.id)}
                  className={`py-1.5 px-2 rounded-md transition ${
                    playSideOverride === opt.id
                      ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Starting Position */}
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Start Position</label>
            <div className="grid grid-cols-2 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs font-medium">
              <button
                onClick={() => setStartAtTabiya(false)}
                className={`py-1.5 px-2 rounded-md transition ${
                  !startAtTabiya ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Move 1
              </button>
              <button
                onClick={() => setStartAtTabiya(true)}
                className={`py-1.5 px-2 rounded-md transition ${
                  startAtTabiya ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Key Tabiya
              </button>
            </div>
          </div>

          {/* Opponent Stockfish Strength */}
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Stockfish Strength</label>
            <select
              value={opponentPresetId}
              onChange={(e) => setOpponentPresetId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              {opponentPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {/* Feedback Mode */}
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Feedback Style</label>
            <div className="grid grid-cols-2 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs font-medium">
              <button
                onClick={() => setFeedbackMode('coach')}
                className={`py-1.5 px-2 rounded-md transition ${
                  feedbackMode === 'coach'
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Coach (Live)
              </button>
              <button
                onClick={() => setFeedbackMode('test')}
                className={`py-1.5 px-2 rounded-md transition ${
                  feedbackMode === 'test'
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Test (Rated)
              </button>
            </div>
          </div>

          {/* Stay in Opening Book */}
          <div className="flex flex-col justify-end">
            <label className="flex items-center gap-2.5 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 cursor-pointer hover:border-slate-700">
              <input
                type="checkbox"
                checked={stayInBook}
                onChange={(e) => setStayInBook(e.target.checked)}
                className="accent-emerald-500 w-3.5 h-3.5"
              />
              <span className="text-xs text-slate-200 leading-tight">
                Engine follows opening book first
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Filters & Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left List */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search opening, variation, ECO, or GM (e.g. Carlsen)..."
                className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (sideFilter === 'b' && sortBy === 'gm_win_rate') {
                  setSideFilter('all');
                } else {
                  setSideFilter('b');
                  setPlaySideOverride('b');
                  setSortBy('gm_win_rate');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition ${
                sideFilter === 'b'
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                  : 'bg-slate-900 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/15'
              }`}
              title="Browse top 100+ Grandmaster Black openings ranked by win rate"
            >
              <Trophy className="w-3.5 h-3.5" />
              Top {blackCount} GM Black
            </button>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | OpeningCategory)}
              className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="all">All Categories</option>
              <option value="e4">1. e4 Openings</option>
              <option value="d4">1. d4 Openings</option>
              <option value="gambit">Gambits</option>
              <option value="flank">Flank</option>
            </select>

            <select
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as 'all' | PlayerColor)}
              className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="all">All Sides ({openings.length})</option>
              <option value="w">White Repertoire</option>
              <option value="b">Black Repertoire ({blackCount})</option>
            </select>

            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value as 'all' | Difficulty)}
              className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="all">All Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>

            <select
              value={gmTierFilter}
              onChange={(e) => setGmTierFilter(e.target.value as 'all' | 'elite' | 'high-win')}
              className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="all">All GM Tiers</option>
              <option value="elite">Elite GM Mainlines</option>
              <option value="high-win">High Win-Rate Weapons</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as 'default' | 'gm_win_rate' | 'most_tried' | 'beginner_first' | 'eco',
                )
              }
              className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="gm_win_rate">Sort: Highest GM Win %</option>
              <option value="most_tried">Sort: Most Tried</option>
              <option value="default">Sort: Default</option>
              <option value="beginner_first">Sort: Beginner First</option>
              <option value="eco">Sort: ECO Code</option>
            </select>

            <button
              type="button"
              onClick={() => setTriedOnly((v) => !v)}
              className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition ${
                triedOnly
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
              title="Show only openings you have tried"
            >
              Tried ({practiceTotals.openingsTried})
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-0.5">
            <span>
              Showing <strong className="text-slate-200">{filtered.length}</strong> of {openings.length} curated openings ({blackCount} GM Black defenses)
            </span>
            <span>
              Practiced: <strong className="text-white">{practiceTotals.openingsTried}</strong> opening{practiceTotals.openingsTried === 1 ? '' : 's'} •{' '}
              <strong className="text-sky-300">{practiceTotals.totalTries}</strong> tried •{' '}
              <strong className="text-amber-300">★ {practiceTotals.totalPerfect}</strong> perfect
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[640px] overflow-y-auto pr-1">
            {filtered.map((o) => {
              const isSelected = activeOpening?.id === o.id;
              const diffColor =
                o.difficulty === 'beginner'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : o.difficulty === 'intermediate'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30';

              return (
                <div
                  key={o.id}
                  onClick={() => setSelectedId(o.id)}
                  className={`cursor-pointer rounded-xl p-3.5 border transition ${
                    isSelected
                      ? 'bg-slate-800/90 border-emerald-500/70 ring-1 ring-emerald-500/30'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800">
                          {o.eco}
                        </span>
                        <span className="text-sm font-semibold text-white">{o.name}</span>
                      </div>
                      <p className="text-xs text-emerald-300/90 mt-0.5">{o.variation}</p>
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize ${diffColor}`}>
                      {o.difficulty}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 line-clamp-2 mb-2.5">{o.summary}</p>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800">
                      Main: {o.recommendedSide === 'w' ? '♔ White' : '♚ Black'}
                    </span>
                    {o.gmWinRate && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                        GM {o.gmWinRate}%
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800">
                      {Math.ceil(o.moves.length / 2)}m
                    </span>
                    {o.stats.triedCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-200 border border-indigo-500/30 font-semibold">
                        Tried: {o.stats.triedCount}
                      </span>
                    )}
                    {o.stats.triedCount > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded border font-semibold ${
                          o.stats.perfectCount > 0
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : 'bg-slate-950 text-slate-400 border-slate-800'
                        }`}
                      >
                        ★ Perfect: {o.stats.perfectCount}
                      </span>
                    )}
                    {o.stats.chessComWinRate !== null && (
                      <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                        Chess.com: {o.stats.chessComWinRate}% ({o.stats.chessComGames}g)
                      </span>
                    )}
                    {o.stats.savedMistakes > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                        {o.stats.savedMistakes} mistake{o.stats.savedMistakes > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  {o.famousGMs && o.famousGMs.length > 0 && (
                    <div className="text-[10px] text-slate-500 mt-1.5 truncate">
                      GMs: {o.famousGMs.join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Detail & Launch Card */}
        <div className="lg:col-span-5">
          {activeOpening && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 sticky top-4 space-y-4 shadow-xl">
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded">
                      ECO {activeOpening.eco}
                    </span>
                    {activeOpening.gmWinRate && (
                      <span className="text-xs font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded">
                        GM Score: {activeOpening.gmWinRate}%
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-slate-400">
                    Playing as:{' '}
                    <strong className="text-white">
                      {resolvedColor(activeOpening) === 'w' ? '♔ White' : '♚ Black'}
                    </strong>
                  </span>
                </div>
                <h2 className="text-xl font-bold text-white mt-2">{activeOpening.name}</h2>
                <p className="text-sm text-emerald-300 font-medium">{activeOpening.variation}</p>
                {activeOpening.famousGMs && activeOpening.famousGMs.length > 0 && (
                  <p className="text-[11px] text-amber-300/90 mt-1">
                    Played by: <strong>{activeOpening.famousGMs.join(' • ')}</strong>
                  </p>
                )}
                <p className="text-xs text-slate-300 mt-2 leading-relaxed">{activeOpening.summary}</p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Tried</div>
                    <div className="text-sm font-bold text-white">{activeOpening.stats.triedCount}</div>
                  </div>
                  <div className="border-x border-slate-800">
                    <div className="text-[10px] uppercase text-slate-500">Perfect</div>
                    <div className="text-sm font-bold text-amber-300">★ {activeOpening.stats.perfectCount}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Perfect %</div>
                    <div className="text-sm font-bold text-emerald-400">
                      {activeOpening.stats.triedCount > 0
                        ? `${Math.round((activeOpening.stats.perfectCount / activeOpening.stats.triedCount) * 100)}%`
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Book Move Preview */}
              <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-3">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Main Line ({activeOpening.moves.length} plies)
                </div>
                <div className="font-mono text-xs text-slate-200 leading-relaxed flex flex-wrap gap-x-1.5 gap-y-1">
                  {activeOpening.moves.map((m, idx) => (
                    <span key={idx}>
                      {idx % 2 === 0 && (
                        <span className="text-slate-500 mr-0.5">{Math.floor(idx / 2) + 1}.</span>
                      )}
                      <span className={idx < activeOpening.tabiyaPly ? 'text-emerald-300' : 'text-slate-300'}>
                        {m.san}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Strategic Ideas for White & Black */}
              <div className="grid grid-cols-1 gap-3">
                <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3">
                  <div className="text-xs font-semibold text-slate-100 mb-1.5 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    Key Ideas for White
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {activeOpening.keyIdeasWhite.map((idea, i) => (
                      <li key={i} className="flex gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{idea}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3">
                  <div className="text-xs font-semibold text-slate-100 mb-1.5 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                    Key Ideas for Black
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {activeOpening.keyIdeasBlack.map((idea, i) => (
                      <li key={i} className="flex gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
                        <span>{idea}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {activeOpening.commonTraps.length > 0 && (
                  <div className="bg-amber-950/25 border border-amber-500/30 rounded-lg p-3">
                    <div className="text-xs font-semibold text-amber-300 mb-1 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Watch Out — Common Traps
                    </div>
                    <ul className="space-y-1 text-xs text-amber-100/85">
                      {activeOpening.commonTraps.map((trap, i) => (
                        <li key={i}>• {trap}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Action Buttons: Quick Side Picker + Launch */}
              <div className="pt-2 border-t border-slate-800 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setPlaySideOverride('w')}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition ${
                      resolvedColor(activeOpening) === 'w'
                        ? 'bg-slate-100 text-slate-950 border-white'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    ♔ Play as White
                  </button>
                  <button
                    onClick={() => setPlaySideOverride('b')}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition ${
                      resolvedColor(activeOpening) === 'b'
                        ? 'bg-slate-700 text-white border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    ♚ Play as Black
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => launch(activeOpening, 'drill')}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition shadow-lg shadow-emerald-500/20"
                  >
                    <BookOpen className="w-4 h-4" />
                    Guided Drill
                  </button>
                  <button
                    onClick={() => launch(activeOpening, 'play')}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-sm transition shadow-lg shadow-indigo-500/20"
                  >
                    <Swords className="w-4 h-4" />
                    Play vs Stockfish
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
