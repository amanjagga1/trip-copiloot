import { EventEmitter } from 'node:events';
import type { Trip } from '@trip-engine/shared';

export interface TripUpdatedEvent {
  tripId: string;
  before: Partial<Trip>;          // empty object on initial create
  after: Trip;
  changedFields: Set<keyof Trip>; // includes every populated field on initial create
}

class TripEventBus extends EventEmitter {
  emitTripUpdated(ev: TripUpdatedEvent): void {
    this.emit('tripUpdated', ev);
  }

  onTripUpdated(handler: (ev: TripUpdatedEvent) => void | Promise<void>): void {
    this.on('tripUpdated', handler);
  }
}

export const tripEvents = new TripEventBus();

export function diffTrip(before: Trip, after: Trip): Set<keyof Trip> {
  const changed = new Set<keyof Trip>();
  const keys = new Set<keyof Trip>([
    ...(Object.keys(before) as Array<keyof Trip>),
    ...(Object.keys(after) as Array<keyof Trip>),
  ]);
  for (const key of keys) {
    if (key === 'updatedAt' || key === 'planChecks') continue;
    if (!shallowEqual(before[key], after[key])) changed.add(key);
  }
  return changed;
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => v === b[i]);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}
