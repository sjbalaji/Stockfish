import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { enginePool } from './engine/enginePool.js';
import { openingsRouter } from './routes/openings.js';
import { engineRouter } from './routes/engine.js';
import { mistakesRouter } from './routes/mistakes.js';
import { progressRouter } from './routes/progress.js';
import { chessComRouter } from './routes/chesscom.js';
import { coachRouter } from './routes/coach.js';
import { coachChatRouter } from './routes/coachChat.js';
import { repertoireRouter } from './routes/repertoire.js';
import { killActiveAgyProcesses } from './coach/geminiChat.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json({ limit: '5mb' }));

let httpServer: ReturnType<typeof app.listen> | null = null;
let shuttingDown = false;

async function shutdownAllProcesses() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[OpeningForge] Shutting down Stockfish workers and server...');

  try {
    killActiveAgyProcesses();
    await enginePool.shutdown();
  } catch (err) {
    console.error('[OpeningForge] Error shutting down Stockfish:', err);
  }

  if (httpServer) {
    await new Promise<void>((resolve) => {
      httpServer?.close(() => resolve());
      setTimeout(resolve, 600);
    });
  }

  // In dev mode (tsx watch + concurrently -k), terminate parent tsx watcher so concurrently kills Vite too
  if (process.env.DEV_MODE === '1' && process.ppid > 1) {
    try {
      process.kill(process.ppid, 'SIGTERM');
    } catch {
      // ignore if parent already exited
    }
  }

  process.exit(0);
}

app.get('/api/health', async (_req, res) => {
  try {
    await enginePool.init();
    res.json({
      ok: true,
      pid: process.pid,
      ...enginePool.getHealth(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Engine initialization failed',
    });
  }
});

app.post('/api/system/shutdown', (_req, res) => {
  res.json({
    stopping: true,
    message: 'Shutting down OpeningForge server and all Stockfish engine processes.',
  });
  // Flush response cleanly before shutting down
  setTimeout(() => {
    void shutdownAllProcesses();
  }, 150);
});

app.use('/api/openings', openingsRouter);
app.use('/api/engine', engineRouter);
app.use('/api/mistakes', mistakesRouter);
app.use('/api/progress', progressRouter);
app.use('/api/chesscom', chessComRouter);
app.use('/api/coach', coachRouter);
app.use('/api/coach-chat', coachChatRouter);
app.use('/api/repertoire', repertoireRouter);

// Serve built production frontend when client/dist exists (used by OpeningForge.app & npm start)
const clientDistCandidates = [
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(__dirname, '../../../client/dist'),
];
const clientDistDir = clientDistCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

if (clientDistDir) {
  app.use(express.static(clientDistDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[Server Error]', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

async function start() {
  try {
    await enginePool.init();
    const health = enginePool.getHealth();
    console.log(`Stockfish ready: ${health.engineName} (${health.binaryPath})`);
  } catch (err) {
    console.error('Warning: Stockfish failed to initialize on startup:', err);
  }

  httpServer = app.listen(PORT, () => {
    console.log(`OpeningForge listening on http://localhost:${PORT}`);
    if (clientDistDir) {
      console.log(`Serving production UI from ${clientDistDir}`);
    }
  });

  process.on('SIGINT', () => {
    void shutdownAllProcesses();
  });
  process.on('SIGTERM', () => {
    void shutdownAllProcesses();
  });
}

start();
