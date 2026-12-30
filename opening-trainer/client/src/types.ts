export type PlayerColor = 'w' | 'b';
export type MoveClassification = 'book' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export type FeedbackMode = 'coach' | 'test' | 'review';
export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type OpeningCategory = 'e4' | 'd4' | 'flank' | 'gambit';

export interface OpeningMove {
  san: string;
  uci: string;
  comment: string;
}

export interface OpeningWithStats {
  id: string;
  name: string;
  variation: string;
  eco: string;
  recommendedSide: PlayerColor;
  category: OpeningCategory;
  difficulty: Difficulty;
  summary: string;
  keyIdeasWhite: string[];
  keyIdeasBlack: string[];
  commonTraps: string[];
  tabiyaPly: number;
  gmWinRate?: number;
  gmTier?: 'elite' | 'high-win' | 'classic';
  famousGMs?: string[];
  moves: OpeningMove[];
  stats: {
    localSessions: number;
    triedCount: number;
    perfectCount: number;
    avgLocalAccuracy: number | null;
    chessComGames: number;
    chessComWinRate: number | null;
    savedMistakes: number;
  };
}

export interface OpponentStrengthPreset {
  id: string;
  label: string;
  elo: number;
  useLimitStrength: boolean;
  skillLevel?: number;
  movetimeMs: number;
}

export interface WdlScore {
  win: number;
  draw: number;
  loss: number;
}

export interface PvLine {
  multipv: number;
  depth: number;
  scoreCpWhite: number;
  mateWhite: number | null;
  wdlWhite: WdlScore;
  pvUci: string[];
  pvSan: string[];
}

export interface MoveRationale {
  headline: string;
  reasons: string[];
  whatItSetsUp?: string;
}

export interface HintAlternative {
  rank: number;
  moveUci: string;
  moveSan: string;
  scoreCpWhite: number;
  mateWhite: number | null;
  evalGapCp: number;
  winProbGap: number;
  verdict: 'close' | 'slightly_worse' | 'inaccurate' | 'bad';
  whyWorseThanBest: string;
  pvUci: string[];
  pvSan: string[];
}

export interface HintComparison {
  fen: string;
  playerColor: PlayerColor;
  bestMoveUci: string;
  bestMoveSan: string;
  scoreCpWhite: number;
  mateWhite: number | null;
  bestPvUci: string[];
  bestPvSan: string[];
  bestRationale: MoveRationale;
  whyBestSummary: string;
  alternatives: HintAlternative[];
  isBookMove?: boolean;
  bookComment?: string;
}

export interface MoveEvaluation {
  ply: number;
  fenBefore: string;
  fenAfter: string;
  playerColor: PlayerColor;
  playedMoveUci: string;
  playedMoveSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  classification: MoveClassification;
  evalBeforeCpWhite: number;
  evalAfterCpWhite: number;
  mateBeforeWhite: number | null;
  mateAfterWhite: number | null;
  wdlBeforeWhite: WdlScore;
  wdlAfterWhite: WdlScore;
  winProbDrop: number;
  evalDropCp: number;
  accuracy: number;
  explanation: string;
  bookComment?: string;
  isBookMove: boolean;
  refutationPvUci: string[];
  refutationPvSan: string[];
  bestPvUci: string[];
  bestPvSan: string[];
  topLines: PvLine[];
  playedMoveWhy?: MoveRationale;
  bestMoveWhy?: MoveRationale;
  savedMistakeId?: string;
}

export interface PositionalCue {
  theme: string;
  clue: string;
  checklist: string[];
  focusArea: string;
}

export interface DrillStreakStats {
  noHintCurrent: number;
  noHintBest: number;
  withHintCurrent: number;
  withHintBest: number;
}

