import type {
  Trip,
  TripNode,
  CreateTripRequest,
  AddNodeRequest,
  UpdateNodeRequest,
  MergedPreferences,
  PreferenceSet,
} from '@trip-engine/shared';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import { computeConfidence, reorderDay } from '../engines/graphEngine.js';
import { getStore } from '../storage/index.js';
import { tripEvents, diffTrip } from '../events/tripEvents.js';
import { seedPlanChecks } from '../engines/planEngine.js';

// ─── Trip CRUD ────────────────────────────────────────────────────────────────

export async function createTrip(req: CreateTripRequest): Promise<Trip> {
  const store = getStore();
  const now = new Date().toISOString();
  const tripId = store.newTripId();
  const trip: Trip = {
    id: tripId,
    userId: req.userId,
    destination: req.destination,
    dates: req.dates,
    travelers: req.travelers,
    phase: 'plan',
    planChecks: seedPlanChecks(tripId),
    createdAt: now,
    updatedAt: now,
  };
  await store.createTrip(trip);
  // Fire-and-forget: enrich destination hero photo so the Plan view has an
  // image to show. Doesn't block the chat response.
  enrichTripPhotos(trip).catch(err => console.error('enrichTripPhotos failed', err));
  // Synthetic "everything changed" event so plan processors evaluate against
  // the initial state (destination/dates set, flightOrigin not yet, etc.).
  const changedFields = new Set(Object.keys(trip) as Array<keyof Trip>);
  changedFields.delete('planChecks');
  changedFields.delete('updatedAt');
  tripEvents.emitTripUpdated({ tripId, before: {}, after: trip, changedFields });
  return trip;
}

export async function getTrip(tripId: string): Promise<Trip | null> {
  return getStore().getTrip(tripId);
}

export async function updateTrip(tripId: string, updates: Partial<Trip>): Promise<Trip> {
  const store = getStore();
  const before = await store.getTrip(tripId);
  const updated = await store.updateTrip(tripId, updates);
  // If destination or hotel changed, kick off photo enrichment.
  if (updates.destination !== undefined || updates.hotel !== undefined) {
    enrichTripPhotos(updated, {
      enrichDestination: updates.destination !== undefined,
      enrichHotel: updates.hotel !== undefined,
    }).catch(err => console.error('enrichTripPhotos failed', err));
  }
  // Emit tripUpdated for plan-check processors. Skip if the only diff is
  // planChecks itself (processor write-back) — diffTrip already excludes it.
  if (before) {
    const changedFields = diffTrip(before, updated);
    if (changedFields.size > 0) {
      tripEvents.emitTripUpdated({ tripId, before, after: updated, changedFields });
    }
  }
  return updated;
}

// Background: fetch destination + hotel photos via placesService and patch
// the trip in the store. Best-effort; failures swallowed.
async function enrichTripPhotos(
  trip: Trip,
  opts: { enrichDestination?: boolean; enrichHotel?: boolean } = {
    enrichDestination: true,
    enrichHotel: true,
  }
): Promise<void> {
  const { getPhotoUrl } = await import('./placesService.js');
  const patch: Partial<Trip> = {};

  if (opts.enrichDestination !== false && trip.destination) {
    try {
      const url = await getPhotoUrl(trip.destination);
      if (url) patch.photoUrl = url;
    } catch (err) {
      console.error('destination photo failed', err);
    }
  }

  if (opts.enrichHotel && trip.hotel) {
    try {
      const url = await getPhotoUrl(`${trip.hotel} ${trip.destination}`);
      if (url) patch.hotelPhotoUrl = url;
    } catch (err) {
      console.error('hotel photo failed', err);
    }
  }

  if (Object.keys(patch).length > 0) {
    await getStore().updateTrip(trip.id, patch);
  }
}

export async function getTripsForUser(userId: string): Promise<Trip[]> {
  return getStore().listTripsForUser(userId);
}

// ─── Node CRUD ────────────────────────────────────────────────────────────────

