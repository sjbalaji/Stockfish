import { Router } from 'express';
import {
  buildCoachReport,
  computeCompletionPct,
  createCoachCheckIn,
  evaluatePlanProgress,
  generatePersonalizedPlan,
} from '../coach/coachEngine.js';
import { store } from '../storage/store.js';

export const coachRouter = Router();

coachRouter.get('/', (_req, res) => {
  const report = buildCoachReport(true);
  res.json(report);
});

coachRouter.post('/generate-plan', (_req, res) => {
  const profile = store.getChessComProfile();
  const ccGames = store.getChessComGames();
  const localGames = store.getLocalGames();
  const mistakes = store.getMistakes();
  const settings = store.getSettings();
  const state = store.getCoachState();

  if (state.activePlan) {
    const finalized = evaluatePlanProgress(state.activePlan, ccGames, localGames, mistakes);
    state.archivedPlans.unshift({
      ...finalized,
      archivedAt: new Date().toISOString(),
      finalCompletionPct: computeCompletionPct(finalized),
    });
    state.archivedPlans = state.archivedPlans.slice(0, 30);
  }

  state.activePlan = generatePersonalizedPlan(profile, ccGames, localGames, mistakes, settings);
  store.saveCoachState(state);

  const report = buildCoachReport(false);
  res.json(report);
});

coachRouter.post('/checkin', (_req, res) => {
  const result = createCoachCheckIn();
  res.json(result);
});

coachRouter.post('/tasks/:taskId/toggle', (req, res) => {
  const { taskId } = req.params;
  const state = store.getCoachState();
  if (!state.activePlan) {
    res.status(404).json({ error: 'No active coaching plan found.' });
    return;
  }

  const task = state.activePlan.tasks.find((t) => t.id === taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  task.manualOverride = !task.manualOverride;
  task.completed = task.manualOverride || task.currentCount >= task.targetCount;
  store.saveCoachState(state);

  const report = buildCoachReport(false);
  res.json(report);
});
