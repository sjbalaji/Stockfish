# OpeningForge — Stockfish Chess Opening Trainer

**OpeningForge** is a local-first chess opening trainer powered by your compiled native **Stockfish** binary, integrated with the **Chess.com Public Data API**, **SM-2 spaced repetition**, and an interactive **Coach Chat** (powered by local Antigravity `agy` CLI or Gemini API).

All personal data (imported games, mistakes, rating history, coach plans, chat history, and optional API keys) stays **100% local** in `server/data/` and is excluded from Git.

---

## Key Features

- **20 Famous Openings (White & Black):** Guided book drills and live sparring against Stockfish from Move 1 or the key tabiya, with explicit **Play as White / Play as Black** selection.
- **Coach, Test & Review Modes:** Toggle between real-time coaching (WDL move badges, best-move/blunder arrows, interactive refutation stepping, `Retry`), spoiler-free rated **Test Mode**, and clickable **Post-Game Review**.
- **`ⓘ` Why This Move? & 4-Move Hint Comparison:** Click `ⓘ` on any move to see concrete chess reasons it makes sense; click **Hint (`H`)** to compare the **#1 move against 3 alternatives** via `MultiPV 4` and **run any line directly on the board**.
- **SM-2 Spaced-Repetition Mistake Trainer:** Automatically captures mistakes & blunders from both local play and scanned Chess.com games, starts from **never-tried (`New`)** items, moves **done** items to the bottom of the queue, and includes non-spoiler **Text Hints**, **`Why {move} Fails`** refutation stepping, and **`Retry Drill`**.
- **Personal Coach & Chess.com Analyzer:** Connects via public Chess.com username (no password needed), runs live SSE Stockfish opening scans on past games, diagnoses **White ♔ vs. Black ♚** opening leaks and castling habits, generates an auto-tracked training plan, and maintains a **Coach Feedback Journal**.
- **Chat with Coach:** Conversational chess coach using your local signed-in `agy` CLI (no separate API key needed) or an optional Gemini API key, automatically aware of your Chess.com stats, mistakes, plan, and currently open board position.
- **macOS App & One-Click Shutdown:** Double-clickable `OpeningForge.app` and an in-app **Stop All** button that cleanly terminates both Stockfish workers and the server.

---

## Quick Start

### Prerequisites
- Node.js 20+ (`npm`)
- Compiled Stockfish binary at `../src/stockfish` (or run `make build-stockfish`)
- *(Optional)* Local `agy` CLI signed in (`agy login`) for zero-key **Chat with Coach**

### Build & Run with `make`
```bash
cd opening-trainer
make install    # Install root, server, and client dependencies
make build      # Compile Stockfish (if needed), TypeScript server, and Vite UI
make test       # Run unit & live Stockfish integration tests
make start      # Serve production app at http://localhost:3001
```

### Run as a macOS App
```bash
make mac-app
open OpeningForge.app
```
You can copy `OpeningForge.app` to `/Applications` or drag it to your Dock.

### Development Mode (Hot Reload)
```bash
make dev        # API on :3001 + Vite dev server on :5173
```

### Stop All Processes
- Click the red **Stop All** button in the app header, **or** run:
  ```bash
  make stop
  ```

---

## Keyboard Shortcuts

| Context | Key | Action |
| :--- | :---: | :--- |
| Game Review / Play / Line Preview | `←` / `→` | Step move backward / forward |
| Game Review / Play | `↑` / `Home`, `↓` / `End` | Jump to start / latest move |
| Refutation / Line Preview | `Esc` | Exit preview and return to game/puzzle |
| Drill / Coach Mode | `H` / `h` | Toggle Hint (arrow + 4-move comparison) |
| Drill / Coach Mode | `R` / `r` | Reset / Retry drill |
| Mistake Trainer | `P` / `p` | Toggle red arrow for previously played bad move + why it was bad |

---

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full system block diagrams, dual Stockfish UCI worker architecture, WDL classification math, SM-2 scheduling, Chess.com SSE batch scanning, and API contracts.

---

## Privacy & Local Storage

All user data is stored locally under `server/data/` (ignored by `.gitignore`):
- `chesscomProfile.json`, `chesscomGames.json` — synced public Chess.com profile & games
- `games.json`, `eloHistory.json` — local training sessions & Elo snapshots
- `mistakes.json` — SM-2 spaced-repetition mistake bank
- `coachState.json`, `coachChat.json` — Coach plans, check-in journal, and chat history
- `settings.json` — Elo baseline, provider preferences, and optional Gemini API key
