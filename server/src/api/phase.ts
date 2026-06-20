import { Router } from 'express';
import { computePhase } from '../engines/phaseEngine.js';
import { cantDo } from '../engines/adaptationEngine.js';
import type { CantDoRequest } from '@trip-engine/shared';
import { computeWhatNext } from '../engines/whatNextEngine.js';

export const phaseRouter = Router();

// Get current phase + prompts + auto-created nodes
phaseRouter.get('/:tripId/phase', async (req, res) => {
  try {
    const result = await computePhase(req.params.tripId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// What's Next — core home screen endpoint
phaseRouter.get('/:tripId/whats-next', async (req, res) => {
  try {
    const { tripId } = req.params;
    const time = req.query.time as string | undefined;
    const lat = req.query.lat ? parseFloat(req.query.lat as string) : undefined;
    const lng = req.query.lng ? parseFloat(req.query.lng as string) : undefined;

    const result = await computeWhatNext(tripId, { time, location: lat && lng ? { lat, lng } : undefined });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Can't do this — user drops out of a node
phaseRouter.post('/:tripId/nodes/:nodeId/cant-do', async (req, res) => {
  try {
    const result = await cantDo(req.params.tripId, req.params.nodeId, req.body as CantDoRequest);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
