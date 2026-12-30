# OpeningForge Architecture (`v0.2.2`)

This document describes the system architecture, component boundaries, engine integration, data flow, and security/privacy model of **OpeningForge**.

---

## 1. High-Level System Block Diagram

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (React 19 + TypeScript + Vite + Tailwind v4)"]
        NAV["App Shell & Tab History Stack\n(Back Navigation • Stop All • i Changelog • Q Shortcuts)"]
        OB["OpeningBrowser\n129 Openings (118 GM Black) • Tried/Perfect • W/B Picker"]
        ARENA["TrainingArena\nSVG ChessBoard • EvalBar • EvalChart • Next Variant (V)\nRepertoireVariationsPanel • CoachFixQueueBar"]
        SRS["MistakeTrainer\nSM-2 Queue • S/H/P/W/B/R/N Shortcuts • MistakeMoveChat"]
        COACH["CoachTab\nAccuracy & Blunder Control • Stitched Fix Queue\nWhite vs Black Leaks • Auto-Tracked Plan • Inline SSE Scan"]
        CHAT["CoachChatTab\nMarkdown Chat • Live Board & Profile Context"]
        PROG["ProgressDashboard & ChessComHub\nDual-Series Elo Chart • Practice Tracker • Batch Scanner"]
    end

    subgraph Server["Backend API (Node.js + Express 5 + TypeScript)"]
        ROUTES["REST + SSE Routers\n/api/openings • /api/engine • /api/mistakes • /api/repertoire\n/api/progress • /api/chesscom • /api/coach • /api/coach-chat"]
        STATIC["Static Asset Server\n(Serves client/dist in Prod / Mac App mode)"]

        subgraph Core["Domain Engines"]
            CAT["Opening Catalog & Practice Stats\n129 Curated Lines • Tried/Perfect Aggregator"]
            VAR["Adaptive Variation Discovery\nCatalog Siblings + Stockfish MultiPV Sidelines"]
            CLS["WDL Move Classifier\n& Mistake Explainer"]
            WHY["Move Rationale, Positional Cue\n& 4-Move Hint Engine"]
            ELO["Sparring Elo & CAPS\nOpening Elo Estimator"]
            SM2["SM-2 Spaced Repetition\n(Mistakes & Repertoire Retests)"]
            CENG["Coach Diagnostic Engine\nAccuracy & Blunder Control + Auto-Tracked Plan"]
            CC["Chess.com PubAPI Client\n& Batch Opening Analyzer"]
            AI["Coach Chat & Clue Batcher\n(Local agy CLI / Gemini API)"]
        end

        POOL["Dual Stockfish UCI Pool"]
        STORE[("Atomic JSON Store\nserver/data/*.json\n(Git-Ignored)")]
    end

    subgraph LocalExt["Native Binaries & External APIs"]
        SF_A["Stockfish Analysis Worker\n(Full Strength • MultiPV 3-4 • WDL)"]
        SF_O["Stockfish Opponent Worker\n(Skill Level 0-20 / UCI_Elo 1320-3190)"]
        AGY["Local Antigravity CLI (agy -p)\n(No Separate API Key)"]
        GEM["Google Gemini REST API\n(Optional API Key Fallback)"]
        CCAPI["Chess.com Public Data API\napi.chess.com/pub/player/*"]
    end

    Client <-->|"HTTP JSON & SSE"| ROUTES
    ROUTES --> Core
    Core --> STORE
    CLS --> POOL
    WHY --> POOL
    VAR --> POOL
    CC --> POOL
    POOL <-->|"UCI stdin/stdout"| SF_A
    POOL <-->|"UCI stdin/stdout"| SF_O
    CC <-->|"Read-Only HTTPS"| CCAPI
    AI -->|"child_process.spawn"| AGY
    AI -.->|"Optional HTTPS"| GEM
