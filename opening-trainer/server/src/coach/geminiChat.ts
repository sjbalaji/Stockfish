import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { buildCoachReport } from './coachEngine.js';
import { store } from '../storage/store.js';
import type { CoachChatBoardContext, CoachChatMessage } from '../types.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export const AVAILABLE_GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast & Detailed — Recommended)' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Deepest Chess Reasoning)' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
];

export interface FetchLike {
  (url: string, init?: RequestInit): Promise<Response>;
}

const activeAgyChildren = new Set<ChildProcess>();

export function killActiveAgyProcesses(): void {
  for (const child of activeAgyChildren) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  activeAgyChildren.clear();
}

export function resolveAgyBinary(): string | null {
  const candidates = [
    process.env.AGY_PATH?.trim(),
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveGeminiApiKey(): { apiKey: string | null; fromEnv: boolean } {
  const envKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (envKey) return { apiKey: envKey, fromEnv: true };
  const saved = store.getSettings().geminiApiKey?.trim();
  if (saved) return { apiKey: saved, fromEnv: false };
  return { apiKey: null, fromEnv: false };
}

export function resolveEffectiveProvider(): 'agy' | 'gemini_api' {
  const settings = store.getSettings();
  if (settings.chatProvider === 'gemini_api') return 'gemini_api';
  if (settings.chatProvider === 'agy') return 'agy';
  // Auto-default to local agy when installed (zero API key needed!)
  return resolveAgyBinary() ? 'agy' : 'gemini_api';
}

export function buildChessCoachSystemPrompt(
  includeUserProfile: boolean,
  boardContext?: CoachChatBoardContext | null,
): string {
  const sections: string[] = [
    `You are an encouraging, crystal-clear, practical Chess Opening Coach inside OpeningForge (a local Stockfish chess opening trainer).`,
    `Your core coaching philosophy prioritizes raising move accuracy and systematically cutting mistakes (?) and blunders (??)—while warning against overly passive play just to chase accuracy %. Always reinforce the 3-second blunder check (Checks, Captures, Undefended pieces & opponent's threat) alongside clear positional ideas (center control, development, king safety, piece targets, common traps).`,
    `Format responses cleanly with short headings, bullet points, and clear algebraic notation (e.g., \`1. e4 e5 2. Nc3\`).`,
  ];

  if (includeUserProfile) {
    const report = buildCoachReport(false);
    const profile = store.getChessComProfile();
    const settings = store.getSettings();

    const profileLines: string[] = ['### Student Profile & Live Stats'];
    if (profile) {
      profileLines.push(`- Chess.com Username: @${profile.username}`);
      const ratings: string[] = [];
      if (profile.stats.rapid?.current) ratings.push(`Rapid ${profile.stats.rapid.current}`);
      if (profile.stats.blitz?.current) ratings.push(`Blitz ${profile.stats.blitz.current}`);
      if (profile.stats.bullet?.current) ratings.push(`Bullet ${profile.stats.bullet.current}`);
      if (ratings.length > 0) profileLines.push(`- Live Chess.com Ratings: ${ratings.join(', ')}`);
    }
    profileLines.push(`- Trainer Sparring Elo: ${settings.sparringElo}`);
    profileLines.push(
      `- Color Scores: White ${report.metrics.whiteWinRate}% (${report.metrics.whiteGames}g) | Black ${report.metrics.blackWinRate}% (${report.metrics.blackGames}g)`,
    );
    if (report.metrics.avgOpeningAccuracy !== null) {
      profileLines.push(
        `- Accuracy & Blunder Control: Opening Acc ${report.metrics.avgOpeningAccuracy}% (Target ${report.metrics.targetAccuracy}%)${
          report.metrics.recent10Accuracy !== null ? `, Recent 10 Avg ${report.metrics.recent10Accuracy}%` : ''
        } | ${report.metrics.blundersPerGame ?? 0} blunders/game, ${report.metrics.mistakesPerGame ?? 0} mistakes/game | ${report.metrics.blunderFreeGameRate ?? 0}% blunder-free games`,
      );
    }
    if (report.metrics.castleByMove10Rate !== null) {
      profileLines.push(`- Castles by Move 10: ${report.metrics.castleByMove10Rate}% of games`);
    }

    if (report.whiteBreakdown.openingsToFix.length > 0) {
      profileLines.push(
        `- Weakest White Openings: ${report.whiteBreakdown.openingsToFix
          .slice(0, 4)
          .map((o) => `${o.openingName} (${o.wins}W-${o.draws}D-${o.losses}L, ${o.winRate}%)`)
          .join('; ')}`,
      );
    }
    if (report.blackBreakdown.openingsToFix.length > 0) {
      profileLines.push(
        `- Weakest Black Openings: ${report.blackBreakdown.openingsToFix
          .slice(0, 4)
          .map((o) => `${o.openingName} (${o.wins}W-${o.draws}D-${o.losses}L, ${o.winRate}%)`)
          .join('; ')}`,
      );
    }
    if (report.strengths.length > 0) {
      profileLines.push(
        `- Top Strengths: ${report.strengths.map((s) => `${s.title} (${s.metricBadge})`).join('; ')}`,
      );
    }

    const sampleMistakes = [
      ...report.whiteBreakdown.topMistakes.slice(0, 3),
      ...report.blackBreakdown.topMistakes.slice(0, 3),
    ];
    if (sampleMistakes.length > 0) {
      profileLines.push('### Recent Saved Opening Mistakes');
      for (const m of sampleMistakes) {
        profileLines.push(
          `- ${m.openingName}: played ${m.playedMoveSan} (${m.classification}, -${(m.evalDropCp / 100).toFixed(1)}) instead of ${m.bestMoveSan}. Reason: ${m.explanation}`,
        );
      }
    }

    if (report.activePlan) {
      profileLines.push(`### Active Training Plan (${report.planCompletionPct}% complete)`);
      for (const t of report.activePlan.tasks) {
        profileLines.push(`- [${t.completed ? 'x' : ' '}] ${t.title} (${t.currentCount}/${t.targetCount})`);
      }
    }

    sections.push(profileLines.join('\n'));
  }

  if (boardContext && boardContext.fen) {
    const boardLines = [
      '### Current Board Position the Student Is Viewing',
      `- FEN: ${boardContext.fen}`,
    ];
    if (boardContext.openingName) boardLines.push(`- Opening / Game: ${boardContext.openingName}`);
    if (boardContext.playerColor) {
      boardLines.push(`- Student Side: ${boardContext.playerColor === 'w' ? 'White' : 'Black'}`);
    }
    if (boardContext.movesSan && boardContext.movesSan.length > 0) {
      boardLines.push(`- Moves Played So Far: ${boardContext.movesSan.join(' ')}`);
    }
    if (boardContext.evalSummary) {
      boardLines.push(`- Latest Stockfish Eval / Note: ${boardContext.evalSummary}`);
    }
    sections.push(boardLines.join('\n'));
  }

  return sections.join('\n\n');
}

export function composeAgyPrompt(params: {
  message: string;
  history: CoachChatMessage[];
  includeUserProfile: boolean;
  boardContext?: CoachChatBoardContext | null;
}): string {
  const { message, history, includeUserProfile, boardContext } = params;
  const systemPrompt = buildChessCoachSystemPrompt(includeUserProfile, boardContext);

  const parts: string[] = [
    systemPrompt,
    `IMPORTANT: Do NOT use tools, do NOT read files, and do NOT run shell commands. Answer directly in clean Markdown based strictly on your chess knowledge and the student context above.`,
  ];

  const recentHistory = history.slice(-10);
  if (recentHistory.length > 0) {
    parts.push('### Conversation History');
    for (const m of recentHistory) {
      parts.push(`${m.role === 'user' ? 'Student' : 'Coach'}: ${m.text}`);
    }
  }

  parts.push(`### Student's New Question\n${message}`);
  return parts.join('\n\n');
}

export async function askLocalAgyCoach(params: {
  message: string;
  history: CoachChatMessage[];
  includeUserProfile?: boolean;
  boardContext?: CoachChatBoardContext | null;
}): Promise<{ replyText: string; modelUsed: string }> {
  const { message, history, includeUserProfile = true, boardContext } = params;
  const agyPath = resolveAgyBinary();
  if (!agyPath) {
    throw new Error(
      'Local Antigravity CLI (`agy`) was not found. Install `agy` or switch provider to Gemini API Key in Chat Settings.',
    );
  }

  const settings = store.getSettings();
  const effort = settings.agyEffort || 'low';
  const prompt = composeAgyPrompt({
    message,
    history,
    includeUserProfile,
    boardContext,
  });

  // Run agy in an empty isolated temp directory so it stays fast and never scans repo files
  const coachCwd = path.join(os.tmpdir(), 'openingforge-agy-coach');
  if (!fs.existsSync(coachCwd)) {
    fs.mkdirSync(coachCwd, { recursive: true });
  }

  const args = [
    '--disable-slash-commands',
    '--output-format',
    'text',
    '--effort',
    effort,
    '--print-timeout',
    '90s',
    '-p',
    prompt,
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(agyPath, args, {
      cwd: coachCwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PATH: `${path.join(os.homedir(), '.local', 'bin')}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ''}`,
      },
    });

    activeAgyChildren.add(child);

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    const timeout = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      reject(new Error('Local Antigravity CLI (`agy`) timed out after 95 seconds.'));
    }, 95000);

    child.on('error', (err) => {
      clearTimeout(timeout);
      activeAgyChildren.delete(child);
      reject(new Error(`Failed to launch local agy CLI: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      activeAgyChildren.delete(child);
      const replyText = stdout.trim();
      if (code === 0 && replyText) {
        resolve({ replyText, modelUsed: `Local agy (${effort})` });
        return;
      }

      const cleanErr = stderr.trim().split('\n').slice(-4).join(' ');
      if (/login|auth|sign in/i.test(cleanErr)) {
        reject(
          new Error(
            'Your local Antigravity CLI (`agy`) needs sign-in. Run `agy login` in Terminal once, then try again.',
          ),
        );
        return;
      }

      reject(
        new Error(
          cleanErr || `Local agy exited with code ${code ?? 'unknown'} without returning a reply.`,
        ),
      );
    });
  });
}

export async function askGeminiCoach(params: {
  message: string;
  history: CoachChatMessage[];
  includeUserProfile?: boolean;
  boardContext?: CoachChatBoardContext | null;
  fetchFn?: FetchLike;
}): Promise<{ replyText: string; modelUsed: string }> {
  const { message, history, includeUserProfile = true, boardContext, fetchFn = fetch } = params;

  const { apiKey } = resolveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'Gemini API key is not configured yet. Switch to Local Antigravity (agy) or add your Gemini API key in Chat Settings.',
    );
  }

  const settings = store.getSettings();
  const model = settings.geminiModel?.trim() || DEFAULT_GEMINI_MODEL;
  const systemPrompt = buildChessCoachSystemPrompt(includeUserProfile, boardContext);

  const recentHistory = history.slice(-16);
  const contents = [
    ...recentHistory.map((m) => ({
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.text }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetchFn(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: 2048,
      },
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    error?: { message?: string; status?: string };
  };

  if (!response.ok) {
    const errDetail = payload.error?.message ?? `Gemini API returned HTTP ${response.status}`;
    throw new Error(errDetail);
  }

  const replyText =
    payload.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim() ?? '';

  if (!replyText) {
    throw new Error('Gemini returned an empty response. Please try rephrasing your question.');
  }

  return { replyText, modelUsed: model };
}

export async function askCoach(params: {
  message: string;
  history: CoachChatMessage[];
  includeUserProfile?: boolean;
  boardContext?: CoachChatBoardContext | null;
}): Promise<{ replyText: string; modelUsed: string; provider: 'agy' | 'gemini_api' }> {
  const provider = resolveEffectiveProvider();
  if (provider === 'agy') {
    const res = await askLocalAgyCoach(params);
    return { ...res, provider: 'agy' };
  }
  const res = await askGeminiCoach(params);
  return { ...res, provider: 'gemini_api' };
}
