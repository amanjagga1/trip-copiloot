import { Router } from 'express';
import type { AnchorChangeRequest } from '@trip-engine/shared';
import { changeAnchor } from '../engines/recoveryEngine.js';

export const recoveryRouter = Router();

// POST /trips/:id/recovery/anchor-change
// Body: { anchorType: 'hotel' | 'airport', newValue: string, newCoords?: GeoCoords }
recoveryRouter.post('/:tripId/recovery/anchor-change', async (req, res) => {
  try {
    const result = await changeAnchor(req.params.tripId, req.body as AnchorChangeRequest);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