```

---

## 2. Dual Stockfish UCI Worker Architecture

To avoid blocking user coaching feedback while an opponent move, sideline discovery, or batch game scan runs—and to keep analysis strictly at full strength regardless of opponent Elo—the backend manages **two dedicated persistent Stockfish child processes** ([`server/src/engine/enginePool.ts`](../server/src/engine/enginePool.ts)):

```mermaid
flowchart LR
    REQ["API Request"] --> Q1["Serialized Command Queue\n(UciClient #1)"]
    REQ --> Q2["Serialized Command Queue\n(UciClient #2)"]

    Q1 -->|"Threads=2, Hash=128\nSkill=20, UCI_ShowWDL=true\nMultiPV=3 or 4"| SF1["Analysis Worker\n(../src/stockfish)"]
    Q2 -->|"Threads=1, Hash=64\nUCI_LimitStrength + UCI_Elo\nor Skill Level 0..4"| SF2["Opponent Worker\n(../src/stockfish)"]

    SF1 --> NORM["White-Perspective Normalizer\n(Flips cp, mate, WDL when Black to move)"]
    SF2 --> REPLY["Opponent Move\n(or Book Move if Stay-in-Book ON)"]
```

### Key Invariants
1. **Strict Command Serialization:** Each `UciClient` queues commands sequentially so two `go` searches never interleave stdout lines.
2. **Perspective Normalization:** Stockfish outputs `score cp`, `score mate`, and `wdl W D L` from the side-to-move's perspective. `parseInfoLine` normalizes every evaluation to **White's perspective** (`scoreCpWhite`, `mateWhite`, `wdlWhite`) immediately at parse time.
3. **Graceful Teardown:** `POST /api/system/shutdown` (triggered by the in-app **Stop All** button or `make stop`) sends `quit` and terminates both Stockfish workers plus any active `agy` child process before exiting the Node server.

---

## 3. Move Classification, Hint Comparison & Rationale Pipeline

```mermaid
sequenceDiagram
    participant U as User (ChessBoard)
    participant API as Express /api/engine
    participant SF as Stockfish Analysis Worker
    participant C as Classifier, WhyMove & PositionalCue
    participant S as Mistake Bank (SM-2)

    U->>API: POST /api/engine/evaluate-move (fenBefore, playedMoveUci)
    API->>SF: analyze(fenBefore, MultiPV=3, WDL=on)
    SF-->>API: analysisBefore (Top 3 lines + WDL)
    API->>SF: analyze(fenAfter, MultiPV=3, WDL=on)
    SF-->>API: analysisAfter (Refutation PV + WDL)
    API->>C: Compute ΔE = E_before - E_after & Accuracy %
    C->>C: Generate explanation, playedMoveWhy, bestMoveWhy, positionalCue
    alt Mistake (ΔE > 0.10) or Blunder (ΔE > 0.20 / mate)
        API->>S: Upsert MistakeCard (deduped by normalized FEN + color)
    end
    API-->>U: MoveEvaluation (badge, arrows, refutation PV, why rationale)
```

### WDL Expected Score & Accuracy Math
From Stockfish's native `wdl W D L` (out of 1000), expected score for the moving player is:

$$E = \frac{W + 0.5 \cdot D}{1000}, \quad \Delta E = \max(0, E_{\text{before}} - E_{\text{after}})$$

- **Move Accuracy %:** $\text{Acc} = \text{clamp}\left(103.1668 \cdot e^{-0.04354 \cdot (100 \cdot \Delta E)} - 3.1669,\ 0,\ 100\right)$
- **Classifications:** `Book` (curated catalog match) • `Best` ($\Delta E \le 0.015$ or #1 engine move) • `Good` ($\le 0.05$) • `Inaccuracy` ($\le 0.10$) • `Mistake` ($\le 0.20$, auto-saved) • `Blunder` ($> 0.20$ or mate shift, auto-saved).
- **4-Move Hint Comparison (`POST /api/engine/hint`):** Runs `MultiPV 4`, ranks the #1 choice against `#2`, `#3`, and `#4`, computes eval gaps and opponent replies for each alternative, and returns full `pvUci`/`pvSan` arrays so the UI can run any of the 4 lines directly on the board.

---

## 4. Chess.com Sync, Coach Diagnostics & SM-2 Learning Loop