export interface MistakeCard {
  id: string;
  fen: string;
  normalizedFen: string;
  playerColor: PlayerColor;
  source: 'local' | 'chesscom';
  sourceGameUrl?: string;
  sourceOpponent?: string;
  sourceOpponentElo?: number;
  sourceDate?: string;
  openingId: string;
  openingName: string;
  eco?: string;
  lastOpponentMoveUci?: string;
  lastOpponentMoveSan?: string;
  playedMoveUci: string;
  playedMoveSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  acceptedMovesUci: string[];
  refutationPvUci: string[];
  refutationPvSan: string[];
  bestPvUci: string[];
  bestPvSan: string[];
  classification: 'inaccuracy' | 'mistake' | 'blunder';
  evalDropCp: number;
  winProbDrop: number;
  explanation: string;
  positionalCue?: PositionalCue;
  coachPositionalClue?: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: string;
  lastReviewedAt?: string;
  timesSeen: number;
  timesSolved: number;
  createdAt: string;
}

export interface LocalGameRecord {
  id: string;
  createdAt: string;
  openingId: string;
  openingName: string;
  playerColor: PlayerColor;
  mode: 'drill' | 'play';
  feedbackMode: FeedbackMode;
  opponentPresetId: string;
  opponentElo: number;
  result: 'win' | 'loss' | 'draw' | 'incomplete';
  rated: boolean;
  usedHintsOrUndo: boolean;
  movesUci: string[];
  movesSan: string[];
  evaluations: MoveEvaluation[];
  openingAccuracy: number;
  overallAccuracy: number;
  estimatedOpeningElo: number;
  sparringEloBefore?: number;
  sparringEloAfter?: number;
  mistakesCount: number;
  blundersCount: number;
  inaccuraciesCount: number;
}

export interface ChessComTimeControlStats {
  current?: number;
  best?: number;
  win: number;
  loss: number;
  draw: number;
}

export interface ChessComProfile {
  username: string;
  avatar?: string;
  title?: string;
  url?: string;
  lastSyncedAt: string;
  trainingStartedAt: string;
  stats: {
    rapid?: ChessComTimeControlStats;
    blitz?: ChessComTimeControlStats;
    bullet?: ChessComTimeControlStats;
    daily?: ChessComTimeControlStats;
  };
}

export interface ChessComGameRecord {
  id: string;
  url: string;
  endTime: number;
  dateIso: string;
  timeClass: 'rapid' | 'blitz' | 'bullet' | 'daily' | 'other';
  timeControl: string;
  rated: boolean;
  playerColor: PlayerColor;
  playerRating: number;
  opponentUsername: string;
  opponentRating: number;
  result: 'win' | 'loss' | 'draw';
  resultDetail: string;
  eco: string;
  openingName: string;
  matchedCatalogId?: string;
  pgn: string;
  movesUci: string[];
  movesSan: string[];
  analyzed: boolean;
  analyzedAt?: string;
  openingAccuracy?: number;
  overallAccuracy?: number;
  estimatedOpeningElo?: number;
  evaluations?: MoveEvaluation[];
  mistakesCount?: number;
  blundersCount?: number;
  inaccuraciesCount?: number;
}

export interface OpeningPerformanceStat {
  openingName: string;
  eco: string;
  matchedCatalogId?: string;
  playerColor: PlayerColor;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  avgOpeningAccuracy?: number;
  analyzedGames: number;
  mistakesFound: number;
  source: 'chesscom' | 'local' | 'combined';
}

export interface CoachingRecommendation {
  openingName: string;
  matchedCatalogId?: string;
  playerColor: PlayerColor;
  reason: string;
  games: number;
  winRate: number;
  avgOpeningAccuracy?: number;
  mistakesCount: number;
  priority: 'high' | 'medium';
}

export interface EloSnapshot {
  id: string;
  timestamp: string;
  source: 'trainer_sparring' | 'trainer_opening' | 'chesscom_rapid' | 'chesscom_blitz' | 'chesscom_bullet' | 'chesscom_daily';
  elo: number;
  openingAccuracy?: number;
  openingName?: string;
}

