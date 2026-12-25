import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Chess } from 'chess.js';
import type { EngineAnalysis, PvLine, WdlScore } from '../types.js';

export interface AnalyzeOptions {
  depth?: number;
  movetimeMs?: number;
  multipv?: number;
}

export function cpToWdlWhite(scoreCpWhite: number, mateWhite: number | null): WdlScore {
  if (mateWhite !== null) {
    return mateWhite > 0
      ? { win: 1000, draw: 0, loss: 0 }
      : { win: 0, draw: 0, loss: 1000 };
  }
  const winProb = 1 / (1 + Math.exp(-0.00368208 * scoreCpWhite));
  const win = Math.round(Math.max(0, Math.min(1, winProb)) * 1000);
  const loss = 1000 - win;
  return { win, draw: 0, loss };
}

export function uciPvToSan(fen: string, pvUci: string[]): string[] {
  const chess = new Chess(fen);
  const result: string[] = [];
  for (const uci of pvUci) {
    if (uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length >= 5 ? uci[4] : undefined;
    try {
      const move = chess.move({ from, to, promotion });
      if (!move) break;
      result.push(move.san);
    } catch {
      break;
    }
  }
  return result;
}

export function parseInfoLine(line: string, sideToMove: 'w' | 'b', fen: string): PvLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) {
    return null;
  }

  const depthMatch = /\bdepth (\d+)/.exec(line);
  const multipvMatch = /\bmultipv (\d+)/.exec(line);
  const cpMatch = /\bscore cp (-?\d+)/.exec(line);
  const mateMatch = /\bscore mate (-?\d+)/.exec(line);
  const wdlMatch = /\bwdl (\d+) (\d+) (\d+)/.exec(line);
  const pvMatch = /\bpv (.+)$/.exec(line);

  if (!depthMatch || (!cpMatch && !mateMatch) || !pvMatch) {
    return null;
  }

  const depth = Number(depthMatch[1]);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const flip = sideToMove === 'b' ? -1 : 1;

  let scoreCpWhite = 0;
  let mateWhite: number | null = null;

  if (mateMatch) {
    const rawMate = Number(mateMatch[1]);
    mateWhite = rawMate * flip;
    scoreCpWhite = mateWhite > 0 ? 10000 - Math.min(99, Math.abs(mateWhite)) * 10 : -10000 + Math.min(99, Math.abs(mateWhite)) * 10;
  } else if (cpMatch) {
    scoreCpWhite = Number(cpMatch[1]) * flip;
  }

  let wdlWhite: WdlScore;
  if (wdlMatch) {
    const w = Number(wdlMatch[1]);
    const d = Number(wdlMatch[2]);
    const l = Number(wdlMatch[3]);
    wdlWhite = sideToMove === 'w' ? { win: w, draw: d, loss: l } : { win: l, draw: d, loss: w };
  } else {
    wdlWhite = cpToWdlWhite(scoreCpWhite, mateWhite);
  }

  const pvUci = pvMatch[1].trim().split(/\s+/).filter(Boolean);
  const pvSan = uciPvToSan(fen, pvUci);

  return {
    multipv,
    depth,
    scoreCpWhite,
    mateWhite,
    wdlWhite,
    pvUci,
    pvSan,
  };
}

