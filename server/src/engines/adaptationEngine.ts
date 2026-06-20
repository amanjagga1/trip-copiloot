import type { CantDoRequest, CantDoResult } from '@trip-engine/shared';
import { getNode, updateNode, getNodesForDay } from '../services/contextService.js';
import { getStore } from '../storage/index.js';
import { reorderDay } from './graphEngine.js';
import { propagateDelay } from './timingEngine.js';

// How long to wait before auto-skipping a node with no user response (ms)
const AUTO_SKIP_GRACE_MS = 10 * 60 * 1000;

// Handle user pressing "Can't do this"
export async function cantDo(
  tripId: string,
  nodeId: string,
  req: CantDoRequest
): Promise<CantDoResult> {
  const node = await getNode(tripId, nodeId);
  if (!node) throw new Error('Node not found');

  let action: CantDoResult['action'] = 'skipped';
  let delayPropagation: CantDoResult['delayPropagation'];
  let suggestionsTriggered = false;

  switch (req.reason) {
    case 'running_late': {
      const delayMinutes = req.notes ? parseInt(req.notes) || 15 : 15;
      delayPropagation = await propagateDelay(tripId, nodeId, delayMinutes);
      action = 'delayed';
      break;
    }

    case 'place_closed':
    case 'not_interested':
    case 'too_tired':
    case 'something_else': {
      await updateNode(tripId, nodeId, { status: 'skipped' });
      await reorderDay(tripId, node.dayIndex);
      suggestionsTriggered = true;
      action = 'skipped';
      break;
    }
  }

  return { nodeId, reason: req.reason, action, delayPropagation, suggestionsTriggered };
}

interface AutoSkipResult {
  prompted: string[];   // nodeIds that got a skip prompt
  autoSkipped: string[]; // nodeIds that were auto-skipped after grace period
}

// Called periodically (or on app open) to check for overdue nodes
export async function checkAutoSkip(tripId: string, dayIndex: number): Promise<AutoSkipResult> {
  const store = getStore();
  const nodes = await getNodesForDay(tripId, dayIndex);
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const prompted: string[] = [];
  const autoSkipped: string[] = [];

  for (const node of nodes) {
    if (node.status !== 'pending') continue;

    const windowEnd = parseTimeToMinutes(node.time?.window?.[1] ?? '');
    if (windowEnd < 0) continue;

    const graceEnd = windowEnd + 10; // 10 min grace after window closes

    if (nowMinutes > graceEnd) {
      if (!node.autoSkipPromptedAt) {
        await store.updateNode(tripId, node.id, {
          autoSkipPromptedAt: now.toISOString(),
        });
        prompted.push(node.id);
      } else {
        const promptTime = new Date(node.autoSkipPromptedAt).getTime();
        if (now.getTime() - promptTime > AUTO_SKIP_GRACE_MS) {
          await updateNode(tripId, node.id, { status: 'skipped' });
          autoSkipped.push(node.id);
        }
      }
    }
  }

  if (autoSkipped.length > 0) {
    await reorderDay(tripId, dayIndex);
  }

  return { prompted, autoSkipped };
}

function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return -1;
  const match = timeStr.match(/(\d+)(?::(\d+))?\s*(AM|PM)?/i);
  if (!match) return -1;
  let hours = parseInt(match[1]);
  const mins = parseInt(match[2] ?? '0');
  const period = match[3]?.toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}
