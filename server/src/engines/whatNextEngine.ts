import type {
  TripNode,
  WhatNextOutput,
  WhatNextItem,
  GeoCoords,
  NodeRationale,
  Trip,
  MergedPreferences,
} from '@trip-engine/shared';
import { getNodesForDay, getTrip, getPreferences } from '../services/contextService.js';
import { findActiveReminders } from '../services/remindersService.js';
import { getStaticMapUrl } from '../services/placesService.js';
import { orderNodes } from './graphEngine.js';

const CONFIDENCE_THRESHOLD = 0.7;

interface WhatNextOptions {
  time?: string;       // ISO timestamp or "HH:MM" — defaults to now
  location?: GeoCoords;
  userId?: string;     // for preferences-aware rationale
}

// Parse a time string like "8 PM", "20:00", or ISO into minutes-since-midnight
function toMinutes(timeStr: string): number {
  if (!timeStr) return -1;

  if (timeStr.includes('T') || timeStr.includes('-')) {
    const d = new Date(timeStr);
    return d.getHours() * 60 + d.getMinutes();
  }

  if (timeStr.includes(':')) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
  }

  const match = timeStr.match(/(\d+)(?::(\d+))?\s*(AM|PM)?/i);
  if (!match) return -1;
  let hours = parseInt(match[1]);
  const mins = parseInt(match[2] ?? '0');
  const period = match[3]?.toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function scoreNode(node: TripNode, nowMinutes: number): number {
  let score = 0;
  if (node.status === 'active') score += 100;

  const preferred = toMinutes(node.time?.preferred ?? '');
  const windowStart = toMinutes(node.time?.window?.[0] ?? '');
  const windowEnd = toMinutes(node.time?.window?.[1] ?? '');

  if (preferred > 0) {
    const diff = Math.abs(preferred - nowMinutes);
    score += Math.max(0, 60 - diff);
  }

  if (windowStart > 0 && windowEnd > 0) {
    if (nowMinutes >= windowStart && nowMinutes <= windowEnd) {
      score += 40;
    } else if (nowMinutes < windowStart) {
      const minutesUntil = windowStart - nowMinutes;
      score += Math.max(0, 30 - minutesUntil / 2);
    }
  }

  score += node.confidence * 20;
  return score;
}

function windowExpired(node: TripNode, nowMinutes: number): boolean {
  const windowEnd = toMinutes(node.time?.window?.[1] ?? '');
  if (windowEnd < 0) return false;
  return nowMinutes > windowEnd + 10;
}

// ─── Rationale generation ─────────────────────────────────────────────────────

interface RationaleContext {
  trip: Trip;
  preferences: MergedPreferences;
  nowMinutes: number;
}

function generateRationale(node: TripNode, ctx: RationaleContext): NodeRationale {
  const factors: string[] = [];

  // Timing factor
  if (node.travelTime && node.leaveTime) {
    factors.push(`${node.travelTime} away — leave by ${node.leaveTime}`);
  } else if (node.time?.preferred) {
    factors.push(`Scheduled for ${node.time.preferred}`);
  }

  // Location factor
  if (node.location?.name) {
    factors.push(`At ${node.location.name}`);
  }

  // Brief essentials (top 2 if present)
  if (node.brief?.essentials?.length) {
    factors.push(...node.brief.essentials.slice(0, 2));
  }

  // Booking warning
  if (node.brief?.bookingInfo) {
    factors.push(node.brief.bookingInfo);
  }

  // Compound risk: traveler context
  const hasChildren = ctx.trip.travelers.children.length > 0;
  const isOutdoor = node.tags?.some(t => /outdoor|fort|park|garden|hike/i.test(t));
  if (hasChildren && isOutdoor) {
    factors.push('Outdoor activity with kids — bring water, snacks');
  }

  // Food preference factor
  if (ctx.preferences.food?.veg && /food|dinner|lunch|breakfast|restaurant/i.test(node.title)) {
    factors.push('Vegetarian-friendly options noted');
  }

  // Confidence-based summary
  let summary: string;
  if (node.confidence < CONFIDENCE_THRESHOLD) {
    summary = `${node.title} — does this still sound right?`;
  } else if (node.status === 'active') {
    summary = `In progress: ${node.title}`;
  } else if (node.leaveTime) {
    summary = `Leave for ${node.title} by ${node.leaveTime}`;
  } else if (node.time?.preferred) {
    summary = `${node.title} at ${node.time.preferred}`;
  } else {
    summary = node.title;
  }

  return { summary, factors };
}

// ─── Main entry ───────────────────────────────────────────────────────────────

export async function computeWhatNext(
  tripId: string,
  options: WhatNextOptions = {}
): Promise<WhatNextOutput> {
  const trip = await getTrip(tripId);
  if (!trip) throw new Error('Trip not found');

  const startDate = new Date(trip.dates[0]);
  const today = new Date();
  const dayIndex = Math.max(0, Math.floor((today.getTime() - startDate.getTime()) / 86400000));

  const allNodes = await getNodesForDay(tripId, dayIndex);
  const ordered = orderNodes(allNodes);

  const nowStr = options.time ?? new Date().toISOString();
  const nowMinutes = toMinutes(nowStr);

  const actionable = ordered.filter(n => n.status === 'pending' || n.status === 'active');

  if (actionable.length === 0) {
    return { now: null, next: null, later: [], computedAt: new Date().toISOString() };
  }

  const scored = actionable
    .filter(n => !windowExpired(n, nowMinutes))
    .sort((a, b) => scoreNode(b, nowMinutes) - scoreNode(a, nowMinutes));

  const nowNode = scored[0] ?? null;
  const nextNode = scored[1] ?? null;
  const later = scored.slice(2);

  // Load preferences (best-effort) — used for rationale
  let preferences: MergedPreferences = {};
  if (options.userId) {
    try {
      preferences = await getPreferences(tripId, options.userId);
    } catch {
      // ignore — rationale will skip preference factors
    }
  }

  const ctx: RationaleContext = { trip, preferences, nowMinutes };

  // Build "now" item with rationale + active reminders
  let nowItem: WhatNextItem | null = null;
  if (nowNode) {
    const activeReminders = await findActiveReminders(tripId, nowNode);
    nowItem = {
      ...nowNode,
      asQuestion: nowNode.confidence < CONFIDENCE_THRESHOLD,
      rationale: generateRationale(nowNode, ctx),
      activeReminders,
    };
  }

  // Static map URL: from current location → nowNode (if we have both)
  let staticMapUrl: string | undefined;
  if (options.location && nowNode?.location?.coords) {
    try {
      staticMapUrl = getStaticMapUrl(options.location, nowNode.location.coords);
    } catch {
      // skip if Maps key not configured
    }
  }

  return {
    now: nowItem,
    next: nextNode,
    later,
    computedAt: new Date().toISOString(),
    staticMapUrl,
  };
}
