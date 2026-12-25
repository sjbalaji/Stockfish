import React, { useEffect, useRef, useState } from 'react';
import {
  Globe,
  RefreshCw,
  Cpu,
  Search,
  ExternalLink,
  CheckCircle2,
  Loader2,
  Eye,
  Play,
  Unlink,
  AlertCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  ChessComGameRecord,
  ChessComProfile,
  OpeningPerformanceStat,
  PlayerColor,
} from '../types';

interface ChessComHubProps {
  profile: ChessComProfile | null;
  onSynced: () => void;
  onReviewChessComGame: (game: ChessComGameRecord) => void;
  onPracticeOpening: (catalogId: string, color: PlayerColor) => void;
}

export const ChessComHub: React.FC<ChessComHubProps> = ({
  profile,
  onSynced,
  onReviewChessComGame,
  onPracticeOpening,
}) => {
  const [usernameInput, setUsernameInput] = useState(profile?.username ?? '');
  const [monthsBack, setMonthsBack] = useState(6);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [games, setGames] = useState<ChessComGameRecord[]>([]);
  const [openingReport, setOpeningReport] = useState<OpeningPerformanceStat[]>([]);
  const [loadingGames, setLoadingGames] = useState(false);

  // Filters
  const [timeClassFilter, setTimeClassFilter] = useState('all');
  const [colorFilter, setColorFilter] = useState('all');
  const [analyzedFilter, setAnalyzedFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Batch SSE analysis state
  const [batchLimit, setBatchLimit] = useState(15);
  const [batchTimeClass, setBatchTimeClass] = useState('all');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    label: string;
    mistakesExtracted: number;
  } | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Single-game analyze loading ID
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  const loadData = async () => {
    if (!profile) {
      setGames([]);
      setOpeningReport([]);
      return;
    }
    setLoadingGames(true);
    try {
      const [gRes, rRes] = await Promise.all([
        api.getChessComGames({
          timeClass: timeClassFilter,
          color: colorFilter,
          analyzed: analyzedFilter,
          search,
        }),
        api.getChessComReport(),
      ]);
      setGames(gRes.games);
      setOpeningReport(rRes.stats.filter((s) => s.source !== 'local'));
    } finally {
      setLoadingGames(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.username, profile?.lastSyncedAt, timeClassFilter, colorFilter, analyzedFilter, search]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim()) return;
    setSyncing(true);
    setErrorMsg(null);
    setSyncMsg(null);
    try {
      const res = await api.connectChessCom(usernameInput.trim(), monthsBack);
      setSyncMsg(
        `Connected @${res.profile.username}! Imported ${res.newlyImportedCount} new game${
          res.newlyImportedCount === 1 ? '' : 's'
        } (${res.totalGames} total cached).`,
      );
      onSynced();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to connect to Chess.com');
    } finally {
      setSyncing(false);
    }
  };

  const handleResync = async () => {
    setSyncing(true);
    setErrorMsg(null);
    setSyncMsg(null);
    try {
      const res = await api.syncChessCom(monthsBack);
      setSyncMsg(
        `Synced @${res.profile.username} — ${res.newlyImportedCount} new game${
          res.newlyImportedCount === 1 ? '' : 's'
        } imported (${res.totalGames} total).`,
      );
      onSynced();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    await api.disconnectChessCom();
    setSyncMsg('Disconnected Chess.com account.');
    onSynced();
  };

  const startBatchAnalysis = () => {
    if (batchRunning) return;
    setBatchRunning(true);
    setErrorMsg(null);
    setBatchProgress({ current: 0, total: batchLimit, label: 'Starting Stockfish batch scan...', mistakesExtracted: 0 });

    const qs = new URLSearchParams({
      limit: String(batchLimit),
      timeClass: batchTimeClass,
      onlyUnanalyzed: 'true',
      depth: '12',
    });
    const es = new EventSource(`/api/chesscom/analyze-batch?${qs.toString()}`);
    eventSourceRef.current = es;

    let runningMistakes = 0;

    es.addEventListener('start', (evt) => {
      const data = JSON.parse((evt as MessageEvent).data) as { total: number };
      if (data.total === 0) {
        setSyncMsg('All matching games are already analyzed!');
        setBatchRunning(false);
        setBatchProgress(null);
        es.close();
      } else {
        setBatchProgress({
          current: 0,
          total: data.total,
          label: `Queued ${data.total} games for Stockfish opening analysis...`,
          mistakesExtracted: 0,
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
      setBatchProgress({
        current: data.current,
        total: data.total,
        label: `Analyzing ${data.openingName} vs ${data.opponent}...`,
        mistakesExtracted: runningMistakes,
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
      setBatchProgress({
        current: data.current,
        total: data.total,
        label: `Finished ${data.openingName} (${data.openingAccuracy}% acc, ${data.mistakesFound} mistake${
          data.mistakesFound === 1 ? '' : 's'
        })`,
        mistakesExtracted: runningMistakes,
      });
    });

    es.addEventListener('done', (evt) => {
      const data = JSON.parse((evt as MessageEvent).data) as {
        analyzedCount: number;
        totalMistakesExtracted: number;
      };
      setBatchRunning(false);
      setBatchProgress(null);
      setSyncMsg(
        `Stockfish analyzed ${data.analyzedCount} game${
          data.analyzedCount === 1 ? '' : 's'
        } and extracted ${data.totalMistakesExtracted} opening mistake${
          data.totalMistakesExtracted === 1 ? '' : 's'
        } into your Spaced-Repetition Mistake Trainer!`,
      );
      es.close();
      onSynced();
      void loadData();
    });

    es.onerror = () => {
      setBatchRunning(false);
      es.close();
    };
  };

  const stopBatchAnalysis = () => {
    eventSourceRef.current?.close();
    setBatchRunning(false);
    setBatchProgress(null);
    onSynced();
    void loadData();
  };

  const handleAnalyzeAndReview = async (game: ChessComGameRecord, openBoardAfter: boolean) => {
    setAnalyzingId(game.id);
    setErrorMsg(null);
    try {
      if (game.analyzed && openBoardAfter) {
        const { game: full } = await api.getChessComGame(game.id);
        onReviewChessComGame(full);
        return;
      }
      const res = await api.analyzeChessComGame(game.id, false);
      onSynced();
      await loadData();
      if (openBoardAfter) {
        onReviewChessComGame(res.game);
      } else {
        setSyncMsg(
          `Analyzed ${res.game.openingName} (${res.game.openingAccuracy}% opening acc, ${res.extractedMistakesCount} mistakes added to Mistake Trainer).`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Game analysis failed');
    } finally {
      setAnalyzingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Connect / Profile Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {profile?.avatar ? (
              <img
                src={profile.avatar}
                alt={profile.username}
                className="w-12 h-12 rounded-xl border border-slate-700 object-cover"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
                <Globe className="w-6 h-6 text-sky-400" />
              </div>
            )}
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                {profile ? `Chess.com: @${profile.username}` : 'Connect Your Chess.com Account'}
                {profile?.title && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono">
                    {profile.title}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400">
                {profile
                  ? `Last synced ${new Date(profile.lastSyncedAt).toLocaleString()} • Public Data API (no password needed)`
                  : 'Enter your public Chess.com username to track your real rating progress and mine your past games for opening mistakes.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleConnect} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Chess.com username (e.g. hikaru)"
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500 w-64"
            />
            <select
              value={monthsBack}
              onChange={(e) => setMonthsBack(Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value={3}>Last 3 months</option>
              <option value={6}>Last 6 months</option>
              <option value={12}>Last 12 months</option>
            </select>
            <button
              type="submit"
              disabled={syncing}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition disabled:opacity-50"
            >
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              {profile ? 'Connect / Switch' : 'Connect & Sync'}
            </button>
            {profile && (
              <>
                <button
                  type="button"
                  onClick={handleResync}
                  disabled={syncing}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  Sync New
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400"
                  title="Disconnect account"
                >
                  <Unlink className="w-4 h-4" />
                </button>
              </>
            )}
          </form>
        </div>

        {/* Live Ratings Strip */}
        {profile && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-800">
            {(
              [
                { key: 'rapid', label: 'Rapid' },
                { key: 'blitz', label: 'Blitz' },
                { key: 'bullet', label: 'Bullet' },
                { key: 'daily', label: 'Daily' },
              ] as const
            ).map(({ key, label }) => {
              const bucket = profile.stats[key];
              return (
                <div key={key} className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                  <div className="text-[11px] text-slate-400 uppercase">{label}</div>
                  <div className="text-xl font-extrabold text-white mt-0.5">
                    {bucket?.current ?? '—'}
                    {bucket?.best && (
                      <span className="text-[11px] font-normal text-slate-400 ml-1.5">
                        Best {bucket.best}
                      </span>
                    )}
                  </div>
                  {bucket && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {bucket.win}W / {bucket.draw}D / {bucket.loss}L
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {syncMsg && (
          <div className="mt-3 p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{syncMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Batch Stockfish Opening Scanner */}
      {profile && (
        <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950/50 border border-indigo-500/30 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-400" />
                Batch Opening Analyzer (Powered by Local Stockfish)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Scans moves 1–14 of your past Chess.com games, calculates opening accuracy, and automatically sends your mistakes & blunders straight into your Spaced-Repetition Mistake Trainer.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={batchTimeClass}
                onChange={(e) => setBatchTimeClass(e.target.value)}
                disabled={batchRunning}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="all">All Time Controls</option>
                <option value="rapid">Rapid Only</option>
                <option value="blitz">Blitz Only</option>
                <option value="bullet">Bullet Only</option>
                <option value="daily">Daily Only</option>
              </select>

              <select
                value={batchLimit}
                onChange={(e) => setBatchLimit(Number(e.target.value))}
                disabled={batchRunning}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
              >
                <option value={5}>Scan 5 games</option>
                <option value={15}>Scan 15 games</option>
                <option value={30}>Scan 30 games</option>
                <option value={50}>Scan 50 games</option>
              </select>

              {batchRunning ? (
                <button
                  onClick={stopBatchAnalysis}
                  className="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs"
                >
                  Stop Scan
                </button>
              ) : (
                <button
                  onClick={startBatchAnalysis}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs shadow-lg shadow-emerald-500/20"
                >
                  <Cpu className="w-4 h-4" />
                  Analyze Past Games
                </button>
              )}
            </div>
          </div>

          {batchProgress && (
            <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
                  {batchProgress.label}
                </span>
                <span className="font-mono text-emerald-400">
                  {batchProgress.current}/{batchProgress.total} ({batchProgress.mistakesExtracted} mistakes found)
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, (batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Content: Personal Opening Report + Games List */}
      {profile && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Games Table */}
          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Imported Chess.com Games ({games.length})</h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Opening, ECO, opponent..."
                    className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white w-44"
                  />
                </div>
                <select
                  value={timeClassFilter}
                  onChange={(e) => setTimeClassFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="all">All Speeds</option>
                  <option value="rapid">Rapid</option>
                  <option value="blitz">Blitz</option>
                  <option value="bullet">Bullet</option>
                  <option value="daily">Daily</option>
                </select>
                <select
                  value={colorFilter}
                  onChange={(e) => setColorFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="all">W & B</option>
                  <option value="w">White</option>
                  <option value="b">Black</option>
                </select>
                <select
                  value={analyzedFilter}
                  onChange={(e) => setAnalyzedFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="all">All Status</option>
                  <option value="true">Analyzed</option>
                  <option value="false">Unanalyzed</option>
                </select>
              </div>
            </div>

            {loadingGames ? (
              <div className="text-center py-8 text-xs text-slate-400">Loading games...</div>
            ) : games.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-400">No matching games found.</div>
            ) : (
              <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[11px] text-slate-400 uppercase border-b border-slate-800 sticky top-0 bg-slate-900">
                    <tr>
                      <th className="py-2 pr-2">Opening</th>
                      <th className="py-2 px-2">Opponent</th>
                      <th className="py-2 px-2">Result</th>
                      <th className="py-2 px-2">Open Acc</th>
                      <th className="py-2 pl-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {games.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 pr-2">
                          <div className="font-semibold text-slate-100 max-w-[210px] truncate">
                            {g.playerColor === 'w' ? '♔' : '♚'} {g.openingName}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {g.eco || '—'} • {g.timeClass} • {new Date(g.dateIso).toLocaleDateString()}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-300">
                          <div>{g.opponentUsername}</div>
                          <div className="text-[10px] text-slate-500">
                            {g.opponentRating} (You: {g.playerRating})
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`text-[11px] font-bold uppercase px-1.5 py-0.5 rounded ${
                              g.result === 'win'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : g.result === 'draw'
                                  ? 'bg-slate-700 text-slate-200'
                                  : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {g.result}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 font-mono">
                          {g.analyzed ? (
                            <div>
                              <span className="text-emerald-400 font-semibold">
                                {g.openingAccuracy}%
                              </span>
                              <div className="text-[10px] text-slate-400">
                                {(g.blundersCount ?? 0) > 0 && (
                                  <span className="text-rose-400 mr-1">{g.blundersCount}??</span>
                                )}
                                {(g.mistakesCount ?? 0) > 0 && (
                                  <span className="text-orange-400">{g.mistakesCount}?</span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => handleAnalyzeAndReview(g, true)}
                              disabled={analyzingId === g.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-semibold text-[11px] disabled:opacity-50"
                            >
                              {analyzingId === g.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                              {g.analyzed ? 'Review' : 'Analyze & Review'}
                            </button>
                            <a
                              href={g.url}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1 text-slate-500 hover:text-sky-400"
                              title="Open on Chess.com"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Personal Opening Report Sidebar */}
          <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">Your Most-Played Chess.com Openings</h3>
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {openingReport.slice(0, 20).map((s, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-slate-950/75 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-white">
                      {s.playerColor === 'w' ? '♔' : '♚'} {s.openingName}
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        s.winRate >= 55
                          ? 'text-emerald-400'
                          : s.winRate >= 45
                            ? 'text-amber-300'
                            : 'text-rose-400'
                      }`}
                    >
                      {s.winRate}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {s.games}g ({s.wins}W-{s.draws}D-{s.losses}L)
                    </span>
                    {s.avgOpeningAccuracy !== undefined && (
                      <span className="text-emerald-300 font-mono">{s.avgOpeningAccuracy}% acc</span>
                    )}
                  </div>
                  {s.matchedCatalogId && (
                    <button
                      onClick={() => onPracticeOpening(s.matchedCatalogId!, s.playerColor)}
                      className="w-full mt-1 py-1 rounded bg-slate-800 hover:bg-emerald-500/20 hover:text-emerald-300 text-slate-300 text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                    >
                      <Play className="w-3 h-3" /> Practice as {s.playerColor === 'w' ? 'White' : 'Black'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
