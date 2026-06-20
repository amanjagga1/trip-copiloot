import { Router } from 'express';
import { getTrip } from '../services/contextService.js';

export const planChecksRouter = Router();

planChecksRouter.get('/:tripId/plan-checks', async (req, res) => {
  try {
    const trip = await getTrip(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    res.json({ planChecks: trip.planChecks ?? [] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
