import { Router } from 'express';
import type { AddNodeRequest, UpdateNodeRequest, NodeStatus } from '@trip-engine/shared';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import {
  addNode,
  getNode,
  updateNode,
  deleteNode,
  getNodesForDay,
  getUnplannedNodes,
  scheduleNode,
  unscheduleNode,
} from '../services/contextService.js';
import { isValidTransition, reorderDay } from '../engines/graphEngine.js';
import { refreshTiming } from '../engines/timingEngine.js';
import { checkAutoSkip } from '../engines/adaptationEngine.js';

export const nodesRouter = Router();

// Add node to trip. dayIndex is optional in the body — when omitted the node
// is stored as Unplanned (no day to reorder).
nodesRouter.post('/:tripId/nodes', async (req, res) => {
  try {
    const node = await addNode(req.params.tripId, req.body as AddNodeRequest);
    if (node.dayIndex !== UNPLANNED_DAY) {
      await reorderDay(req.params.tripId, node.dayIndex);
    }
    res.status(201).json(node);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Get nodes for a specific day. Pass ?dayIndex=unplanned (or -2) to fetch
// the Unplanned bucket.
nodesRouter.get('/:tripId/nodes', async (req, res) => {
  try {
    const raw = req.query.dayIndex as string | undefined;
    if (raw === 'unplanned') {
      const nodes = await getUnplannedNodes(req.params.tripId);
      return res.json(nodes);
    }
    const dayIndex = parseInt(raw ?? '0');
    const nodes = await getNodesForDay(req.params.tripId, dayIndex);
    res.json(nodes);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Promote unplanned → day N
nodesRouter.post('/:tripId/nodes/:nodeId/schedule', async (req, res) => {
  try {
    const { dayIndex } = req.body as { dayIndex: number };
    const node = await scheduleNode(req.params.tripId, req.params.nodeId, dayIndex);
    res.json(node);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Demote scheduled → Unplanned
nodesRouter.post('/:tripId/nodes/:nodeId/unschedule', async (req, res) => {
  try {
    const node = await unscheduleNode(req.params.tripId, req.params.nodeId);
    res.json(node);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Get single node
nodesRouter.get('/:tripId/nodes/:nodeId', async (req, res) => {
  try {
    const node = await getNode(req.params.tripId, req.params.nodeId);
    if (!node) return res.status(404).json({ error: 'Node not found' });
    res.json(node);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update node fields
nodesRouter.patch('/:tripId/nodes/:nodeId', async (req, res) => {
  try {
    const { tripId, nodeId } = req.params;
    const updates = req.body as UpdateNodeRequest;
    const node = await updateNode(tripId, nodeId, updates);

    // If structural fields changed, reorder the day
    if (updates.time !== undefined || updates.softBefore !== undefined) {
      await reorderDay(tripId, node.dayIndex);
    }

    res.json(node);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Transition node status
nodesRouter.patch('/:tripId/nodes/:nodeId/status', async (req, res) => {
  try {
    const { tripId, nodeId } = req.params;
    const { status } = req.body as { status: NodeStatus };

    const current = await getNode(tripId, nodeId);
    if (!current) return res.status(404).json({ error: 'Node not found' });

    if (!isValidTransition(current.status, status)) {
      return res.status(400).json({
        error: `Invalid transition: ${current.status} → ${status}`,
      });
    }

    const updated = await updateNode(tripId, nodeId, { status });

    // Event-driven timing triggers
    if (status === 'active' || status === 'done') {
      // Fire and forget — timing refresh is async
      refreshTiming(tripId, nodeId, status).catch(console.error);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Delete node
nodesRouter.delete('/:tripId/nodes/:nodeId', async (req, res) => {
  try {
    const { tripId, nodeId } = req.params;
    const node = await getNode(tripId, nodeId);
    if (!node) return res.status(404).json({ error: 'Node not found' });
    await deleteNode(tripId, nodeId);
    await reorderDay(tripId, node.dayIndex);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Check and trigger auto-skip for overdue nodes
nodesRouter.post('/:tripId/nodes/auto-skip-check', async (req, res) => {
  try {
    const { dayIndex } = req.body as { dayIndex: number };
    const results = await checkAutoSkip(req.params.tripId, dayIndex);
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
