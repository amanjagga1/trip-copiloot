import axios from 'axios';
import type {
  TimingOutput,
  DelayPropagationResult,
  LeaveTimeResult,
  NodeStatus,
  GeoCoords,
  Trip,
  TripNode,
} from '@trip-engine/shared';
import {
  getNodesForDay,
  getNode,
  updateNode,
  getTrip,
  getNodesForTrip,
} from '../services/contextService.js';
import { getCoords, getStaticMapUrl } from '../services/placesService.js';
import { orderNodes } from './graphEngine.js';

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

interface CacheEntry {
  travelTime: number; // minutes
  cachedAt: number;
}

const timingCache = new Map<string, CacheEntry>();

function cacheKey(originLat: number, originLng: number, destLat: number, destLng: number): string {
  return `${originLat.toFixed(4)},${originLng.toFixed(4)}->${destLat.toFixed(4)},${destLng.toFixed(4)}`;
}

// Call Google Maps Distance Matrix API
async function fetchTravelTime(
  origin: { lat: number; lng: number },
  dest: { lat: number; lng: number }
): Promise<number> {
  const key = cacheKey(origin.lat, origin.lng, dest.lat, dest.lng);
  const cached = timingCache.get(key);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.travelTime;
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_MAPS_API_KEY not set');

  const url = 'https://maps.googleapis.com/maps/api/distancematrix/json';
  const params = {
    origins: `${origin.lat},${origin.lng}`,
    destinations: `${dest.lat},${dest.lng}`,
    mode: 'driving',
    departure_time: 'now',
    key: apiKey,
  };

  const resp = await axios.get(url, { params });
  const element = resp.data?.rows?.[0]?.elements?.[0];

  if (element?.status !== 'OK') {
    throw new Error(`Maps API error: ${element?.status}`);
  }

  const seconds = element.duration_in_traffic?.value ?? element.duration?.value;
  if (typeof seconds !== 'number') throw new Error('Maps API returned no duration');
  const minutes = Math.ceil(seconds / 60);

  timingCache.set(key, { travelTime: minutes, cachedAt: Date.now() });
  return minutes;
}

