import crypto from 'node:crypto';
import { Router } from 'express';
import {
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  askCoach,
  resolveAgyBinary,
  resolveEffectiveProvider,
  resolveGeminiApiKey,
} from '../coach/geminiChat.js';
import { store } from '../storage/store.js';
import type { CoachChatBoardContext, CoachChatMessage } from '../types.js';

export const coachChatRouter = Router();

function buildConfigStatus() {
  const settings = store.getSettings();
  const agyPath = resolveAgyBinary();
  const agyAvailable = Boolean(agyPath);
  const { apiKey, fromEnv } = resolveGeminiApiKey();
  const provider = resolveEffectiveProvider();
  const keyHint = apiKey ? `••••${apiKey.slice(-4)}` : null;

  return {
    provider,
    agyAvailable,
    agyPath,
    agyEffort: settings.agyEffort || 'low',
    configured: provider === 'agy' ? agyAvailable : Boolean(apiKey),
    geminiKeyConfigured: Boolean(apiKey),
    fromEnv,
    keyHint,
    model: settings.geminiModel || DEFAULT_GEMINI_MODEL,
    availableModels: AVAILABLE_GEMINI_MODELS,
  };
}

coachChatRouter.get('/', (_req, res) => {
  res.json({
    ...buildConfigStatus(),
    messages: store.getCoachChat(),
  });
});

coachChatRouter.post('/config', (req, res) => {
  const { provider, agyEffort, apiKey, model } = req.body as {
    provider?: 'agy' | 'gemini_api';
    agyEffort?: 'low' | 'medium' | 'high';
    apiKey?: string;
    model?: string;
  };
  const patch: Record<string, unknown> = {};

  if (provider === 'agy' || provider === 'gemini_api') {
    patch.chatProvider = provider;
  }
  if (agyEffort === 'low' || agyEffort === 'medium' || agyEffort === 'high') {
    patch.agyEffort = agyEffort;
  }
  if (typeof apiKey === 'string') {
    patch.geminiApiKey = apiKey.trim();
  }
  if (typeof model === 'string' && model.trim()) {
    patch.geminiModel = model.trim();
  }

  store.updateSettings(patch);
  res.json({
    ...buildConfigStatus(),
    messages: store.getCoachChat(),
  });
});

coachChatRouter.post('/message', async (req, res) => {
  const {
    message,
    includeUserProfile = true,
    boardContext,
  } = req.body as {
    message?: string;
    includeUserProfile?: boolean;
    boardContext?: CoachChatBoardContext | null;
  };

  if (!message || !message.trim()) {
    res.status(400).json({ error: 'Please type a question for your coach.' });
    return;
  }

  const trimmed = message.trim();
  const history = store.getCoachChat();

  try {
    const { replyText } = await askCoach({
      message: trimmed,
      history,
      includeUserProfile,
      boardContext,
    });

    const boardSummary = boardContext?.fen
      ? `${boardContext.openingName ?? 'Current board'} (${boardContext.movesSan?.length ?? 0} plies)`
      : undefined;

    const userMsg: CoachChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
      boardContextSummary: boardSummary,
    };

    const modelMsg: CoachChatMessage = {
      id: crypto.randomUUID(),
      role: 'model',
      text: replyText,
      timestamp: new Date().toISOString(),
    };

    const updated = [...history, userMsg, modelMsg];
    store.saveCoachChat(updated);

    res.json({
      reply: modelMsg,
      messages: updated,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Failed to get reply from Coach';
    res.status(400).json({ error: errMsg });
  }
});

coachChatRouter.delete('/', (_req, res) => {
  store.clearCoachChat();
  res.json({ cleared: true, messages: [] });
});
