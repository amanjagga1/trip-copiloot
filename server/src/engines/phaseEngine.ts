import type { TripPhase, PhaseOutput, Trip, ExtraTab } from '@trip-engine/shared';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import { getTrip, updateTrip, addNode } from '../services/contextService.js';
import { getStore } from '../storage/index.js';

// Number of days before departure when prep phase begins
const PREP_TRIGGER_DAYS = 7;

// Travel-day node sequence (legacy "arrival" merged in here per V2 §5.2)
const TRAVEL_SEQUENCE: Array<{ title: string; type: 'activity' | 'travel' | 'prep' }> = [
  { title: 'Leave for airport', type: 'travel' },
  { title: 'Airport check-in', type: 'activity' },
  { title: 'Flight', type: 'travel' },
  { title: 'Immigration', type: 'activity' },
  { title: 'Baggage claim', type: 'activity' },
  { title: 'Exit airport', type: 'travel' },
  { title: 'Hotel check-in', type: 'activity' },
];

// Departure-day node sequence
const DEPARTURE_SEQUENCE: Array<{ title: string; type: 'activity' | 'travel' | 'prep' }> = [
  { title: 'Hotel checkout', type: 'activity' },
  { title: 'Leave for airport', type: 'travel' },
  { title: 'Airport check-in', type: 'activity' },
  { title: 'Return flight', type: 'travel' },
  { title: 'Arrive home', type: 'activity' },
];

const PLAN_PROMPTS = [
  'Do you have flights booked?',
  'Where are you staying?',
  'Any activities already planned?',
];

const PREP_PROMPTS = [
  "Don't forget to check your documents.",
  'Have you confirmed your hotel?',
  'Packing reminder: 1 day to go.',
];

const TRAVEL_PROMPTS = [
  'Travel day! Have a safe flight.',
  'Need help with airport timing?',
];

const DEPARTURE_PROMPTS = [
  'Heading home — anything left to wrap up?',
  'Hotel checkout time confirmed?',
];

export async function computePhase(tripId: string): Promise<PhaseOutput> {
  const trip = await getTrip(tripId);
  if (!trip) throw new Error('Trip not found');

  const msPerDay = 86_400_000;
  const today = startOfDay(new Date());
  const departure = startOfDay(new Date(trip.dates[0]));
  const returnDay = startOfDay(new Date(trip.dates[1]));

  const daysUntilDeparture = Math.round((departure.getTime() - today.getTime()) / msPerDay);
  const daysUntilReturn = Math.round((returnDay.getTime() - today.getTime()) / msPerDay);
  const tripLength = Math.round((returnDay.getTime() - departure.getTime()) / msPerDay);

  let phase: TripPhase = trip.phase;
  let activeDayIndex = -1;
  let prompts: string[] = [];
  const autoCreatedNodeIds: string[] = [];

  if (daysUntilDeparture > PREP_TRIGGER_DAYS) {
    phase = 'plan';
    prompts = PLAN_PROMPTS.filter(p => shouldShowPrompt(trip, p));
  } else if (daysUntilDeparture > 0) {
    phase = 'prep';
    prompts = PREP_PROMPTS;
    const created = await ensurePrepNodes(tripId, daysUntilDeparture);
    autoCreatedNodeIds.push(...created);
  } else if (daysUntilDeparture === 0) {
    phase = 'travel';
    prompts = TRAVEL_PROMPTS;
    const created = await ensureSequenceNodes(tripId, 0, TRAVEL_SEQUENCE, 'travel-day');
    autoCreatedNodeIds.push(...created);
  } else if (daysUntilReturn === 0) {
    phase = 'departure';
    prompts = DEPARTURE_PROMPTS;
    activeDayIndex = tripLength;
    const created = await ensureSequenceNodes(
      tripId,
      tripLength,
      DEPARTURE_SEQUENCE,
      'departure'
    );
    autoCreatedNodeIds.push(...created);
  } else if (daysUntilReturn > 0) {
    phase = 'day';
    activeDayIndex = Math.min(Math.max(0, -daysUntilDeparture), tripLength);
    prompts = [];
  } else {
    // Past return day — fall back to departure
    phase = 'departure';
    activeDayIndex = tripLength;
    prompts = [];
  }

  if (phase !== trip.phase) {
    await updateTrip(tripId, { phase });
  }

  const extraTabs: ExtraTab[] = [];
  const unplannedNodes = await getStore().listNodes(tripId, { dayIndex: UNPLANNED_DAY });
  if (unplannedNodes.length > 0) {
    extraTabs.push('unplanned');
  }

  return {
    phase,
    daysUntilDeparture,
    activeDayIndex,
    prompts,
    autoCreatedNodeIds,
    extraTabs,
  };
}

function startOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

// Create packing, documents, hotel-confirm prep nodes (dayIndex = -1)
async function ensurePrepNodes(tripId: string, daysUntilDeparture: number): Promise<string[]> {
  const existing = await getStore().listNodes(tripId, { dayIndex: -1, type: 'prep' });
  const existingTitles = new Set(existing.map(n => n.title));

  const prepItems = [
    { title: 'Pack bags', daysBeforeDue: 1 },
    { title: 'Documents check', daysBeforeDue: 2 },
    { title: 'Confirm hotel', daysBeforeDue: 3 },
  ];

  const created: string[] = [];

  for (const item of prepItems) {
    if (existingTitles.has(item.title)) continue;

    const dueDate = new Date(
      Date.now() + (daysUntilDeparture - item.daysBeforeDue) * 86_400_000
    );

    const node = await addNode(tripId, {
      title: item.title,
      type: 'prep',
      dayIndex: -1,
      time: {
        preferred: dueDate.toISOString(),
        window: [dueDate.toISOString(), dueDate.toISOString()],
      },
      tags: ['prep'],
      notes: `Due by ${dueDate.toLocaleDateString()}`,
    });

    created.push(node.id);
  }

  return created;
}

// Generate a fixed sequence of nodes for a given day if none exist yet.
async function ensureSequenceNodes(
  tripId: string,
  dayIndex: number,
  sequence: Array<{ title: string; type: 'activity' | 'travel' | 'prep' }>,
  tag: string
): Promise<string[]> {
  const existing = await getStore().listNodes(tripId, { dayIndex });
  if (existing.some(n => n.tags?.includes(tag))) return [];

  const created: string[] = [];
  for (const item of sequence) {
    const node = await addNode(tripId, {
      title: item.title,
      type: item.type,
      dayIndex,
      tags: [tag],
    });
    created.push(node.id);
  }
  return created;
}

function shouldShowPrompt(trip: Trip, prompt: string): boolean {
  if (prompt.includes('flights') && trip.flightNumber) return false;
  if (prompt.includes('staying') && trip.hotel) return false;
  return true;
}
