import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  Trophy,
  Target,
  Brain,
  AlertTriangle,
  Play,
  Sliders,
  Check,
  ExternalLink,
} from 'lucide-react';
import { api } from '../api/client';
import type { LocalGameRecord, PlayerColor, ProgressResponse } from '../types';

interface ProgressDashboardProps {
  progress: ProgressResponse | null;
  onRefresh: () => void;
  onPracticeOpening: (catalogId: string, color: PlayerColor) => void;
  onOpenMistakeTrainer: () => void;
  onOpenChessCom: () => void;
  onReviewLocalGame: (game: LocalGameRecord) => void;
}

export const ProgressDashboard: React.FC<ProgressDashboardProps> = ({
  progress,
  onRefresh,
  onPracticeOpening,
  onOpenMistakeTrainer,
  onOpenChessCom,
  onReviewLocalGame,
}) => {
  const [selectedTimeClass, setSelectedTimeClass] = useState<'rapid' | 'blitz' | 'bullet' | 'daily'>('rapid');
  const [editingElo, setEditingElo] = useState(false);
  const [eloInput, setEloInput] = useState('');

  const ccSeries = useMemo(() => {
    if (!progress) return [];
    const list = progress.chessComTimelines[selectedTimeClass] ?? [];
    return list.slice(-120);
  }, [progress, selectedTimeClass]);

  const trainerSeries = useMemo(() => {
    if (!progress) return [];
    return progress.eloHistory
      .filter((e) => e.source === 'trainer_sparring' || e.source === 'trainer_opening')
      .slice(-80);
  }, [progress]);

  if (!progress) {
    return <div className="text-center py-12 text-slate-400 text-sm">Loading your rating & progress data...</div>;
  }

  const {
    summary,
    chessComProfile,
    openingStats,
    openingPracticeStats = [],
    recommendations,
    recentLocalGames,
    accuracyTimeline,
  } = progress;

  const saveBaselineElo = async () => {
    const val = Number(eloInput);
    if (val >= 400 && val <= 3000) {
      await api.updateSettings({ sparringElo: val });
      onRefresh();
    }
    setEditingElo(false);
  };

  // Build unified dual-series Rating Chart SVG
  const renderRatingChart = () => {
    const allPoints = [
      ...ccSeries.map((p) => ({ ts: new Date(p.timestamp).getTime(), elo: p.elo, kind: 'cc' as const })),
      ...trainerSeries.map((p) => ({
        ts: new Date(p.timestamp).getTime(),
        elo: p.elo,
        kind: p.source === 'trainer_sparring' ? ('sparring' as const) : ('opening' as const),
      })),
    ];

    if (allPoints.length < 2) {
      return (
        <div className="h-52 flex flex-col items-center justify-center text-center text-xs text-slate-400 bg-slate-950/60 rounded-lg border border-slate-800 px-4">
          <TrendingUp className="w-6 h-6 text-slate-600 mb-2" />
          <p>Play a few training sessions or connect your Chess.com account to see your Elo progression chart.</p>
        </div>
      );
    }

    const width = 680;
    const height = 220;
    const padL = 44;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const minTs = Math.min(...allPoints.map((p) => p.ts));
    const maxTs = Math.max(...allPoints.map((p) => p.ts), minTs + 1);
    const minElo = Math.floor((Math.min(...allPoints.map((p) => p.elo)) - 40) / 50) * 50;
    const maxElo = Math.ceil((Math.max(...allPoints.map((p) => p.elo)) + 40) / 50) * 50;
    const eloSpan = Math.max(100, maxElo - minElo);

    const xOf = (ts: number) => padL + ((ts - minTs) / (maxTs - minTs)) * innerW;
    const yOf = (elo: number) => padT + innerH - ((elo - minElo) / eloSpan) * innerH;

    const toPolyline = (pts: Array<{ ts: number; elo: number }>) =>
      pts.map((p) => `${xOf(p.ts).toFixed(1)},${yOf(p.elo).toFixed(1)}`).join(' ');

    const ccPts = allPoints.filter((p) => p.kind === 'cc');
    const sparringPts = allPoints.filter((p) => p.kind === 'sparring');
    const openingPts = allPoints.filter((p) => p.kind === 'opening');

    const startTs = new Date(summary.trainingStartedAt).getTime();
    const showStartLine = startTs >= minTs && startTs <= maxTs;

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(minElo + t * eloSpan));

    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-56 overflow-visible">
        {yTicks.map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1e293b" />
              <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                {tick}
              </text>
            </g>
          );
        })}

        {/* Started Training milestone vertical marker */}
        {showStartLine && (
          <g>
            <line
              x1={xOf(startTs)}
              y1={padT}
              x2={xOf(startTs)}
              y2={height - padB}
              stroke="#10b981"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <text
              x={xOf(startTs) + 4}
              y={padT + 10}
              fontSize="9.5"
              fill="#34d399"
              fontWeight="600"
            >
              Started Training
            </text>
          </g>
        )}

        {/* Chess.com Rating Line */}
        {ccPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.2"
            points={toPolyline(ccPts)}
          />
        )}

        {/* Opening Performance Elo Line */}
        {openingPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="#a78bfa"
            strokeWidth="2"
            strokeDasharray="5 3"
            points={toPolyline(openingPts)}
          />
        )}

        {/* Trainer Sparring Elo Line */}
        {sparringPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="#10b981"
            strokeWidth="2.5"
            points={toPolyline(sparringPts)}
          />
        )}

        {/* Dots for latest points */}
        {sparringPts.map((p, i) => (
          <circle key={`sp-${i}`} cx={xOf(p.ts)} cy={yOf(p.elo)} r="3.2" fill="#10b981" />
        ))}
        {openingPts.map((p, i) => (
          <circle key={`op-${i}`} cx={xOf(p.ts)} cy={yOf(p.elo)} r="2.8" fill="#a78bfa" />
        ))}

        {/* Start & End Date labels */}
        <text x={padL} y={height - 6} fontSize="10" fill="#64748b">
          {new Date(minTs).toLocaleDateString()}
        </text>
        <text x={width - padR} y={height - 6} textAnchor="end" fontSize="10" fill="#64748b">
          {new Date(maxTs).toLocaleDateString()}
        </text>
      </svg>
    );
  };

  return (
    <div className="space-y-5">
      {/* Headline Elo & Progress KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Trainer Sparring Elo */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-emerald-400" />
              Trainer Sparring Elo
            </span>
            <button
              onClick={() => {
                setEloInput(String(summary.sparringElo));
                setEditingElo((v) => !v);
              }}
              className="text-slate-500 hover:text-slate-200"
              title="Set starting baseline Elo"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>
          </div>
          {editingElo ? (
            <div className="flex items-center gap-1.5 mt-2">
              <input
                type="number"
                min={400}
                max={3000}
                value={eloInput}
                onChange={(e) => setEloInput(e.target.value)}
                className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-sm text-white"
              />
              <button
                onClick={saveBaselineElo}
                className="p-1.5 rounded bg-emerald-500 text-slate-950"
              >
                <Check className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="text-3xl font-extrabold text-emerald-400 mt-1">{summary.sparringElo}</div>
          )}
          <div className="text-[11px] text-slate-400 mt-1">
            {summary.sparringGamesPlayed} rated Test-Mode game{summary.sparringGamesPlayed === 1 ? '' : 's'}
          </div>
        </div>

        {/* Card 2: Opening Performance Elo */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg">
          <div className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-violet-400" />
            Est. Opening Performance Elo
          </div>
          <div className="text-3xl font-extrabold text-violet-300 mt-1">{summary.estimatedOpeningElo}</div>
          <div className="text-[11px] text-slate-400 mt-1">
            Avg Opening Accuracy:{' '}
            <strong className="text-slate-200">
              {summary.avgOpeningAccuracy !== null ? `${summary.avgOpeningAccuracy}%` : 'Play or scan games'}
            </strong>
          </div>
        </div>

        {/* Card 3: Live Chess.com Rating */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
              Chess.com Rating
            </span>
            {chessComProfile && (
              <a
                href={chessComProfile.url}
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 hover:underline inline-flex items-center gap-0.5 text-[11px]"
              >
                @{chessComProfile.username} <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          {chessComProfile ? (
            <>
              <div className="text-3xl font-extrabold text-sky-400 mt-1">
                {chessComProfile.stats[selectedTimeClass]?.current ??
                  chessComProfile.stats.rapid?.current ??
                  chessComProfile.stats.blitz?.current ??
                  '—'}
              </div>
              <div className="flex gap-2 text-[11px] text-slate-400 mt-1 flex-wrap">
                {chessComProfile.stats.rapid?.current && <span>Rapid {chessComProfile.stats.rapid.current}</span>}
                {chessComProfile.stats.blitz?.current && <span>Blitz {chessComProfile.stats.blitz.current}</span>}
                {chessComProfile.stats.bullet?.current && <span>Bullet {chessComProfile.stats.bullet.current}</span>}
              </div>
            </>
          ) : (
            <div className="mt-2">
              <button
                onClick={onOpenChessCom}
                className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-xs font-semibold"
              >
                Connect Chess.com →
              </button>
              <div className="text-[11px] text-slate-500 mt-1">Track real rating + import games</div>
            </div>
          )}
        </div>

        {/* Card 4: Mistakes Mastered */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg">
          <div className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
            <Brain className="w-3.5 h-3.5 text-amber-400" />
            Mistake Mastery (SRS)
          </div>
          <div className="text-3xl font-extrabold text-white mt-1">
            {summary.masteredMistakes}{' '}
            <span className="text-base font-medium text-slate-400">/ {summary.totalMistakes}</span>
          </div>
          <div className="flex items-center justify-between mt-1">
            <span className="text-[11px] text-rose-400 font-semibold">{summary.dueMistakes} due now</span>
            {summary.dueMistakes > 0 && (
              <button
                onClick={onOpenMistakeTrainer}
                className="text-[11px] text-emerald-400 hover:underline font-semibold"
              >
                Drill now →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Rating Progression Chart + Smart Recommendations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">Rating Progression (Trainer Elo vs. Chess.com)</h3>
              <div className="flex items-center gap-4 text-[11px] text-slate-400 mt-1">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> Chess.com ({selectedTimeClass})
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Trainer Sparring Elo
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-violet-400" /> Opening Perf Elo
                </span>
              </div>
            </div>
            <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
              {(['rapid', 'blitz', 'bullet', 'daily'] as const).map((tc) => (
                <button
                  key={tc}
                  onClick={() => setSelectedTimeClass(tc)}
                  className={`px-2.5 py-1 rounded capitalize transition ${
                    selectedTimeClass === tc
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tc}
                </button>
              ))}
            </div>
          </div>

          {renderRatingChart()}

          {/* Accuracy mini trend */}
          {accuracyTimeline.length >= 2 && (
            <div className="pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                <span className="font-medium">Opening Accuracy Trend (Last {accuracyTimeline.length} Analyzed Games)</span>
                <span className="text-emerald-400 font-semibold">
                  Latest: {accuracyTimeline[accuracyTimeline.length - 1].acc}%
                </span>
              </div>
              <div className="flex items-end gap-1 h-12 bg-slate-950/60 p-2 rounded-lg border border-slate-800/80">
                {accuracyTimeline.slice(-40).map((pt, i) => (
                  <div
                    key={i}
                    title={`${new Date(pt.ts).toLocaleDateString()} — ${pt.acc}% (${pt.source})`}
                    className={`flex-1 rounded-t ${
                      pt.acc >= 85
                        ? 'bg-emerald-500/80'
                        : pt.acc >= 70
                          ? 'bg-amber-400/80'
                          : 'bg-rose-500/80'
                    }`}
                    style={{ height: `${Math.max(12, pt.acc)}%` }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Personalized Focus Areas */}
        <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            Where You Lose the Most Rating
          </div>
          {recommendations.length === 0 ? (
            <p className="text-xs text-slate-400 leading-relaxed py-4">
              Connect Chess.com and run an opening scan—or play a few training sessions—and I will automatically pinpoint your weakest openings as White and Black here.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg border space-y-2 ${
                    rec.priority === 'high'
                      ? 'bg-rose-950/25 border-rose-500/35'
                      : 'bg-slate-950/80 border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-white">
                      {rec.playerColor === 'w' ? '♔' : '♚'} {rec.openingName}
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        rec.priority === 'high'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {rec.priority}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{rec.reason}</p>
                  <div className="flex gap-2">
                    {rec.matchedCatalogId && (
                      <button
                        onClick={() => onPracticeOpening(rec.matchedCatalogId!, rec.playerColor)}
                        className="flex-1 py-1.5 px-2.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <Play className="w-3 h-3" /> Practice Line
                      </button>
                    )}
                    {rec.mistakesCount > 0 && (
                      <button
                        onClick={onOpenMistakeTrainer}
                        className="py-1.5 px-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold"
                      >
                        Drill ({rec.mistakesCount})
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Opening Practice Tracker: Tried vs Perfect */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Opening Practice Tracker (Tried vs Perfect)</h3>
            <p className="text-[11px] text-slate-400">
              Every opening you have practiced in Guided Drills, Variations, or Play vs Stockfish
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
              Openings Tried: <strong className="text-white">{summary.uniqueOpeningsTried ?? 0}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
              Total Tries: <strong className="text-sky-300">{summary.totalOpeningTries ?? 0}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 font-semibold">
              ★ Perfect: {summary.totalPerfectRuns ?? 0}
            </span>
          </div>
        </div>

        {openingPracticeStats.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            No openings practiced yet. Pick any opening in the Openings tab and run a Guided Drill or Play vs Stockfish!
          </p>
        ) : (
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] text-slate-400 uppercase border-b border-slate-800 sticky top-0 bg-slate-900">
                <tr>
                  <th className="py-2 pr-2">Opening</th>
                  <th className="py-2 px-2">Side</th>
                  <th className="py-2 px-2">Tried</th>
                  <th className="py-2 px-2">Perfect</th>
                  <th className="py-2 px-2">Perfect %</th>
                  <th className="py-2 px-2">Last Tried</th>
                  <th className="py-2 pl-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {openingPracticeStats.map((item) => (
                  <tr key={`${item.openingId}:${item.playerColor}`} className="hover:bg-slate-800/40">
                    <td className="py-2 pr-2">
                      <div className="font-semibold text-white">
                        {item.eco && (
                          <span className="font-mono text-[10px] text-slate-400 mr-1.5">
                            {item.eco}
                          </span>
                        )}
                        {item.openingName}
                      </div>
                      {item.variation && (
                        <div className="text-[11px] text-emerald-300/85 truncate max-w-[260px]">
                          {item.variation}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 text-slate-300">
                      {item.playerColor === 'w' ? '♔ White' : '♚ Black'}
                    </td>
                    <td className="py-2 px-2 font-mono font-bold text-white">{item.triedCount}</td>
                    <td className="py-2 px-2 font-mono font-bold text-amber-300">
                      ★ {item.perfectCount}
                    </td>
                    <td className="py-2 px-2">
                      <span
                        className={`font-semibold ${
                          item.perfectRate >= 70
                            ? 'text-emerald-400'
                            : item.perfectRate >= 35
                              ? 'text-amber-300'
                              : 'text-slate-400'
                        }`}
                      >
                        {item.perfectRate}%
                      </span>
                    </td>
                    <td className="py-2 px-2 text-slate-400">
                      {item.lastTriedAt ? new Date(item.lastTriedAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        onClick={() => onPracticeOpening(item.openingId, item.playerColor)}
                        className="text-emerald-400 hover:underline font-semibold"
                      >
                        Drill
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Opening Performance Breakdown + Recent Local Games */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <h3 className="text-sm font-bold text-white mb-3">Opening Performance Breakdown</h3>
          {openingStats.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No games tracked yet.</p>
          ) : (
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-400 uppercase border-b border-slate-800 sticky top-0 bg-slate-900">
                  <tr>
                    <th className="py-2 pr-2">Opening</th>
                    <th className="py-2 px-2">Side</th>
                    <th className="py-2 px-2">Games</th>
                    <th className="py-2 px-2">Score</th>
                    <th className="py-2 px-2">Open Acc</th>
                    <th className="py-2 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {openingStats.slice(0, 25).map((s, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/40">
                      <td className="py-2 pr-2 font-medium text-slate-100 max-w-[200px] truncate">
                        {s.openingName}
                      </td>
                      <td className="py-2 px-2 text-slate-300">
                        {s.playerColor === 'w' ? '♔ W' : '♚ B'}
                      </td>
                      <td className="py-2 px-2 text-slate-300">
                        {s.games}{' '}
                        <span className="text-[10px] text-slate-500">
                          ({s.wins}-{s.draws}-{s.losses})
                        </span>
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={`font-semibold ${
                            s.winRate >= 55
                              ? 'text-emerald-400'
                              : s.winRate >= 45
                                ? 'text-amber-300'
                                : 'text-rose-400'
                          }`}
                        >
                          {s.winRate}%
                        </span>
                      </td>
                      <td className="py-2 px-2 font-mono text-slate-300">
                        {s.avgOpeningAccuracy !== undefined ? `${s.avgOpeningAccuracy}%` : '—'}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        {s.matchedCatalogId ? (
                          <button
                            onClick={() => onPracticeOpening(s.matchedCatalogId!, s.playerColor)}
                            className="text-emerald-400 hover:underline font-semibold"
                          >
                            Train
                          </button>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <h3 className="text-sm font-bold text-white mb-3">Recent Training Sessions</h3>
          {recentLocalGames.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">Finish a training session to see it logged here.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {recentLocalGames.map((g) => (
                <div
                  key={g.id}
                  onClick={() => onReviewLocalGame(g)}
                  className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 hover:border-emerald-500/50 cursor-pointer flex items-center justify-between gap-2 transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {g.playerColor === 'w' ? '♔' : '♚'} {g.openingName}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      vs SF {g.opponentElo} • {g.result.toUpperCase()} • {new Date(g.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-emerald-400">{g.openingAccuracy}% acc</div>
                    <div className="text-[10px] text-violet-300">Est. {g.estimatedOpeningElo}</div>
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
