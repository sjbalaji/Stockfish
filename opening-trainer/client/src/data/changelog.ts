export type ChangelogCategory = 'Coach' | 'Openings' | 'Mistakes' | 'Drills' | 'Shortcuts';

export interface ChangelogEntry {
  category: ChangelogCategory;
  title: string;
  detail: string;
}

export interface ChangelogRelease {
  version: string;
  previousVersion?: string;
  date: string;
  badge: string;
  summary: string;
  entries: ChangelogEntry[];
}

export const CURRENT_VERSION = 'v0.2.2';
export const LAST_RELEASE_TAG = 'v0.2.1';

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: 'v0.2.2',
    previousVersion: 'v0.2.1',
    date: 'Dec 29, 2026',
    badge: 'New since v0.2.1',
    summary:
      'Dual solve streaks, queue mastery filters, interactive Opening Accuracy trend graph, SM-2 fail fix, and contextual drill move Q&A suggestions.',
    entries: [
      {
        category: 'Coach',
        title: 'Interactive Opening Accuracy Change Graph (Progress & Coach)',
        detail:
          'Added a full SVG line + area chart plotting per-game opening accuracy alongside a 5-game rolling average, goal line, hover inspector (date, opening, blunders/mistakes), and All / Chess.com / Local filters.',
      },
      {
        category: 'Mistakes',
        title: 'Dual Persistent Solve Streaks (No Clue vs. With S Clue)',
        detail:
          'Tracks two streaks + all-time Bests: Streak (No Clue) and Streak (With S Clue). Using H or B before solving—or missing a puzzle—resets both streaks. Relabeled per-card counter to Card Mastery (X/3) and fixed SM-2 so missed puzzles stay Due now instead of In 1d.',
      },
      {
        category: 'Mistakes',
        title: 'Quick Queue Filter Pills (New / Due Reviews / Almost Mastered 2/3)',
        detail:
          'Switch between All, New (0/3), Due Reviews (1–2/3), and Almost Mastered (2/3) right inside Mistake Trainer so you can finish cards 1 solve away from Mastered (3+).',
      },
      {
        category: 'Mistakes',
        title: '"Why is <move> not the best move?" Chat Recommendation Chip',
        detail:
          'Whenever you play a non-best move in Mistake Drill or Guided Drill, automatically surfaces a 1-click Coach Chat suggestion chip explaining its drawback vs. the best move.',
      },
    ],
  },
  {
    version: 'v0.2.1',
    previousVersion: 'v0.2',
    date: 'Dec 27, 2026',
    badge: 'Polish & CI',
    summary:
      'GitHub-ready documentation, CI test workflow, portable macOS app launcher, and synced package version metadata.',
    entries: [
      {
        category: 'Coach',
        title: 'Updated README & Architecture Docs for v0.2.1',
        detail:
          'Documented all 129 openings (118 GM Black), Adaptive Variations, Stitched Coach Fix Queue, Accuracy & Blunder Control, Practice Tracker, Inline Mistake Chat, S Positional Cues, and full keyboard shortcuts.',
      },
      {
        category: 'Shortcuts',
        title: 'Portable macOS App Launcher & GitHub Actions CI',
        detail:
          'Replaced the hardcoded macOS launcher fallback path with a friendly setup prompt and added a GitHub Actions CI workflow running Stockfish build, TypeScript/Vite build, and all automated tests.',
      },
    ],
  },
  {
    version: 'v0.2',
    previousVersion: 'v0.1',
    date: 'Dec 26, 2026',
    badge: 'Major Update',
    summary:
      'Major coaching, variation training, accuracy/blunder control, and mistake-drill ergonomics upgrade.',
    entries: [
      {
        category: 'Openings',
        title: '109 New Grandmaster Black Openings (129 Total, 118 GM Black)',
        detail:
          'Expanded the catalog with high-win-rate GM Black defenses, GM performance score %, famous GM tags, "Top 118 GM Black" quick filter, GM Tier filter, and Highest GM Win % sorting.',
      },
      {
        category: 'Drills',
        title: 'Adaptive Opening Variations & Spaced-Repetition Retesting',
        detail:
          'In Coach Mode, playing the main line accurately unlocks curated GM sibling variations and Stockfish MultiPV opponent sidelines. Schedule retests (10 min, 1 hr, 1d SM-2, 3 days) and run Blind or Surprise Retests.',
      },
      {
        category: 'Coach',
        title: 'Stitched Coach Drill Fix Queue',
        detail:
          'Combines your Coach-diagnosed White & Black opening leaks, real game mistakes, and due variation retests into one continuous playlist with a live sticky queue bar across Coach, Play/Drill, and Mistakes.',
      },
      {
        category: 'Coach',
        title: 'Accuracy & Blunder Control Focus',
        detail:
          'Added Opening Accuracy vs. Target, Recent 10 trend, Blunders/Game (??), Mistakes/Game (?), Blunder-Free Game %, Clean Game %, a 3-Second Blunder Check bar, and an auto-tracked "Play 3 Blunder-Free Games" plan goal.',
      },
      {
        category: 'Openings',
        title: 'Opening Practice Tracker (Tried vs. Perfect)',
        detail:
          'Tracks how many times you tried each opening and how many runs were ★ Perfect across Openings Browser cards, detail views, "Tried Only" filter, "Most Tried" sort, and a dedicated Progress Dashboard table.',
      },
      {
        category: 'Drills',
        title: 'Next Variant Switching (V) in Play / Drill',
        detail:
          'Jump straight to the next catalog variation or saved sideline of the current opening from the Drill Completed banner, action bar, or by pressing V.',
      },
      {
        category: 'Mistakes',
        title: 'Inline Coach Chat Inside the Mistakes Window',
        detail:
          'Ask "Why this move?" or "Explain the best move plan step-by-step" right inside Mistakes — automatically aware of the exact board FEN, Best Line, Refutation, and currently stepped move.',
      },
      {
        category: 'Mistakes',
        title: 'Preprocessed Coach Positional Cues (S, Hidden by Default)',
        detail:
          'Preprocessed all saved mistakes with no-spoiler Coach Chat positional clues ("Without naming the exact best move yet, what tactical or positional idea should White/Black look for in this position?"). Hidden by default and toggled with S.',
      },
      {
        category: 'Shortcuts',
        title: 'Full Keyboard Shortcuts (Q) & No-Spoiler Mistake Flow',
        detail:
          'Previous blunder & eval swing stay hidden until you press P. Added shortcuts: S (Positional Cue), W (Watch Refutation), B (Show Best Line), N (Next drill), V (Next Variant), and Q (Keyboard Shortcuts sheet), plus highlighted opponent last moves.',
      },
    ],
  },
  {
    version: 'v0.1',
    date: 'Dec 25, 2026',
    badge: 'Initial Release',
    summary:
      'Foundation release of OpeningForge powered by native Stockfish, Chess.com sync, SM-2 Mistake Trainer, Personal Coach, AI Chat, and macOS app packaging.',
    entries: [
      {
        category: 'Openings',
        title: 'Dual Native Stockfish Engine & 20 Core Famous Openings',
        detail:
          'Full-strength MultiPV/WDL Analysis worker + Elo-limited Opponent worker (~900–3190 Elo), interactive SVG chessboard, eval bar, and Guided Drill / Coach / Test / Review modes.',
      },
      {
        category: 'Coach',
        title: 'Chess.com Integration, Personal Coach & Local agy Chat',
        detail:
          'Imports Chess.com games, runs SSE Stockfish opening scans, diagnoses White & Black opening leaks, generates auto-tracked improvement plans, and powers Coach Chat via local agy CLI (no API key needed).',
      },
      {
        category: 'Mistakes',
        title: 'SM-2 Spaced-Repetition Mistake Trainer & 4-Move Hints',
        detail:
          'Automatically collects mistakes/blunders for spaced repetition, compares top 4 candidate moves with interactive line previews, refutation stepping, Why-This-Move rationales, and OpeningForge.app + Stop All button.',
      },
    ],
  },
];