export interface ProgressResponse {
  settings: {
    sparringElo: number;
    sparringGamesPlayed: number;
    trainingStartedAt: string;
    defaultOpponentPresetId: string;
    autoSaveChessComMistakes: boolean;
  };
  summary: {
    sparringElo: number;
    sparringGamesPlayed: number;
    estimatedOpeningElo: number;
    avgOpeningAccuracy: number | null;
    totalLocalGames: number;
    totalChessComGames: number;
    analyzedChessComGames: number;
    totalMistakes: number;
    dueMistakes: number;
    masteredMistakes: number;
    uniqueOpeningsTried: number;
    totalOpeningTries: number;
    totalPerfectRuns: number;
    trainingStartedAt: string;
  };
  chessComProfile: ChessComProfile | null;
  eloHistory: EloSnapshot[];
  chessComTimelines: Record<
    'rapid' | 'blitz' | 'bullet' | 'daily',
    Array<{ timestamp: string; elo: number; result: string; openingName: string }>
  >;
  accuracyTimeline: Array<{
    ts: string;
    acc: number;
    elo: number;
    source: 'local' | 'chesscom';
    openingName?: string;
    blunders?: number;
    mistakes?: number;
  }>;
  openingStats: OpeningPerformanceStat[];
  openingPracticeStats: OpeningPracticeStat[];
  recommendations: CoachingRecommendation[];
  recentLocalGames: LocalGameRecord[];
}

export interface BoardArrow {
  from: string;
  to: string;
  color: 'best' | 'played' | 'refutation' | 'hint';
}

export interface CoachPlaystyleMetrics {
  totalGamesAnalyzedSource: number;
  whiteGames: number;
  whiteWinRate: number;
  blackGames: number;
  blackWinRate: number;
  castleByMove10Rate: number | null;
  castleByMove10WinRate: number | null;
  noCastleByMove10WinRate: number | null;
  earlyOpeningMistakes: number;
  lateOpeningMistakes: number;
  tacticalBlunderShare: number | null;
  recent10WinRate: number | null;
  previous20WinRate: number | null;
  recentRatingDelta: number | null;
  primaryTimeClass: string;
  avgOpeningAccuracy: number | null;
  avgOverallAccuracy: number | null;
  recent10Accuracy: number | null;
  accuracyTrendDelta: number | null;
  blundersPerGame: number | null;
  mistakesPerGame: number | null;
  inaccuraciesPerGame: number | null;
  blunderFreeGameRate: number | null;
  cleanGameRate: number | null;
  analyzedSampleSize: number;
  targetAccuracy: number;
  targetBlunderFreeRate: number;
}

export interface CoachInsightItem {
  title: string;
  detail: string;
  metricBadge: string;
  severity?: 'high' | 'medium' | 'positive';
  matchedCatalogId?: string;
  playerColor?: PlayerColor;
}

export type CoachTaskActionType =
  | 'scan_chesscom'
  | 'drill_opening'
  | 'play_test_game'
  | 'clean_accuracy_game'
  | 'drill_mistakes'
  | 'sync_chesscom';

export interface CoachPlanTask {
  id: string;
  title: string;
  why: string;
  actionType: CoachTaskActionType;
  actionLabel: string;
  targetCount: number;
  currentCount: number;
  completed: boolean;
  manualOverride?: boolean;
  catalogId?: string;
  openingName?: string;
  playerColor?: PlayerColor;
  targetElo?: number;
  targetAccuracy?: number;
}

export interface CoachPlan {
  id: string;
  createdAt: string;
  title: string;
  focusSummary: string;
  baseline: {
    chessComRating: number | null;
    chessComTimeClass: string;
    sparringElo: number;
    openingAccuracy: number | null;
    mistakesSolvedTotal: number;
    localGamesTotal: number;
    chessComGamesTotal: number;
    analyzedChessComTotal: number;
  };
  tasks: CoachPlanTask[];
}

export interface CoachCheckIn {
  id: string;
  timestamp: string;
  headline: string;
  feedback: string;
  nextStep: string;
  planCompletionPct: number;
  chessComRating: number | null;
  openingAccuracy: number | null;
  sparringElo: number;
}

