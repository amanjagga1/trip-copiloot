import { Router } from 'express';
import { getSuggestions, suppressSuggestion } from '../services/suggestionService.js';

export const suggestionsRouter = Router();

// Get suggestions for a trip day
suggestionsRouter.get('/:tripId/suggestions', async (req, res) => {
  try {
    const { tripId } = req.params;
    const dayIndex = parseInt(req.query.dayIndex as string ?? '0');
    const triggerType = (req.query.triggerType as 'gap' | 'manual') ?? 'manual';
    const userId = req.query.userId as string;

    const suggestions = await getSuggestions({ tripId, dayIndex, triggerType, userId });
    res.json(suggestions);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Suppress a suggestion (user said "Not interested")
suggestionsRouter.post('/:tripId/suggestions/:suggestionId/suppress', async (req, res) => {
  try {
    await suppressSuggestion(req.params.tripId, req.params.suggestionId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