export async function addNode(tripId: string, req: AddNodeRequest): Promise<TripNode> {
  const store = getStore();
  const now = new Date().toISOString();

  // Validate parent (1-level depth only — parent cannot itself be a sub-node).
  let parent: TripNode | null = null;
  if (req.parentId) {
    parent = await store.getNode(tripId, req.parentId);
    if (!parent) throw new Error(`Parent node not found: ${req.parentId}`);
    if (parent.parentId) throw new Error('Sub-nodes cannot themselves have children');
  }

  // Sub-nodes live with their parent — inherit dayIndex so they move together
  // when the parent is rescheduled. For top-level nodes: if no day specified,
  // park in Unplanned and let the user promote via scheduleNode later.
  const dayIndex = parent ? parent.dayIndex : (req.dayIndex ?? UNPLANNED_DAY);

  // Order: if parent set, append within siblings under that parent; else
  // append within the day's top-level nodes (or within the Unplanned bucket).
  const siblings = req.parentId
    ? (await store.listNodes(tripId)).filter(n => n.parentId === req.parentId)
    : (await store.listNodes(tripId, { dayIndex })).filter(n => !n.parentId);
  const order = siblings.length === 0
    ? 0
    : Math.max(...siblings.map(n => n.order)) + 1;

  const node: TripNode = {
    id: store.newNodeId(tripId),
    tripId,
    title: req.title,
    type: req.type,
    parentId: req.parentId,
    location: req.location,
    time: req.time,
    softBefore: req.softBefore ?? [],
    status: 'pending',
    confidence: 0,
    dayIndex,
    order,
    tags: req.tags,
    notes: req.notes,
    anchor: req.anchor ?? 'none',
    createdAt: now,
    updatedAt: now,
  };
  node.confidence = computeConfidence(node);

  await store.addNode(node);

  // Fire-and-forget enrichment: photo + brief. Don't block the user.
  enrichNode(tripId, node).catch(err => console.error('enrichNode failed', err));

  return node;
}

// Enrich a node with photo + brief in the background.
async function enrichNode(tripId: string, node: TripNode): Promise<void> {
  if (node.type === 'prep' || node.type === 'note') return; // prep/note nodes don't need photo/brief

  const placeQuery = node.location?.name
    ? `${node.location.name} ${node.title}`
    : node.title;

  // Lazy imports to avoid circular dependency
  const [{ getPhotoUrl }, { generateBrief, isBriefStale }] = await Promise.all([
    import('./placesService.js'),
    import('./briefService.js'),
  ]);

  const trip = await getTrip(tripId);
  if (!trip) return;

  const updates: Partial<TripNode> = {};

  try {
    const photoUrl = await getPhotoUrl(placeQuery);
    if (photoUrl) updates.photoUrl = photoUrl;
  } catch (err) {
    console.error('photo fetch failed', err);
  }

  // Brief needs destination context — skip until the user has named one.
  if (trip.destination && isBriefStale(node.brief)) {
    try {
      const brief = await generateBrief({
        node,
        destination: trip.destination,
        hasChildren: trip.travelers.children.length > 0,
      });
      updates.brief = brief;
    } catch (err) {
      console.error('brief generation failed', err);
    }
  }

  if (Object.keys(updates).length > 0) {
    await getStore().updateNode(tripId, node.id, updates);
  }
}

export async function getNode(tripId: string, nodeId: string): Promise<TripNode | null> {
  return getStore().getNode(tripId, nodeId);
}

export async function updateNode(
  tripId: string,
  nodeId: string,
  updates: UpdateNodeRequest
): Promise<TripNode> {
  const store = getStore();
  const patch: Partial<TripNode> = { ...updates };

  // Recompute confidence if structural fields changed
  if (updates.title !== undefined || updates.location !== undefined || updates.time !== undefined) {
    const current = await store.getNode(tripId, nodeId);
    if (!current) throw new Error(`Node not found: ${tripId}/${nodeId}`);
    const merged = { ...current, ...updates };
    patch.confidence = computeConfidence(merged as TripNode);
  }

  return store.updateNode(tripId, nodeId, patch);
}