export interface CoachOpeningLeakDetail {
  openingName: string;
  eco: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  avgOpeningAccuracy?: number;
  mistakesCount: number;
  matchedCatalogId?: string;
  coachNote: string;
}

export interface CoachMistakeItem {
  id: string;
  openingName: string;
  playedMoveSan: string;
  bestMoveSan: string;
  classification: 'inaccuracy' | 'mistake' | 'blunder';
  evalDropCp: number;
  explanation: string;
  source: 'local' | 'chesscom';
  sourceGameUrl?: string;
  sourceOpponent?: string;
  repetitions: number;
}

export interface CoachColorBreakdown {
  color: PlayerColor;
  totalGames: number;
  winRate: number;
  avgOpeningAccuracy: number | null;
  openingsToFix: CoachOpeningLeakDetail[];
  topMistakes: CoachMistakeItem[];
}

export interface CoachResponse {
  hasChessCom: boolean;
  chessComUsername: string | null;
  unanalyzedChessComCount: number;
  analyzedChessComCount: number;
  headline: string;
  coachVerdict: string;
  nextBestAction: string;
  metrics: CoachPlaystyleMetrics;
  whiteBreakdown: CoachColorBreakdown;
  blackBreakdown: CoachColorBreakdown;
  strengths: CoachInsightItem[];
  improvements: CoachInsightItem[];
  activePlan: CoachPlan | null;
  archivedPlans: Array<CoachPlan & { archivedAt?: string; finalCompletionPct?: number }>;
  planCompletionPct: number;
  deltasSincePlanStart: {
    ratingDelta: number | null;
    accuracyDelta: number | null;
    mistakesSolvedDelta: number;
    sessionsCompletedDelta: number;
  } | null;
  checkIns: CoachCheckIn[];
  archivedPlansCount: number;
}

export interface CoachChatBoardContext {
  fen: string;
  openingName?: string;
  playerColor?: PlayerColor;
  movesSan?: string[];
  evalSummary?: string;
}

export type VariationSource = 'mainline' | 'catalog-variation' | 'engine-sideline';

export interface RepertoireVariation {
  id: string;
  parentOpeningId: string;
  openingName: string;
  variationName: string;
  eco?: string;
  playerColor: PlayerColor;
  source: VariationSource;
  catalogOpeningId?: string;
  branchPly: number;
  triggerMoveSan?: string;
  triggerMoveUci?: string;
  whyOpponentPlaysIt: string;
  moves: OpeningMove[];
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: string;
  lastReviewedAt?: string;
  timesPlayed: number;
  timesPassed: number;
  bestAccuracy: number;
  createdAt: string;
}

export interface OpeningPracticeStat {
  openingId: string;
  openingName: string;
  variation: string;
  eco: string;
  playerColor: PlayerColor;
  triedCount: number;
  perfectCount: number;
  perfectRate: number;
  lastTriedAt?: string;
  lastPerfectAt?: string;
}

export interface SuggestedVariation {
  parentOpeningId: string;
  openingName: string;
  variationName: string;
  eco?: string;
  playerColor: PlayerColor;
  source: VariationSource;
  catalogOpeningId?: string;
  branchPly: number;
  triggerMoveSan?: string;
  triggerMoveUci?: string;
  whyOpponentPlaysIt: string;
  evalLabel?: string;
  moves: OpeningMove[];
  alreadyAdded: boolean;
  existingVariationId?: string;
}

export interface CoachChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  boardContextSummary?: string;
}

export interface CoachChatState {
  provider: 'agy' | 'gemini_api';
  agyAvailable: boolean;
  agyPath: string | null;
  agyEffort: 'low' | 'medium' | 'high';
  configured: boolean;
  geminiKeyConfigured: boolean;
  fromEnv: boolean;
  keyHint: string | null;
  model: string;
  availableModels: Array<{ id: string; label: string }>;
  messages: CoachChatMessage[];
}

