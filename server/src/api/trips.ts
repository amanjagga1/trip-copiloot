import { Router } from 'express';
import type { CreateTripRequest } from '@trip-engine/shared';
import {
  createTrip,
  getTrip,
  updateTrip,
  getTripsForUser,
  getNodesForTrip,
  getPreferences,
  updateGlobalPreferences,
  updateTripPreferences,
} from '../services/contextService.js';
import { orderNodes, detectConflicts } from '../engines/graphEngine.js';
import { computePhase } from '../engines/phaseEngine.js';

export const tripsRouter = Router();

// Create trip
tripsRouter.post('/', async (req, res) => {
  try {
    const body = req.body as CreateTripRequest;
    const trip = await createTrip(body);
    // Kick off phase engine to auto-create prep nodes
    await computePhase(trip.id);
    res.status(201).json(trip);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// List trips for user
tripsRouter.get('/', async (req, res) => {
  try {
    const { userId } = req.query as { userId: string };
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const trips = await getTripsForUser(userId);
    res.json(trips);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Get single trip
tripsRouter.get('/:tripId', async (req, res) => {
  try {
    const trip = await getTrip(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    res.json(trip);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update trip
tripsRouter.patch('/:tripId', async (req, res) => {
  try {
    const trip = await updateTrip(req.params.tripId, req.body);
    res.json(trip);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Get full ordered graph for a trip
tripsRouter.get('/:tripId/graph', async (req, res) => {
  try {
    const nodes = await getNodesForTrip(req.params.tripId);
    const ordered = orderNodes(nodes);
    const conflicts = detectConflicts(nodes);

    // Group by dayIndex. orderNodes returns only top-level nodes (sub-nodes
    // are nested under their parent, not ordered on the day timeline), so
    // append sub-nodes explicitly — the client needs them to render
    // sub-activities. They inherit their parent's dayIndex, so they land on
    // the same day; the client re-separates them by parentId.
    const byDay: Record<number, typeof ordered> = {};
    for (const node of ordered) {
      if (!byDay[node.dayIndex]) byDay[node.dayIndex] = [];
      byDay[node.dayIndex].push(node);
    }
    for (const node of nodes) {
      if (!node.parentId) continue;
      if (!byDay[node.dayIndex]) byDay[node.dayIndex] = [];
      byDay[node.dayIndex].push(node);
    }

    res.json({ byDay, conflicts });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Get preferences (merged global + trip)
tripsRouter.get('/:tripId/preferences', async (req, res) => {
  try {
    const { userId } = req.query as { userId: string };
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const prefs = await getPreferences(req.params.tripId, userId);
    res.json(prefs);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update trip-level preferences
tripsRouter.patch('/:tripId/preferences/trip', async (req, res) => {
  try {
    await updateTripPreferences(req.params.tripId, req.body);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update global preferences
tripsRouter.patch('/preferences/global', async (req, res) => {
  try {
    const { userId } = req.body as { userId: string };
    if (!userId) return res.status(400).json({ error: 'userId required' });
    await updateGlobalPreferences(userId, req.body);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
