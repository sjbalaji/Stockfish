import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { askCoach, resolveAgyBinary, resolveEffectiveProvider } from './geminiChat.js';
import { store } from '../storage/store.js';
import type { CoachChatBoardContext, MistakeCard } from '../types.js';

export interface CoachCluePreprocessStatus {
  running: boolean;
  total: number;
  completed: number;
  remaining: number;
  failed: number;
  lastError: string | null;
}

let jobRunning = false;
let jobFailed = 0;
let jobLastError: string | null = null;

function buildCardBoardContext(card: MistakeCard): CoachChatBoardContext {
  const bestLine = card.bestPvSan.length > 0 ? card.bestPvSan.join(' ') : card.bestMoveSan;
  const refLine = card.refutationPvSan.join(' ');
  const side = card.playerColor === 'w' ? 'White' : 'Black';

  const detailLines: string[] = [
    `Puzzle Start FEN (before student's move): ${card.fen}`,
    `Currently Displayed Board FEN: ${card.fen}`,
    `Student Side: ${side}`,
    `Opening: ${card.openingName}`,
    `Best Move: ${card.bestMoveSan}`,
    `Best Move Plan / Stockfish PV: ${bestLine}`,
    `Previously Played Mistake: ${card.playedMoveSan} (${card.classification}, -${(
      card.evalDropCp / 100
    ).toFixed(1)} eval drop)`,
  ];
  if (refLine) {
    detailLines.push(`Opponent Refutation after ${card.playedMoveSan}: ${refLine}`);
  }
  if (card.explanation) {
    detailLines.push(`Stockfish Summary: ${card.explanation}`);
  }
  detailLines.push(
    `Instruction: Explain clearly, concretely, and concisely in plain English for an improving club player. Break down the tactical or positional idea without naming the exact best move or played blunder.`,
  );

  return {
    fen: card.fen,
    openingName: `${card.openingName} (Mistake Drill)`,
    playerColor: card.playerColor,
    movesSan: card.bestPvSan.slice(0, 8),
    evalSummary: detailLines.join('\n'),
  };
}

function sanitizeNoSpoiler(text: string, card: MistakeCard): string {
  let clean = text.trim();
  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Strip any accidental exact mention of bestMoveSan or bestMoveUci
  if (card.bestMoveSan && card.bestMoveSan.length >= 2) {
    const re = new RegExp(`(?<![A-Za-z0-9])${escapeRe(card.bestMoveSan)}(?![A-Za-z0-9])`, 'g');
    clean = clean.replace(re, 'the key move');
  }
  if (card.bestMoveUci) {
    const reUci = new RegExp(`\\b${escapeRe(card.bestMoveUci)}\\b`, 'gi');
    clean = clean.replace(reUci, 'the key move');
  }
  return clean;
}

/**
 * Generates the exact same "Give me a positional clue (no spoiler)" answer as MistakeMoveChat
 * for a single mistake card, persists it to mistakes.json, and returns the updated card.
 */
export async function generateSingleCoachPositionalClue(
  cardId: string,
  force = false,
): Promise<MistakeCard> {
  const all = store.getMistakes();
  const card = all.find((c) => c.id === cardId);
  if (!card) {
    throw new Error('Mistake card not found');
  }
  if (!force && card.coachPositionalClue && card.coachPositionalClue.trim().length > 0) {
    return card;
  }

  const side = card.playerColor === 'w' ? 'White' : 'Black';
  const prompt = `Without naming the exact best move yet, what tactical or positional idea should ${side} look for in this position?`;

  const { replyText } = await askCoach({
    message: prompt,
    history: [],
    includeUserProfile: false,
    boardContext: buildCardBoardContext(card),
  });

  const clue = sanitizeNoSpoiler(replyText, card);
  const freshAll = store.getMistakes();
  const target = freshAll.find((c) => c.id === cardId);
  if (!target) return { ...card, coachPositionalClue: clue };

  target.coachPositionalClue = clue;
  store.saveMistakes(freshAll);
  return target;
}

function extractJsonObject(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  // Strip optional ```json ... ``` wrapper
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Coach batch response did not contain a valid JSON object');
  }
  const parsed = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === 'string' && v.trim().length > 0) {
      out[k] = v.trim();
    }
  }
  return out;
}

async function runBatchWithAgy(prompt: string): Promise<string> {
  const agyPath = resolveAgyBinary();
  if (!agyPath) {
    throw new Error('Local agy CLI not found');
  }
  const coachCwd = path.join(os.tmpdir(), 'openingforge-agy-coach');
  if (!fs.existsSync(coachCwd)) {
    fs.mkdirSync(coachCwd, { recursive: true });
  }

  const args = [
    '--disable-slash-commands',
    '--output-format',
    'text',
    '--effort',
    'low',
    '--print-timeout',
    '120s',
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

    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c: string) => {
      stdout += c;
    });
    child.stderr.on('data', (c: string) => {
      stderr += c;
    });

    const timeout = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      reject(new Error('Batch agy call timed out after 125s'));
    }, 125000);

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && stdout.trim()) {
        resolve(stdout.trim());
      } else {
        reject(new Error(stderr.trim() || `agy exited with code ${code}`));
      }
    });
  });
}

