import type { TripNode, NodeStatus } from '@trip-engine/shared';
import { getStore } from '../storage/index.js';

// ─── Confidence Scoring ───────────────────────────────────────────────────────

export function computeConfidence(node: Partial<TripNode>): number {
  // prep + note nodes are always high-confidence (they don't need location/time)
  if (node.type === 'prep' || node.type === 'note') return 0.95;

  let score = 0.3; // base
  if (node.title && node.title.trim().length > 0) score += 0.1;
  if (node.location?.name) score += 0.25;
  if (node.location?.coords) score += 0.1;
  if (node.time?.preferred) score += 0.15;
  if (node.time?.window) score += 0.1;

  return Math.min(parseFloat(score.toFixed(2)), 1.0);
}

// ─── Ordering ─────────────────────────────────────────────────────────────────

// Returns top-level nodes in execution order for a given day, respecting softBefore.
// Sub-nodes (parentId set, type='note') are excluded — they're ordered within
// their parent and rendered nested in the UI, not on the day timeline.
// Uses a topological sort; skipped nodes are treated as satisfied.
export function orderNodes(nodes: TripNode[]): TripNode[] {
  const topLevel = nodes.filter(n => !n.parentId);
  const byId = new Map(topLevel.map(n => [n.id, n]));
  const visited = new Set<string>();
  const result: TripNode[] = [];

  function visit(node: TripNode) {
    if (visited.has(node.id)) return;
    // Visit softBefore prerequisites first (if they exist and are not done/skipped)
    for (const prereqId of node.softBefore) {
      const prereq = byId.get(prereqId);
      if (prereq && prereq.status !== 'done' && prereq.status !== 'skipped') {
        visit(prereq);
      }
    }
    visited.add(node.id);
    result.push(node);
  }

  // Sort by time window start as primary ordering hint before topological pass
  const timeSorted = [...topLevel].sort((a, b) => {
    const ta = a.time?.window?.[0] ?? a.time?.preferred ?? '';
    const tb = b.time?.window?.[0] ?? b.time?.preferred ?? '';
    return ta.localeCompare(tb) || a.order - b.order;
  });

  for (const node of timeSorted) {
    visit(node);
  }

  return result;
}

// Returns the sub-nodes (notes) for a given parent, ordered by their `order`.
export function orderSubNodes(allNodes: TripNode[], parentId: string): TripNode[] {
  return allNodes
    .filter(n => n.parentId === parentId)
    .sort((a, b) => a.order - b.order);
}

// ─── Conflict Detection ───────────────────────────────────────────────────────

export interface NodeConflict {
  nodeA: string;
  nodeB: string;
  reason: string;
}

export function detectConflicts(nodes: TripNode[]): NodeConflict[] {
  const conflicts: NodeConflict[] = [];
  const pending = nodes.filter(n => n.status === 'pending' || n.status === 'active');

  for (let i = 0; i < pending.length; i++) {
    for (let j = i + 1; j < pending.length; j++) {
      const a = pending[i];
      const b = pending[j];
      if (a.time?.preferred && b.time?.preferred && a.time.preferred === b.time.preferred) {
        conflicts.push({
          nodeA: a.id,
          nodeB: b.id,
          reason: `Both scheduled at ${a.time.preferred}`,
        });
      }
    }
  }

  return conflicts;
}

// ─── Status Transitions ───────────────────────────────────────────────────────

const validTransitions: Record<NodeStatus, NodeStatus[]> = {
  pending: ['active', 'skipped'],
  active: ['done', 'skipped'],
  done: [],
  skipped: ['pending'], // can reopen
};

export function isValidTransition(from: NodeStatus, to: NodeStatus): boolean {
  return validTransitions[from]?.includes(to) ?? false;
}

// ─── Reorder persisted nodes ──────────────────────────────────────────────────

// Re-runs ordering and writes `order` field back to the store for all pending/active nodes in the day.
export async function reorderDay(tripId: string, dayIndex: number): Promise<void> {
  const store = getStore();
  const nodes = await store.listNodes(tripId, { dayIndex });
  const ordered = orderNodes(nodes);

  const updates: Array<{ nodeId: string; order: number }> = [];
  ordered.forEach((node, idx) => {
    if (node.status === 'pending' || node.status === 'active') {
      updates.push({ nodeId: node.id, order: idx });
    }
  });

  await store.setNodeOrders(tripId, updates);
}
