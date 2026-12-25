import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UciClient, type AnalyzeOptions } from './uciClient.js';
import type { EngineAnalysis, OpponentStrengthPreset } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const OPPONENT_PRESETS: OpponentStrengthPreset[] = [
  { id: 'beginner', label: 'Beginner (~900)', elo: 900, useLimitStrength: false, skillLevel: 0, movetimeMs: 120, depthCap: 4 },
  { id: 'casual', label: 'Casual (~1150)', elo: 1150, useLimitStrength: false, skillLevel: 4, movetimeMs: 180, depthCap: 6 },
  { id: 'club_1400', label: 'Club (1400)', elo: 1400, useLimitStrength: true, movetimeMs: 250 },
  { id: 'intermediate_1650', label: 'Intermediate (1650)', elo: 1650, useLimitStrength: true, movetimeMs: 300 },
  { id: 'strong_1900', label: 'Strong Club (1900)', elo: 1900, useLimitStrength: true, movetimeMs: 350 },
  { id: 'expert_2200', label: 'Master (2200)', elo: 2200, useLimitStrength: true, movetimeMs: 450 },
  { id: 'gm_2600', label: 'Grandmaster (2600)', elo: 2600, useLimitStrength: true, movetimeMs: 550 },
  { id: 'max', label: 'Max Stockfish (3190+)', elo: 3190, useLimitStrength: false, skillLevel: 20, movetimeMs: 650 },
];

export function resolveStockfishBinary(): string {
  const candidates = [
    process.env.STOCKFISH_PATH,
    path.resolve(__dirname, '../../../../src/stockfish'),
    path.resolve(process.cwd(), '../src/stockfish'),
    path.resolve(process.cwd(), '../../src/stockfish'),
    path.resolve(process.cwd(), 'src/stockfish'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Stockfish binary not found. Checked: ${candidates.join(', ')}. Set STOCKFISH_PATH env var or compile src/stockfish.`,
  );
}

export function getPresetById(id: string): OpponentStrengthPreset {
  return OPPONENT_PRESETS.find((p) => p.id === id) ?? OPPONENT_PRESETS[2];
}

class EnginePool {
  private binaryPath: string | null = null;
  private analysisWorker: UciClient | null = null;
  private opponentWorker: UciClient | null = null;
  private currentOpponentPresetId: string | null = null;
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      this.binaryPath = resolveStockfishBinary();
      this.analysisWorker = new UciClient(this.binaryPath);
      this.opponentWorker = new UciClient(this.binaryPath);

      await Promise.all([
        this.analysisWorker.init({
          Threads: 2,
          Hash: 128,
          MultiPV: 3,
          UCI_ShowWDL: true,
          UCI_LimitStrength: false,
          'Skill Level': 20,
        }),
        this.opponentWorker.init({
          Threads: 1,
          Hash: 64,
          MultiPV: 1,
          UCI_ShowWDL: true,
        }),
      ]);
    })();
    return this.initPromise;
  }

  async analyzePosition(fen: string, opts: AnalyzeOptions = {}): Promise<EngineAnalysis> {
    await this.init();
    if (!this.analysisWorker) throw new Error('Analysis worker unavailable');
    return this.analysisWorker.analyze(fen, {
      depth: opts.depth ?? 15,
      movetimeMs: opts.movetimeMs,
      multipv: opts.multipv ?? 3,
    });
  }

  async getOpponentMove(
    fen: string,
    presetId: string,
  ): Promise<{ moveUci: string; moveSan: string; preset: OpponentStrengthPreset }> {
    await this.init();
    if (!this.opponentWorker) throw new Error('Opponent worker unavailable');

    const preset = getPresetById(presetId);
    if (this.currentOpponentPresetId !== preset.id) {
      if (preset.useLimitStrength) {
        await this.opponentWorker.setOptions({
          UCI_LimitStrength: true,
          UCI_Elo: Math.max(1320, Math.min(3190, preset.elo)),
        });
      } else {
        await this.opponentWorker.setOptions({
          UCI_LimitStrength: false,
          'Skill Level': preset.skillLevel ?? 20,
        });
      }
      this.currentOpponentPresetId = preset.id;
    }

    const res = await this.opponentWorker.playMove(fen, {
      movetimeMs: preset.movetimeMs,
      depthCap: preset.depthCap,
    });

    return {
      moveUci: res.moveUci,
      moveSan: res.moveSan,
      preset,
    };
  }

  getHealth(): { ready: boolean; engineName: string; binaryPath: string | null } {
    return {
      ready: Boolean(this.analysisWorker?.isReady && this.opponentWorker?.isReady),
      engineName: this.analysisWorker?.name ?? 'Stockfish',
      binaryPath: this.binaryPath,
    };
  }

  async shutdown(): Promise<void> {
    await Promise.all([this.analysisWorker?.quit(), this.opponentWorker?.quit()]);
    this.initPromise = null;
  }
}

export const enginePool = new EnginePool();
