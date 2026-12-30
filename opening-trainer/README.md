# OpeningForge — Stockfish Chess Opening Trainer (`v0.2.2`)

**OpeningForge** is a local-first chess opening trainer powered by your compiled native **Stockfish** binary, integrated with the **Chess.com Public Data API**, **SM-2 spaced repetition**, **adaptive variation training**, and an interactive **Coach Chat** (powered by local Antigravity `agy` CLI or Gemini API).

All personal data (imported games, mistakes, rating history, opening variations, practice counts, coach plans, chat history, and optional API keys) stays **100% local** in `server/data/` and is excluded from Git.

---

## Key Features

- **129 Curated Openings (118 Grandmaster Black Defenses + Core White Repertoire):** Includes GM performance win-rate badges, GM Tier filters, famous GM tags, `Top 118 GM Black` quick filter, `Sort: Highest GM Win %`, `Play as White / Play as Black` selection, and Move 1 or Key Tabiya starts.
- **Adaptive Opening Variations & Spaced-Repetition Retesting (Coach Mode):** Playing the main line accurately auto-unlocks curated GM sibling variations and dynamic Stockfish `MultiPV` opponent sidelines. Schedule retests (`10 min`, `1 hr`, `1d SM-2`, `3 days`) and run **Blind Retests** or **Surprise Retests** with live due badges.
- **Opening Practice Tracker (`Tried` vs. `★ Perfect`) & Next Variant (`V`):** Tracks how many times you've tried each opening and how many runs were perfect across Openings Browser cards, `Tried Only` / `Most Tried` views, and a dedicated Progress Dashboard table. Press **`V`** in Play/Drill to advance to the next variant of the current opening.
- **Coach, Test & Review Modes:** Toggle between real-time coaching (WDL move badges, best-move/blunder arrows, interactive refutation stepping, `Retry`), spoiler-free rated **Test Mode**, and clickable **Post-Game Review**.
- **`ⓘ` Why This Move? & 4-Move Hint Comparison:** Click `ⓘ` on any move to see concrete chess reasons it makes sense; press **`H`** to compare the **#1 move against 3 alternatives** via `MultiPV 4` and **run any line directly on the board**.
- **SM-2 Spaced-Repetition Mistake Trainer + Inline Coach Chat:**
  - Automatically captures mistakes & blunders from both local play and scanned Chess.com games, prioritizes **never-tried (`New`)** items, and moves **done** items to the bottom.
  - **No-Spoiler Default**: Hides your previous blunder & eval swing until you press **`P`** (red arrow + why it was bad), and hides preprocessed **Coach Chat Positional Cues** until you press **`S`**.
  - **Inline Coach Chat**: Ask *"Why this move?"* or *"Explain the best move plan step-by-step"* right inside the Mistakes window — automatically aware of the exact FEN, Best Line (`B`), Refutation (`W`), and currently stepped move.
- **Personal Coach, Accuracy & Blunder Control, & Stitched Fix Queue:**
  - Connects via public Chess.com username (no password needed), runs live SSE Stockfish opening scans, diagnoses **White ♔ vs. Black ♚** leaks, and tracks **Opening Accuracy vs. Target**, **Blunders/Game (`??`)**, **Mistakes/Game (`?`)**, **Blunder-Free Game %**, and **Castling ≤ Move 10**.
  - **Stitched Coach Drill Fix Queue**: Flows continuously through your opening leaks, real game mistakes, and due variation retests with a sticky live queue bar across Coach, Play/Drill, and Mistakes.
- **Chat with Coach:** Conversational chess coach using your local signed-in `agy` CLI (no separate API key needed) or an optional Gemini API key, automatically aware of your Chess.com stats, accuracy/blunder goals, mistakes, plan, and live board position.
- **macOS App, Top-Right Changelog (`i`) & One-Click Shutdown:** Double-clickable `OpeningForge.app`, in-app **`i`** version changelog, **`Q`** keyboard shortcuts cheat sheet, and **Stop All** button that cleanly terminates both Stockfish workers and the server.

---

## Quick Start

### Prerequisites
- Node.js 20+ (`npm`)
- Compiled Stockfish binary at `../src/stockfish` (or run `make build-stockfish`, or set `STOCKFISH_PATH`)
- *(Optional)* Local `agy` CLI signed in (`agy login`) for zero-key **Chat with Coach** and Coach positional cues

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

Press **`Q`** anywhere in the app to open the live Keyboard Shortcuts cheat sheet.

| Context | Key | Action |
| :--- | :---: | :--- |
| Global | `Q` / `q` | Toggle Keyboard Shortcuts modal |
| Game Review / Play / Line Preview | `←` / `→` | Step move backward / forward |
| Game Review / Play | `↑` / `Home`, `↓` / `End` | Jump to start / latest move |
| Refutation / Line Preview | `Esc` | Exit preview and return to game/puzzle |
| Play / Drill (Coach Mode) | `H` / `h` | Toggle 4-move Hint comparison + arrow |
| Play / Drill (Coach Mode) | `W` / `w` | Toggle Show Refutation line |
| Play / Drill (Coach Mode) | `B` / `b` | Toggle Show Best continuation on board |
| Play / Drill (Coach Mode) | `R` / `r` | Retry / undo last move (or restart finished drill) |
| Play / Drill (Coach Mode) | `V` / `v` | Move to Next Variant of the current opening |
| Mistake Trainer | `S` / `s` | Toggle preprocessed no-spoiler Coach Positional Cue |
| Mistake Trainer | `H` / `h` | Toggle Hint (arrow + 4-move comparison) |
| Mistake Trainer | `P` / `p` | Toggle previously played blunder info, red arrow & why it was bad |
| Mistake Trainer | `W` / `w` | Toggle Watch Refutation / Why Old Move Fails |
| Mistake Trainer | `B` / `b` | Toggle Show Best Line on board |
| Mistake Trainer | `R` / `r` | Reset / Retry current drill |
| Mistake Trainer | `N` / `n` | Move to Next drill |

---

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full system block diagrams, dual Stockfish UCI worker architecture, WDL classification math, SM-2 scheduling, adaptive variation discovery, Chess.com SSE batch scanning, and REST/SSE API contracts.

---

## Privacy & Local Storage

All user data is stored locally under `server/data/` (ignored by `.gitignore`):
- `chesscomProfile.json`, `chesscomGames.json` — synced public Chess.com profile & games
- `games.json`, `eloHistory.json` — local training sessions & Elo snapshots
- `openingAttempts.json` — per-opening Tried vs. Perfect practice counts
- `repertoire.json` — saved opening variations & spaced-repetition retest schedules
- `mistakes.json` — SM-2 spaced-repetition mistake bank + preprocessed Coach positional cues
- `coachState.json`, `coachChat.json` — Coach plans, check-in journal, and chat history
- `settings.json` — Elo baseline, provider preferences, and optional Gemini API key

---

## License

This folder sits alongside **Stockfish** (GPLv3) and communicates with the compiled Stockfish binary strictly over the UCI stdin/stdout protocol.
