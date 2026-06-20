import { Router } from 'express';
import { refreshTiming, propagateDelay } from '../engines/timingEngine.js';

export const timingRouter = Router();

// Manually refresh timing for a trip (e.g. on app open)
timingRouter.post('/:tripId/timing/refresh', async (req, res) => {
  try {
    const { nodeId, trigger } = req.body as { nodeId: string; trigger: 'app_open' | 'location_change' };
    const result = await refreshTiming(req.params.tripId, nodeId, trigger);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Propagate a delay downstream
timingRouter.post('/:tripId/timing/propagate-delay', async (req, res) => {
  try {
    const { nodeId, delayMinutes } = req.body as { nodeId: string; delayMinutes: number };
    const result = await propagateDelay(req.params.tripId, nodeId, delayMinutes);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
