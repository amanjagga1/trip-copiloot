import type {
  UserReminder,
  AddReminderRequest,
  TripNode,
  NodeAnchor,
} from '@trip-engine/shared';
import { getStore } from '../storage/index.js';
import { getNodesForTrip } from './contextService.js';

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export async function addReminder(
  tripId: string,
  req: AddReminderRequest
): Promise<UserReminder> {
  const store = getStore();
  const reminder: UserReminder = {
    id: store.newReminderId(tripId),
    tripId,
    text: req.text,
    triggerType: req.triggerType,
    triggerNodeId: req.triggerNodeId,
    triggerAnchor: req.triggerAnchor,
    triggerTime: req.triggerTime,
    active: true,
    createdAt: new Date().toISOString(),
  };
  await store.addReminder(reminder);

  // A node-attached reminder is conceptually a user note on that node — mirror
  // the text into node.notes so it shows up wherever notes render, not only in
  // the reminders surface. Skip if the same line is already in notes (rerun
  // safety) or if the target node is missing.
  if (req.triggerType === 'node' && req.triggerNodeId) {
    const node = await store.getNode(tripId, req.triggerNodeId);
    if (node) {
      const line = `🔔 ${req.text}`;
      const existing = node.notes ?? '';
      if (!existing.split('\n').some(l => l.trim() === line)) {
        const nextNotes = existing ? `${existing}\n${line}` : line;
        await store.updateNode(tripId, req.triggerNodeId, { notes: nextNotes });
      }
    }
  }

  return reminder;
}

export async function listReminders(tripId: string): Promise<UserReminder[]> {
  return getStore().listReminders(tripId);
}

export async function deactivateReminder(tripId: string, reminderId: string): Promise<void> {
  await getStore().updateReminder(tripId, reminderId, { active: false });
}

export async function deleteReminder(tripId: string, reminderId: string): Promise<void> {
  await getStore().deleteReminder(tripId, reminderId);
}

// ─── Matching: find reminders that apply to a given "now" node ─────────────

export async function findActiveReminders(
  tripId: string,
  nowNode: TripNode | null
): Promise<UserReminder[]> {
  const all = await listReminders(tripId);
  const active = all.filter(r => r.active);
  if (!nowNode) {
    return active.filter(r => r.triggerType === 'always');
  }

  const nodeAnchor = nowNode.anchor;

  return active.filter(r => {
    if (r.triggerType === 'always') return true;
    if (r.triggerType === 'node' && r.triggerNodeId === nowNode.id) return true;
    if (r.triggerType === 'anchor' && nodeAnchor && r.triggerAnchor === nodeAnchor) return true;
    if (r.triggerType === 'time' && r.triggerTime) {
      const triggerMs = new Date(r.triggerTime).getTime();
      const now = Date.now();
      // Show within ±60 min of trigger time
      return Math.abs(now - triggerMs) < 60 * 60 * 1000;
    }
    return false;
  });
}

// ─── Helper: resolve a free-text reminder target ("fort", "airport") ───────

export async function resolveReminderTarget(
  tripId: string,
  target: string
): Promise<{ nodeId?: string; anchor?: NodeAnchor }> {
  const lower = target.toLowerCase();

  if (/(airport|terminal|flight)/.test(lower)) return { anchor: 'airport' };
  if (/(hotel|stay|room)/.test(lower)) return { anchor: 'hotel' };

  const nodes = await getNodesForTrip(tripId);
  const match = nodes.find(n => {
    const title = n.title.toLowerCase();
    return title.includes(lower) || lower.includes(title);
  });

  return match ? { nodeId: match.id } : {};
}
