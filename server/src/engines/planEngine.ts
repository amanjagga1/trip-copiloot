import type {
  PlanCheck,
  PlanCheckKind,
  PlanCheckStatus,
  Trip,
} from '@trip-engine/shared';
import { tripEvents, type TripUpdatedEvent } from '../events/tripEvents.js';
import { getStore } from '../storage/index.js';

export interface ProcessorRunResult {
  status: PlanCheckStatus;
  summary?: string;
  details?: unknown;
}

export interface PlanProcessor {
  kind: PlanCheckKind;
  watches: Array<keyof Trip>;        // re-run when any of these change
  prereqsMet: (trip: Trip) => boolean;
  cacheTtlMs?: number;               // default 24h
  run: (trip: Trip) => Promise<ProcessorRunResult>;
}

const ALL_KINDS: PlanCheckKind[] = [
  'flights',
  'hotels',
  'visa',
  'weather',
  'currency',
  'food',
  'insurance',
  'immigration',
  'prep_checklist',
];

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

const processors: PlanProcessor[] = [];

export function registerProcessor(proc: PlanProcessor): void {
  if (processors.some(p => p.kind === proc.kind)) {
    throw new Error(`Processor for ${proc.kind} already registered`);
  }
  processors.push(proc);
}

export function seedPlanChecks(tripId: string): PlanCheck[] {
  const now = new Date().toISOString();
  return ALL_KINDS.map(kind => ({
    id: `${tripId}_${kind}`,
    kind,
    status: 'pending' as PlanCheckStatus,
    createdAt: now,
    updatedAt: now,
  }));
}

export function initPlanEngine(): void {
  tripEvents.onTripUpdated(async ev => {
    try {
      await dispatch(ev);
    } catch (err) {
      console.error('planEngine dispatch failed', err);
    }
  });
}

// Sequential dispatch — keeps planChecks reads/writes from racing each other.
// Each processor reads the latest trip state before deciding to run.
async function dispatch(ev: TripUpdatedEvent): Promise<void> {
  for (const proc of processors) {
    await maybeRun(proc, ev);
  }
}

async function maybeRun(proc: PlanProcessor, ev: TripUpdatedEvent): Promise<void> {
  const watched = proc.watches.some(f => ev.changedFields.has(f));
  if (!watched) return;

  const trip = await getStore().getTrip(ev.tripId);
  if (!trip) return;
  if (!proc.prereqsMet(trip)) return;

  const existing = trip.planChecks?.find(c => c.kind === proc.kind);
  if (existing && isFreshNonTerminal(existing, proc.cacheTtlMs ?? DEFAULT_TTL_MS)) {
    return;
  }

  await writeCheck(ev.tripId, proc.kind, c => ({
    ...c,
    status: 'processing',
    updatedAt: new Date().toISOString(),
  }));

  try {
    const result = await proc.run(trip);
    await writeCheck(ev.tripId, proc.kind, c => ({
      ...c,
      status: result.status,
      summary: result.summary,
      details: result.details,
      lastRunAt: new Date().toISOString(),
      error: undefined,
      updatedAt: new Date().toISOString(),
    }));
  } catch (err) {
    await writeCheck(ev.tripId, proc.kind, c => ({
      ...c,
      status: 'failed',
      error: (err as Error).message,
      updatedAt: new Date().toISOString(),
    }));
  }
}

// Amalgamate a new free-text fact into an existing briefing line. Returns the
// incoming text when nothing is there yet; skips the merge when the fact is
// already represented; otherwise joins with "; " so prior info is preserved
// rather than overwritten.
function amalgamateSummary(existing: string | undefined, incoming: string): string {
  const a = (existing ?? '').trim();
  const b = incoming.trim();
  if (!a) return b;
  if (!b) return a;
  if (a.toLowerCase().includes(b.toLowerCase())) return a;
  return `${a}; ${b}`;
}

// Record a user-supplied fact about a specific plan-check topic (visa,
// insurance, food, weather, ...). This stays in the planning stage: the fact
// is folded into the topic's existing `summary` (its briefing line) rather
// than a separate field, and amalgamated with whatever is already there so
// earlier info is preserved. An optional status lets the user mark a topic
// handled ('satisfied') or not applicable ('not-required'). Creates the check
// if it doesn't exist yet (e.g. before any processor ran).
export async function recordCheckInfo(
  tripId: string,
  kind: PlanCheckKind,
  patch: { info: string; status?: PlanCheckStatus }
): Promise<PlanCheck> {
  const store = getStore();
  const trip = await store.getTrip(tripId);
  if (!trip) throw new Error(`Trip not found: ${tripId}`);

  await writeCheck(tripId, kind, c => ({
    ...c,
    summary: amalgamateSummary(c.summary, patch.info),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    updatedAt: new Date().toISOString(),
  }));

  const after = await store.getTrip(tripId);
  const check = after?.planChecks?.find(c => c.kind === kind);
  if (!check) throw new Error(`Failed to record ${kind} info`);
  return check;
}

function isFreshNonTerminal(check: PlanCheck, ttlMs: number): boolean {
  if (!check.lastRunAt) return false;
  if (check.status === 'pending' || check.status === 'failed') return false;
  const age = Date.now() - new Date(check.lastRunAt).getTime();
  return age < ttlMs;
}

// Read-modify-write a single check by kind. Goes directly through the store to
// avoid emitting another tripUpdated event (no processor watches planChecks,
// but we still want to keep event traffic clean).
async function writeCheck(
  tripId: string,
  kind: PlanCheckKind,
  mutate: (c: PlanCheck) => PlanCheck
): Promise<void> {
  const store = getStore();
  const trip = await store.getTrip(tripId);
  if (!trip) return;

  const checks = [...(trip.planChecks ?? [])];
  const idx = checks.findIndex(c => c.kind === kind);
  const now = new Date().toISOString();
  if (idx === -1) {
    const seed: PlanCheck = {
      id: `${tripId}_${kind}`,
      kind,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    checks.push(mutate(seed));
  } else {
    checks[idx] = mutate(checks[idx]);
  }
  await store.updateTrip(tripId, { planChecks: checks });
}