async function generateBatchCoachClues(batch: MistakeCard[]): Promise<Record<string, string>> {
  const itemsText = batch
    .map((c, idx) => {
      const side = c.playerColor === 'w' ? 'White' : 'Black';
      const bestLine = c.bestPvSan.length > 0 ? c.bestPvSan.slice(0, 6).join(' ') : c.bestMoveSan;
      const refLine = c.refutationPvSan.slice(0, 4).join(' ');
      return [
        `[${idx + 1}] id="${c.id}"`,
        `  Question: "Without naming the exact best move yet, what tactical or positional idea should ${side} look for in this position?"`,
        `  Side: ${side} | Opening: ${c.openingName}`,
        `  FEN: ${c.fen}`,
        `  Best Move (DO NOT NAME THIS): ${c.bestMoveSan} | Best Plan PV: ${bestLine}`,
        `  Old Blunder (DO NOT NAME THIS): ${c.playedMoveSan} (-${(c.evalDropCp / 100).toFixed(1)})${refLine ? ` | Refutation: ${refLine}` : ''}`,
        `  Engine Note: ${c.explanation}`,
      ].join('\n');
    })
    .join('\n\n');

  const prompt = [
    `You are an encouraging, crystal-clear Chess Coach inside OpeningForge.`,
    `IMPORTANT: Do NOT use tools, do NOT read files, and do NOT run shell commands.`,
    `For EACH chess mistake position below, answer the student's question:`,
    `"Without naming the exact best move yet, what tactical or positional idea should the side to move look for in this position?"`,
    ``,
    `Rules for EVERY clue:`,
    `1. STRICT NO SPOILERS: NEVER write the exact best move SAN/UCI, NEVER name the played blunder move, and NEVER reveal the exact destination square of the best move.`,
    `2. Give a rich, practical, human chess-coach clue (2-4 concise sentences or short bullet points in clean Markdown) tailored to the exact tactical or positional motif (hanging pieces, king safety, central break, development, fork/pin, tempo threat, prophylaxis, etc.).`,
    `3. Return ONLY a valid JSON object mapping each exact "id" string to its Markdown clue string. No prose outside the JSON.`,
    ``,
    `Positions:`,
    itemsText,
  ].join('\n');

  let rawReply: string;
  if (resolveEffectiveProvider() === 'agy' && resolveAgyBinary()) {
    rawReply = await runBatchWithAgy(prompt);
  } else {
    const res = await askCoach({
      message: prompt,
      history: [],
      includeUserProfile: false,
      boardContext: null,
    });
    rawReply = res.replyText;
  }

  const parsed = extractJsonObject(rawReply);
  const byId = new Map(batch.map((c) => [c.id, c]));
  const cleaned: Record<string, string> = {};
  for (const [id, text] of Object.entries(parsed)) {
    const card = byId.get(id);
    if (!card) continue;
    cleaned[id] = sanitizeNoSpoiler(text, card);
  }
  return cleaned;
}

export function getCoachCluePreprocessStatus(): CoachCluePreprocessStatus {
  const all = store.getMistakes();
  const completed = all.filter((c) => Boolean(c.coachPositionalClue?.trim())).length;
  return {
    running: jobRunning,
    total: all.length,
    completed,
    remaining: Math.max(0, all.length - completed),
    failed: jobFailed,
    lastError: jobLastError,
  };
}

/**
 * Starts background batch preprocessing of Coach Chat positional clues for all mistakes.
 * Processes never-tried due cards first so the user's active drill queue gets clues within seconds.
 */
export function startCoachClueBatchPreprocessing(options?: {
  batchSize?: number;
  concurrency?: number;
  force?: boolean;
}): CoachCluePreprocessStatus {
  if (jobRunning) {
    return getCoachCluePreprocessStatus();
  }

  const batchSize = options?.batchSize ?? 12;
  const concurrency = options?.concurrency ?? 3;
  const force = Boolean(options?.force);

  const all = store.getMistakes();
  const now = Date.now();
  const pending = all
    .filter((c) => force || !c.coachPositionalClue?.trim())
    .sort((a, b) => {
      const aDue = new Date(a.nextReviewAt).getTime() <= now;
      const bDue = new Date(b.nextReviewAt).getTime() <= now;
      if (aDue !== bDue) return aDue ? -1 : 1;
      if ((a.timesSeen === 0) !== (b.timesSeen === 0)) return a.timesSeen === 0 ? -1 : 1;
      return b.evalDropCp - a.evalDropCp;
    });

  if (pending.length === 0) {
    return getCoachCluePreprocessStatus();
  }

  jobRunning = true;
  jobFailed = 0;
  jobLastError = null;

  const batches: MistakeCard[][] = [];
  for (let i = 0; i < pending.length; i += batchSize) {
    batches.push(pending.slice(i, i + batchSize));
  }

  void (async () => {
    let nextBatchIdx = 0;

    const worker = async () => {
      while (true) {
        const idx = nextBatchIdx++;
        if (idx >= batches.length) return;
        const batch = batches[idx];
        try {
          const results = await generateBatchCoachClues(batch);
          const idsUpdated = Object.keys(results);
          if (idsUpdated.length > 0) {
            const latest = store.getMistakes();
            let touched = false;
            for (const c of latest) {
              if (results[c.id]) {
                c.coachPositionalClue = results[c.id];
                touched = true;
              }
            }
            if (touched) {
              store.saveMistakes(latest);
            }
          }
          const missed = batch.length - idsUpdated.length;
          if (missed > 0) jobFailed += missed;
        } catch (err) {
          jobFailed += batch.length;
          jobLastError = err instanceof Error ? err.message : 'Batch failed';
        }
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(concurrency, batches.length) }, () => worker()),
      );
    } finally {
      jobRunning = false;
    }
  })();

  return getCoachCluePreprocessStatus();
}