```mermaid
flowchart LR
    CC["Chess.com PubAPI\n/profile • /stats • /games/archives"] -->|"Cached per month"| SYNC["chesscomGames.json"]
    SYNC -->|"SSE Batch Scan\n(Plies 1–28, reuse analysisAfter)"| SCAN["Stockfish Opening Scanner"]
    SCAN -->|"Auto-extract ? / ??"| BANK["SM-2 Mistake Bank\n(mistakes.json)"]
    SCAN -->|"Accuracy, ??/game, W/D/L"| DIAG["Coach Diagnostic Engine\n(Accuracy & Blunder Control • White vs Black Leaks)"]

    LOCAL["Local Drills, Variations &\nRated Test-Mode Games"] -->|"Tried/Perfect + Sparring Elo"| DIAG
    LOCAL -->|"Auto-extract ? / ??"| BANK

    DIAG --> PLAN["Auto-Tracked Plan &\nStitched Drill Fix Queue"]
    PLAN -->|"1-Click Launch"| TRAIN["Guided Drill / Blind Retest /\nMistake Trainer"]
    BANK -->|"3-Tier Queue:\nNew -> Due -> Done"| TRAIN
    TRAIN -->|"Live Progress & Check-Ins"| DIAG

    DIAG -->|"Injected Context"| CHAT["Chat with Coach & Inline Q&A\n(Local agy CLI / Gemini)"]
```

### Key Performance Optimization in Batch Scanning
When scanning a 14-move opening (28 plies) of a Chess.com game, `analysisAfter` of ply $k$ is identical to `analysisBefore` of ply $k+1$. Reusing the cached analysis object cuts Stockfish evaluations in half (~1–2 seconds per game on Apple Silicon).

---

## 5. REST & SSE API Surface

| Group | Endpoint | Purpose |
| :--- | :--- | :--- |
| **System** | `GET /api/health` | Engine readiness, Stockfish version, server PID |
| | `POST /api/system/shutdown` | Cleanly shuts down Stockfish workers, active `agy`, and Express |
| **Openings** | `GET /api/openings` | 129 curated openings enriched with Tried/Perfect, local & Chess.com stats + Elo presets |
| | `POST /api/openings/:id/attempt` | Records an opening try and upgrades to ★ Perfect on clean completion |
| **Repertoire** | `GET /api/repertoire` | Saved opening main lines & variations with SM-2 due/mastered counts |
| | `POST /api/repertoire/suggest` | Discovers GM catalog sibling variations + Stockfish `MultiPV` sidelines |
| | `POST /api/repertoire`, `/bulk` | Saves one or multiple variations to the spaced-repetition repertoire |
| | `POST /api/repertoire/:id/result` | Records drill / blind retest outcome & schedules next SM-2 or quick delay |
| | `DELETE /api/repertoire/:id` | Removes a saved variation |
| **Engine** | `POST /api/engine/move` | Opponent reply (book move when Stay-in-Book is on, else Elo-limited Stockfish) |
| | `POST /api/engine/evaluate-move` | Live Coach Mode move classification, refutation PV, rationale, and mistake save |
| | `POST /api/engine/hint` | `MultiPV 4` best move vs. 3 alternatives comparison with runnable PVs |
| | `POST /api/engine/explain-move` | Fast `chess.js` rationale (`ⓘ` Why this move?) for any FEN + UCI move |
| | `POST /api/engine/review-game` | Batch review of a finished local game + Sparring/Opening Elo & Perfect tracking |
| **Mistakes** | `GET /api/mistakes`, `GET /api/mistakes/due` | Filterable SM-2 mistake queue (auto-backfills opponent last move & positional cues) |
| | `POST /api/mistakes/:id/attempt` | Validates drill attempt (accepted moves or live Stockfish check) & runs SM-2 |
| | `POST /api/mistakes/:id/coach-clue` | Generates & caches no-spoiler Coach Chat positional clue for a card |
| | `POST /api/mistakes/preprocess-cues`, `/preprocess-coach-clues` | Batch-preprocesses positional cues / Coach Chat clues across all mistakes |
| | `GET /api/mistakes/preprocess-coach-clues/status` | Live status of background Coach Chat clue batching |
| | `DELETE /api/mistakes/:id` | Removes a mistake card |
| **Progress** | `GET /api/progress`, `PATCH /api/progress/settings` | Elo timelines, accuracy trend, Opening Practice Tracker, recommendations |
| **Chess.com** | `POST /api/chesscom/connect`, `/sync`, `/disconnect` | Account linking & incremental monthly archive caching |
| | `GET /api/chesscom/games`, `/games/:id`, `/report` | Imported games and White/Black opening report |
| | `POST /api/chesscom/analyze-game/:id` | Single-game Stockfish opening analysis |
| | `GET /api/chesscom/analyze-batch` (SSE) | Live-streaming batch Stockfish scanner with progress & mistake extraction |
| **Coach** | `GET /api/coach` | Accuracy/blunder telemetry, White/Black leak breakdowns, auto-tracked plan, check-ins |
| | `POST /api/coach/generate-plan`, `/checkin`, `/tasks/:id/toggle` | Plan lifecycle, check-in journal, manual task override |
| **Coach Chat** | `GET /api/coach-chat`, `POST /api/coach-chat/config` | Provider status (`agy` / `gemini_api`) and chat history |
| | `POST /api/coach-chat/message`, `DELETE /api/coach-chat` | Multi-turn context-aware chat & clear history |
| | `POST /api/coach-chat/ask-position` | Stateless per-puzzle Q&A powering the inline Mistakes window Coach Chat |

