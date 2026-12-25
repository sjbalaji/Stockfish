import type {
  ChessComGameRecord,
  ChessComProfile,
  CoachChatBoardContext,
  CoachChatMessage,
  CoachChatState,
  CoachCheckIn,
  CoachResponse,
  FeedbackMode,
  HintComparison,
  LocalGameRecord,
  MistakeCard,
  MoveEvaluation,
  MoveRationale,
  OpeningPerformanceStat,
  OpeningWithStats,
  OpponentStrengthPreset,
  PlayerColor,
  ProgressResponse,
  CoachingRecommendation,
} from '../types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health() {
    return request<{ ok: boolean; ready: boolean; engineName: string; binaryPath: string | null }>(
      '/api/health',
    );
  },

  shutdown() {
    return request<{ stopping: boolean; message: string }>('/api/system/shutdown', {
      method: 'POST',
    });
  },

  getOpenings() {
    return request<{ openings: OpeningWithStats[]; opponentPresets: OpponentStrengthPreset[] }>(
      '/api/openings',
    );
  },

  getEngineMove(body: {
    fen: string;
    presetId: string;
    openingId?: string;
    movesUci: string[];
    stayInBook: boolean;
  }) {
    return request<{
      moveUci: string;
      moveSan: string;
      isBook: boolean;
      bookComment?: string;
      fenAfter: string;
    }>('/api/engine/move', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  evaluateMove(body: {
    ply: number;
    fenBefore: string;
    playedMoveUci: string;
    movesUciBefore: string[];
    openingId?: string;
    openingName?: string;
    depth?: number;
    autoSaveMistake?: boolean;
  }) {
    return request<{ evaluation: MoveEvaluation }>('/api/engine/evaluate-move', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  explainMove(body: {
    fenBefore: string;
    moveUci: string;
    pvSan?: string[];
    bookComment?: string;
  }) {
    return request<{ rationale: MoveRationale }>('/api/engine/explain-move', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getHint(body: { fen: string; openingId?: string; movesUci?: string[]; depth?: number }) {
    return request<{ hint: HintComparison }>('/api/engine/hint', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  reviewGame(body: {
    openingId?: string;
    openingName?: string;
    playerColor: PlayerColor;
    mode: 'drill' | 'play';
    feedbackMode: FeedbackMode;
    opponentPresetId: string;
    result: 'win' | 'loss' | 'draw' | 'incomplete';
    usedHintsOrUndo: boolean;
    movesUci: string[];
    existingEvaluations?: MoveEvaluation[];
    depth?: number;
  }) {
    return request<{ game: LocalGameRecord; eloDelta: number; currentSparringElo: number }>(
      '/api/engine/review-game',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  getMistakes(params?: { source?: string; color?: string; classification?: string }) {
    const qs = new URLSearchParams();
    if (params?.source) qs.set('source', params.source);
    if (params?.color) qs.set('color', params.color);
    if (params?.classification) qs.set('classification', params.classification);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{
      mistakes: MistakeCard[];
      dueCount: number;
      masteredCount: number;
      totalCount: number;
    }>(`/api/mistakes${suffix}`);
  },

  saveMistake(body: Partial<MistakeCard>) {
    return request<{ mistake: MistakeCard }>('/api/mistakes', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  attemptMistake(id: string, moveUci: string, usedHint = false) {
    return request<{
      passed: boolean;
      feedback: string;
      attemptedSan: string;
      mistake: MistakeCard;
    }>(`/api/mistakes/${encodeURIComponent(id)}/attempt`, {
      method: 'POST',
      body: JSON.stringify({ moveUci, usedHint }),
    });
  },

  deleteMistake(id: string) {
    return request<{ deleted: boolean }>(`/api/mistakes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getProgress() {
    return request<ProgressResponse>('/api/progress');
  },

  updateSettings(patch: {
    sparringElo?: number;
    defaultOpponentPresetId?: string;
    autoSaveChessComMistakes?: boolean;
  }) {
    return request<{ settings: ProgressResponse['settings'] }>('/api/progress/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  connectChessCom(username: string, monthsBack = 6) {
    return request<{ profile: ChessComProfile; newlyImportedCount: number; totalGames: number }>(
      '/api/chesscom/connect',
      {
        method: 'POST',
        body: JSON.stringify({ username, monthsBack }),
      },
    );
  },

  syncChessCom(monthsBack = 6) {
    return request<{ profile: ChessComProfile; newlyImportedCount: number; totalGames: number }>(
      '/api/chesscom/sync',
      {
        method: 'POST',
        body: JSON.stringify({ monthsBack }),
      },
    );
  },

  disconnectChessCom() {
    return request<{ disconnected: boolean }>('/api/chesscom/disconnect', { method: 'POST' });
  },

  getChessComGames(params?: { timeClass?: string; color?: string; analyzed?: string; search?: string }) {
    const qs = new URLSearchParams();
    if (params?.timeClass) qs.set('timeClass', params.timeClass);
    if (params?.color) qs.set('color', params.color);
    if (params?.analyzed) qs.set('analyzed', params.analyzed);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ totalMatching: number; games: ChessComGameRecord[] }>(`/api/chesscom/games${suffix}`);
  },

  getChessComGame(id: string) {
    return request<{ game: ChessComGameRecord }>(`/api/chesscom/games/${encodeURIComponent(id)}`);
  },

  getChessComReport() {
    return request<{ stats: OpeningPerformanceStat[]; recommendations: CoachingRecommendation[] }>(
      '/api/chesscom/report',
    );
  },

  analyzeChessComGame(id: string, fullGame = false) {
    return request<{ game: ChessComGameRecord; extractedMistakesCount: number }>(
      `/api/chesscom/analyze-game/${encodeURIComponent(id)}`,
      {
        method: 'POST',
        body: JSON.stringify({ fullGame }),
      },
    );
  },

  getCoach() {
    return request<CoachResponse>('/api/coach');
  },

  generateCoachPlan() {
    return request<CoachResponse>('/api/coach/generate-plan', { method: 'POST' });
  },

  createCoachCheckIn() {
    return request<{ checkIn: CoachCheckIn; report: CoachResponse }>('/api/coach/checkin', {
      method: 'POST',
    });
  },

  toggleCoachTask(taskId: string) {
    return request<CoachResponse>(`/api/coach/tasks/${encodeURIComponent(taskId)}/toggle`, {
      method: 'POST',
    });
  },

  getCoachChat() {
    return request<CoachChatState>('/api/coach-chat');
  },

  saveCoachChatConfig(body: {
    provider?: 'agy' | 'gemini_api';
    agyEffort?: 'low' | 'medium' | 'high';
    apiKey?: string;
    model?: string;
  }) {
    return request<CoachChatState>('/api/coach-chat/config', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  sendCoachChatMessage(body: {
    message: string;
    includeUserProfile?: boolean;
    boardContext?: CoachChatBoardContext | null;
  }) {
    return request<{ reply: CoachChatMessage; messages: CoachChatMessage[] }>(
      '/api/coach-chat/message',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  clearCoachChat() {
    return request<{ cleared: boolean; messages: CoachChatMessage[] }>('/api/coach-chat', {
      method: 'DELETE',
    });
  },
};