// Parse a time string into a Date object (relative to today)
function parseTimeToDate(timeStr: string): Date | null {
  const mins = parseTimeToMinutes(timeStr);
  if (mins < 0) return null;
  const d = new Date();
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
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

function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

// Main timing refresh — called on node status change
export async function refreshTiming(
  tripId: string,
  nodeId: string,
  trigger: NodeStatus | 'app_open' | 'location_change'
): Promise<TimingOutput | null> {
  const currentNode = await getNode(tripId, nodeId);
  if (!currentNode) return null;
  // Sub-nodes (notes) live inside a parent activity — they don't drive the
  // day timeline and aren't timed independently.
  if (currentNode.parentId || currentNode.type === 'note') return null;

  // Find the next pending node in the same day. orderNodes filters out
  // sub-nodes, so only top-level activity/travel/prep are considered.
  const dayNodes = await getNodesForDay(tripId, currentNode.dayIndex);
  const ordered = orderNodes(dayNodes);
  const currentIdx = ordered.findIndex(n => n.id === nodeId);
  const nextNode = ordered.slice(currentIdx + 1).find(n => n.status === 'pending');

  if (!nextNode || !nextNode.location?.coords || !nextNode.time?.preferred) {
    return null;
  }

  // Origin: current node location (or last known)
  const origin = currentNode.location?.coords;
  if (!origin) return null;

  const travelMins = await fetchTravelTime(origin, nextNode.location.coords);

  const preferredTime = parseTimeToDate(nextNode.time.preferred);
  if (!preferredTime) return null;

  const leaveDate = new Date(preferredTime.getTime() - travelMins * 60 * 1000);
  const leaveTime = formatTime(leaveDate);
  const travelTime = `${travelMins} mins`;

  await updateNode(tripId, nextNode.id, { leaveTime, travelTime });

  return {
    nodeId: nextNode.id,
    leaveTime,
    travelTime,
    travelMode: 'driving',
  };
}

// ─── Ad-hoc leave-by query ──────────────────────────────────────────────────
// Answers "what time should I leave X for Y?" — the conversational case where
// the user names an arbitrary origin/destination that may or may not be nodes
// on the trip. Unlike refreshTiming (which only times the next pending node),
// this resolves free-text places and is event-free.

interface ResolvedPlace {
  label: string;
  coords?: GeoCoords;
  // When the destination resolved to a node with a preferred time, we can use
  // it as the implicit arrival target.
  preferredTime?: string;
}

// Loose title match against the trip's top-level nodes (case-insensitive
// containment in either direction). Returns the best node with a usable
// location, preferring ones that already have coords.
function matchNode(nodes: TripNode[], text: string): TripNode | undefined {
  const q = text.toLowerCase().trim();
  const candidates = nodes.filter(n => {
    if (n.parentId) return false;
    const title = n.title.toLowerCase();
    const loc = n.location?.name?.toLowerCase() ?? '';
    return title.includes(q) || q.includes(title) || (loc && (loc.includes(q) || q.includes(loc)));
  });
  // Prefer a candidate that already carries coords (no extra geocode needed).
  return candidates.find(n => n.location?.coords) ?? candidates[0];
}

// Resolve a free-text place reference to a label + coords. `hotelDefault`
// means an omitted/`hotel` reference falls back to the trip's hotel.
async function resolvePlace(
  trip: Trip,
  nodes: TripNode[],
  text: string | undefined,
  hotelDefault: boolean
): Promise<ResolvedPlace | null> {
  const ref = text?.trim();

  // Hotel anchor — explicit "hotel" mention or the origin default.
  if ((!ref && hotelDefault) || (ref && /\bhotels?\b/i.test(ref))) {
    if (!trip.hotel) {
      return ref ? { label: ref } : null;
    }
    const coords = (await getCoords(trip.hotel)) ?? undefined;
    return { label: trip.hotel, coords };
  }

  if (!ref) return null;

  // Try matching an existing node before paying for a geocode.
  const node = matchNode(nodes, ref);
  if (node) {
    return {
      label: node.location?.name ?? node.title,
      coords: node.location?.coords ?? (await getCoords(node.location?.name ?? node.title)) ?? undefined,
      preferredTime: node.time?.preferred,
    };
  }

  // Fall back to geocoding the raw text, biasing with the destination city so
  // "the airport" resolves near the trip, not globally.
  const query = trip.destination && !/[,]/.test(ref) ? `${ref}, ${trip.destination}` : ref;
  const coords = (await getCoords(query)) ?? (await getCoords(ref)) ?? undefined;
  return { label: ref, coords };
}

export async function computeLeaveTime(
  tripId: string,
  input: { origin?: string; destination: string; arriveBy?: string }
): Promise<LeaveTimeResult> {
  const trip = await getTrip(tripId);
  if (!trip) throw new Error('Trip not found');
  const nodes = await getNodesForTrip(tripId);

  const [originPlace, destPlace] = await Promise.all([
    resolvePlace(trip, nodes, input.origin, true),
    resolvePlace(trip, nodes, input.destination, false),
  ]);

  const base: LeaveTimeResult = {
    kind: 'leaveTime',
    origin: { label: originPlace?.label ?? input.origin ?? 'your hotel', coords: originPlace?.coords },
    destination: { label: destPlace?.label ?? input.destination, coords: destPlace?.coords },
    travelMode: 'driving',
    basis: input.arriveBy || destPlace?.preferredTime ? 'arriveBy' : 'leaveNow',
    computedAt: new Date().toISOString(),
  };

  if (!originPlace?.coords || !destPlace?.coords) {
    const missing = !originPlace?.coords ? base.origin.label : base.destination.label;
    return {
      ...base,
      warning: `Couldn't pin down a location for "${missing}", so I can't compute a precise leave time yet.`,
    };
  }

  let travelMinutes: number;
  try {
    travelMinutes = await fetchTravelTime(originPlace.coords, destPlace.coords);
  } catch (err) {
    return {
      ...base,
      warning: `Maps lookup failed (${(err as Error).message}). Try again in a moment.`,
    };
  }

  const travelTime = `${travelMinutes} mins`;
  const staticMapUrl = (() => {
    try {
      return getStaticMapUrl(originPlace.coords!, destPlace.coords!);
    } catch {
      return undefined;
    }
  })();

  // Target arrival: explicit arriveBy wins, else the matched node's preferred time.
  const target = input.arriveBy ?? destPlace.preferredTime;
  if (target) {
    const arriveDate = parseTimeToDate(target);
    if (arriveDate) {
      const leaveDate = new Date(arriveDate.getTime() - travelMinutes * 60 * 1000);
      return {
        ...base,
        basis: 'arriveBy',
        travelTime,
        travelMinutes,
        leaveBy: formatTime(leaveDate),
        arriveBy: formatTime(arriveDate),
        staticMapUrl,
      };
    }
  }

  // No target → leave now, arrive in `travelMinutes`.
  const now = new Date();
  const arrive = new Date(now.getTime() + travelMinutes * 60 * 1000);
  return {
    ...base,
    basis: 'leaveNow',
    travelTime,
    travelMinutes,
    leaveBy: formatTime(now),
    arriveBy: formatTime(arrive),
    staticMapUrl,
  };
}

// Propagate a delay to all downstream pending nodes
export async function propagateDelay(
  tripId: string,
  nodeId: string,
  delayMinutes: number
): Promise<DelayPropagationResult> {
  const node = await getNode(tripId, nodeId);
  if (!node) throw new Error('Node not found');

  const dayNodes = await getNodesForDay(tripId, node.dayIndex);
  const ordered = orderNodes(dayNodes);
  const nodeIdx = ordered.findIndex(n => n.id === nodeId);

  // All downstream pending nodes
  const downstream = ordered.slice(nodeIdx + 1).filter(n => n.status === 'pending');

  const impacted: DelayPropagationResult['impactedNodes'] = [];

  for (const downstream_node of downstream) {
    if (!downstream_node.leaveTime) continue;

    const oldLeaveDate = parseTimeToDate(downstream_node.leaveTime);
    if (!oldLeaveDate) continue;

    const newLeaveDate = new Date(oldLeaveDate.getTime() + delayMinutes * 60 * 1000);
    const newLeaveTime = formatTime(newLeaveDate);

    // Also shift preferred time
    let newETA = newLeaveTime;
    if (downstream_node.time?.preferred) {
      const oldETA = parseTimeToDate(downstream_node.time.preferred);
      if (oldETA) {
        const newETADate = new Date(oldETA.getTime() + delayMinutes * 60 * 1000);
        newETA = formatTime(newETADate);
      }
    }

    await updateNode(tripId, downstream_node.id, {
      leaveTime: newLeaveTime,
      ...(downstream_node.time
        ? { time: { ...downstream_node.time, preferred: newETA } }
        : {}),
    });

    impacted.push({
      nodeId: downstream_node.id,
      oldLeaveTime: downstream_node.leaveTime,
      newLeaveTime,
      newETA,
    });
  }

  return { triggeredByNodeId: nodeId, delayMinutes, impactedNodes: impacted };
}
