import type {
  AnchorChangeRequest,
  AnchorChangeResult,
} from '@trip-engine/shared';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import { getStore } from '../storage/index.js';
import { getTrip, updateTrip, getNodesForTrip } from '../services/contextService.js';
import { getCoords } from '../services/placesService.js';
import { reorderDay } from './graphEngine.js';
import { refreshTiming } from './timingEngine.js';

// Handle a context-level anchor change (e.g. "I changed hotel from X to Y").
// Updates trip-level field, then ripples through every node anchored to it:
//   - rewrites location to the new place
//   - clears stale leaveTime/travelTime so timing engine recomputes
export async function changeAnchor(
  tripId: string,
  req: AnchorChangeRequest
): Promise<AnchorChangeResult> {
  const store = getStore();

  const trip = await getTrip(tripId);
  if (!trip) throw new Error('Trip not found');

  const newCoords = req.newCoords ?? await getCoords(req.newValue) ?? undefined;

  const tripPatch: Record<string, unknown> = {};
  if (req.anchorType === 'hotel') tripPatch.hotel = req.newValue;
  // (airport anchor: not stored on Trip directly today; future-extensible)
  if (Object.keys(tripPatch).length > 0) {
    await updateTrip(tripId, tripPatch);
  }

  const allNodes = await getNodesForTrip(tripId);
  const affected = allNodes.filter(n => n.anchor === req.anchorType);

  const affectedDayIndices = new Set<number>();
  const affectedIds: string[] = [];

  for (const node of affected) {
    await store.updateNode(tripId, node.id, {
      location: { name: req.newValue, ...(newCoords ? { coords: newCoords } : {}) },
    });
    await store.clearNodeFields(tripId, node.id, ['leaveTime', 'travelTime']);
    affectedIds.push(node.id);
    affectedDayIndices.add(node.dayIndex);
  }

  let retimedCount = 0;
  for (const dayIndex of affectedDayIndices) {
    // Unplanned nodes share an anchor but have no day to reorder/retime.
    if (dayIndex === UNPLANNED_DAY) continue;
    await reorderDay(tripId, dayIndex);

    const dayNodes = allNodes.filter(n => n.dayIndex === dayIndex);
    const activeNode = dayNodes.find(n => n.status === 'active');
    if (activeNode) {
      try {
        await refreshTiming(tripId, activeNode.id, 'location_change');
        retimedCount += 1;
      } catch (err) {
        console.error('refreshTiming failed during anchor change', err);
      }
    }
  }

  return {
    anchorType: req.anchorType,
    newValue: req.newValue,
    affectedNodeIds: affectedIds,
    retimedCount,
  };
}