export class UciClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private lineListeners: Array<(line: string) => void> = [];
  private queue: Promise<void> = Promise.resolve();
  private engineName = 'Stockfish';
  private initialized = false;

  constructor(private readonly binaryPath: string) {}

  get name(): string {
    return this.engineName;
  }

  get isReady(): boolean {
    return this.initialized && this.proc !== null && !this.proc.killed;
  }

  async init(options: Record<string, string | number | boolean> = {}): Promise<void> {
    if (this.initialized && this.proc) return;

    this.proc = spawn(this.binaryPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith('id name ')) {
          this.engineName = trimmed.slice('id name '.length).trim();
        }
        for (const listener of [...this.lineListeners]) {
          listener(trimmed);
        }
      }
    });

    this.proc.on('exit', () => {
      this.initialized = false;
      this.proc = null;
    });

    await this.sendAndWait('uci', (line) => line === 'uciok', 10000);

    for (const [key, value] of Object.entries(options)) {
      const valStr = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
      this.writeLine(`setoption name ${key} value ${valStr}`);
    }

    await this.sendAndWait('isready', (line) => line === 'readyok', 10000);
    this.initialized = true;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private writeLine(cmd: string): void {
    if (!this.proc || this.proc.killed) {
      throw new Error('Stockfish process is not running');
    }
    this.proc.stdin.write(`${cmd}\n`);
  }

  private sendAndWait(
    cmd: string,
    predicate: (line: string) => boolean,
    timeoutMs: number,
    onLine?: (line: string) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`UCI timeout waiting for response to: ${cmd}`));
      }, timeoutMs);

      const listener = (line: string) => {
        onLine?.(line);
        if (predicate(line)) {
          cleanup();
          resolve(line);
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        const idx = this.lineListeners.indexOf(listener);
        if (idx >= 0) this.lineListeners.splice(idx, 1);
      };

      this.lineListeners.push(listener);
      this.writeLine(cmd);
    });
  }

  async setOptions(options: Record<string, string | number | boolean>): Promise<void> {
    return this.enqueue(async () => {
      if (!this.isReady) await this.init();
      for (const [key, value] of Object.entries(options)) {
        const valStr = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
        this.writeLine(`setoption name ${key} value ${valStr}`);
      }
      await this.sendAndWait('isready', (line) => line === 'readyok', 10000);
    });
  }

  async analyze(fen: string, opts: AnalyzeOptions = {}): Promise<EngineAnalysis> {
    return this.enqueue(async () => {
      if (!this.isReady) await this.init();

      const chess = new Chess(fen);
      const sideToMove = chess.turn();

      if (chess.isGameOver()) {
        let mateWhite: number | null = null;
        let scoreCpWhite = 0;
        let wdlWhite: WdlScore = { win: 0, draw: 1000, loss: 0 };

        if (chess.isCheckmate()) {
          // Side to move is checkmated
          mateWhite = sideToMove === 'w' ? -0 : 0;
          scoreCpWhite = sideToMove === 'w' ? -10000 : 10000;
          wdlWhite = sideToMove === 'w' ? { win: 0, draw: 0, loss: 1000 } : { win: 1000, draw: 0, loss: 0 };
        }
        return {
          fen,
          depth: 0,
          bestMoveUci: '',
          bestMoveSan: '',
          scoreCpWhite,
          mateWhite,
          wdlWhite,
          lines: [],
        };
      }

      const multipv = opts.multipv ?? 3;
      this.writeLine(`setoption name MultiPV value ${multipv}`);
      await this.sendAndWait('isready', (line) => line === 'readyok', 10000);
      this.writeLine(`position fen ${fen}`);

      const byMultipv = new Map<number, PvLine>();
      const goCmd = opts.movetimeMs
        ? `go movetime ${opts.movetimeMs}`
        : `go depth ${opts.depth ?? 15}`;

      const bestMoveLine = await this.sendAndWait(
        goCmd,
        (line) => line.startsWith('bestmove '),
        Math.max(15000, (opts.movetimeMs ?? 5000) * 4),
        (line) => {
          const parsed = parseInfoLine(line, sideToMove, fen);
          if (parsed) {
            const existing = byMultipv.get(parsed.multipv);
            if (!existing || parsed.depth >= existing.depth) {
              byMultipv.set(parsed.multipv, parsed);
            }
          }
        },
      );

      const bestMoveUci = bestMoveLine.split(/\s+/)[1] ?? '';
      const lines = [...byMultipv.values()].sort((a, b) => a.multipv - b.multipv);
      const top = lines[0];

      const bestSanList = bestMoveUci && bestMoveUci !== '(none)' ? uciPvToSan(fen, [bestMoveUci]) : [];
      const bestMoveSan = top?.pvSan[0] ?? bestSanList[0] ?? bestMoveUci;

      return {
        fen,
        depth: top?.depth ?? opts.depth ?? 0,
        bestMoveUci: top?.pvUci[0] ?? bestMoveUci,
        bestMoveSan,
        scoreCpWhite: top?.scoreCpWhite ?? 0,
        mateWhite: top?.mateWhite ?? null,
        wdlWhite: top?.wdlWhite ?? { win: 500, draw: 0, loss: 500 },
        lines,
      };
    });
  }

  async playMove(
    fen: string,
    opts: { movetimeMs?: number; depthCap?: number } = {},
  ): Promise<{ moveUci: string; moveSan: string; scoreCpWhite: number; mateWhite: number | null }> {
    return this.enqueue(async () => {
      if (!this.isReady) await this.init();

      const chess = new Chess(fen);
      const sideToMove = chess.turn();
      this.writeLine(`position fen ${fen}`);

      const latest: { line: PvLine | null } = { line: null };
      const parts = ['go'];
      if (opts.depthCap) parts.push(`depth ${opts.depthCap}`);
      if (opts.movetimeMs) parts.push(`movetime ${opts.movetimeMs}`);
      if (parts.length === 1) parts.push('movetime 400');

      const bestMoveLine = await this.sendAndWait(
        parts.join(' '),
        (line) => line.startsWith('bestmove '),
        15000,
        (line) => {
          const parsed = parseInfoLine(line, sideToMove, fen);
          if (parsed && parsed.multipv === 1) {
            latest.line = parsed;
          }
        },
      );

      const moveUci = bestMoveLine.split(/\s+/)[1] ?? '';
      const moveSan = uciPvToSan(fen, [moveUci])[0] ?? moveUci;
      return {
        moveUci,
        moveSan,
        scoreCpWhite: latest.line?.scoreCpWhite ?? 0,
        mateWhite: latest.line?.mateWhite ?? null,
      };
    });
  }

  async quit(): Promise<void> {
    if (!this.proc) return;
    try {
      this.writeLine('quit');
    } catch {
      // ignore
    }
    this.proc.kill();
    this.proc = null;
    this.initialized = false;
  }
}