export async function deleteNode(tripId: string, nodeId: string): Promise<void> {
  const store = getStore();
  // Cascade: remove sub-nodes when the parent is deleted so they don't orphan.
  const children = (await store.listNodes(tripId)).filter(n => n.parentId === nodeId);
  for (const c of children) {
    await store.deleteNode(tripId, c.id);
  }
  await store.deleteNode(tripId, nodeId);
}

export async function getNodesForTrip(tripId: string): Promise<TripNode[]> {
  return getStore().listNodes(tripId);
}

export async function getNodesForDay(tripId: string, dayIndex: number): Promise<TripNode[]> {
  return getStore().listNodes(tripId, { dayIndex });
}

export async function getUnplannedNodes(tripId: string): Promise<TripNode[]> {
  return getStore().listNodes(tripId, { dayIndex: UNPLANNED_DAY });
}

// Promote an unplanned node onto a specific day. Re-orders both buckets.
export async function scheduleNode(
  tripId: string,
  nodeId: string,
  dayIndex: number
): Promise<TripNode> {
  if (dayIndex === UNPLANNED_DAY) {
    throw new Error('scheduleNode requires a concrete dayIndex; use unscheduleNode to park.');
  }
  const store = getStore();
  const node = await store.getNode(tripId, nodeId);
  if (!node) throw new Error(`Node not found: ${nodeId}`);

  const fromDay = node.dayIndex;
  // Append at the end of the destination day; reorderDay will re-sort by time.
  const dayNodes = (await store.listNodes(tripId, { dayIndex })).filter(n => !n.parentId);
  const nextOrder = dayNodes.length === 0 ? 0 : Math.max(...dayNodes.map(n => n.order)) + 1;

  const updated = await store.updateNode(tripId, nodeId, { dayIndex, order: nextOrder });
  // Sub-nodes follow their parent across days.
  const children = (await store.listNodes(tripId)).filter(n => n.parentId === nodeId);
  for (const c of children) {
    await store.updateNode(tripId, c.id, { dayIndex });
  }
  await reorderDay(tripId, dayIndex);
  if (fromDay !== UNPLANNED_DAY && fromDay !== dayIndex) {
    await reorderDay(tripId, fromDay);
  }
  return updated;
}

// Demote a scheduled node back to Unplanned. Clears stale timing so the node
// can't keep a leaveTime computed for its old day.
export async function unscheduleNode(tripId: string, nodeId: string): Promise<TripNode> {
  const store = getStore();
  const node = await store.getNode(tripId, nodeId);
  if (!node) throw new Error(`Node not found: ${nodeId}`);
  if (node.dayIndex === UNPLANNED_DAY) return node;

  const fromDay = node.dayIndex;
  const unplanned = (await store.listNodes(tripId, { dayIndex: UNPLANNED_DAY })).filter(n => !n.parentId);
  const nextOrder = unplanned.length === 0 ? 0 : Math.max(...unplanned.map(n => n.order)) + 1;

  await store.clearNodeFields(tripId, nodeId, ['leaveTime', 'travelTime']);
  const updated = await store.updateNode(tripId, nodeId, {
    dayIndex: UNPLANNED_DAY,
    order: nextOrder,
  });
  // Sub-nodes follow their parent into Unplanned.
  const children = (await store.listNodes(tripId)).filter(n => n.parentId === nodeId);
  for (const c of children) {
    await store.updateNode(tripId, c.id, { dayIndex: UNPLANNED_DAY });
  }
  await reorderDay(tripId, fromDay);
  return updated;
}

// ─── Preferences ─────────────────────────────────────────────────────────────

export async function getPreferences(tripId: string, userId: string): Promise<MergedPreferences> {
  const store = getStore();
  const [global, trip] = await Promise.all([
    store.getUserPreferences(userId),
    store.getTripPreferences(tripId),
  ]);
  // trip overrides global
  return { ...global, ...trip } as MergedPreferences;
}

export async function updateGlobalPreferences(
  userId: string,
  updates: Partial<PreferenceSet>
): Promise<void> {
  await getStore().mergeUserPreferences(userId, updates);
}

export async function updateTripPreferences(
  tripId: string,
  updates: Partial<PreferenceSet>
): Promise<void> {
  await getStore().mergeTripPreferences(tripId, updates);
}