---

## 6. Directory Layout

```text
opening-trainer/
├── Makefile                    # install, build, test, dev, start, stop, mac-app, clean
├── README.md                   # Quickstart, features, keyboard shortcuts
├── .gitignore                  # Excludes server/data/, node_modules/, dist/, .env*
├── package.json                # Root scripts (dev, build, test, start)
├── stop-app.sh                 # CLI graceful shutdown helper
├── docs/
│   └── ARCHITECTURE.md         # This architecture specification
├── OpeningForge.app/           # Native macOS app launcher bundle + custom .icns
├── server/
│   ├── src/
│   │   ├── index.ts            # Express server, static serving, graceful shutdown
│   │   ├── types.ts            # Shared backend domain types
│   │   ├── engine/             # uciClient.ts, enginePool.ts
│   │   ├── openings/           # catalog.ts, gmBlackCatalog.ts (129 lines), practiceStats.ts
│   │   ├── repertoire/         # variations.ts (catalog siblings + Stockfish sidelines + SM-2)
│   │   ├── analysis/           # classifier.ts, explainer.ts, whyMove.ts, positionalCue.ts
│   │   ├── rating/             # elo.ts
│   │   ├── srs/                # sm2.ts
│   │   ├── chesscom/           # client.ts, analyzer.ts
│   │   ├── coach/              # coachEngine.ts, geminiChat.ts, coachPositionalClues.ts
│   │   ├── storage/            # store.ts (atomic JSON persistence)
│   │   ├── routes/             # Express route handlers
│   │   └── **/*.test.ts        # Unit + live Stockfish integration tests (12 tests)
│   └── data/                   # [GIT-IGNORED] Local user data & secrets
└── client/
    └── src/
        ├── App.tsx             # Navigation shell, history stack, Fix Queue, Changelog (i), Keys (Q)
        ├── api/client.ts       # Typed REST client
        ├── data/changelog.ts   # Version release notes displayed in top-right (i) modal
        ├── utils/              # whyBadHint.ts, coachFixQueue.ts
        └── components/         # ChessBoard, pieces, EvalBar, EvalChart, OpeningBrowser,
                                # TrainingArena, RepertoireVariationsPanel, CoachFixQueueBar,
                                # HintCard, WhyMoveButton, MistakeTrainer, MistakeMoveChat,
                                # ProgressDashboard, ChessComHub, CoachTab, CoachChatTab
```

---

## 7. Security & Privacy Model

- **Zero Personal Data in Git:** `server/data/` (containing Chess.com profiles, imported games, saved mistakes, repertoire schedules, attempt stats, Elo history, coach journals, chat transcripts, and any optional Gemini API key) is explicitly ignored in `.gitignore`.
- **No Cloud Backend:** The app runs solely on `localhost`. Outbound calls go only to:
  1. `api.chess.com/pub/` (public, read-only, no credentials) when the user explicitly syncs.
  2. Local `agy` CLI (using the user's existing local Antigravity login) or `generativelanguage.googleapis.com` (only if the user configures a Gemini API key).
- **Atomic File Writes:** All JSON writes in `store.ts` write to a temporary file and atomically rename (`fs.renameSync`) to prevent partial-write corruption.
- **Clean Process Lifecycle:** `OpeningForge.app` runs a single production Node process serving both API and static UI, and `POST /api/system/shutdown` guarantees zero orphaned Stockfish or `agy` processes.
