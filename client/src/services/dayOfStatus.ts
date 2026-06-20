import type { Trip } from '@trip-engine/shared';

// ── Dummy "day-of" status ────────────────────────────────────────────────────
// Placeholder gate / delay / check-in data shown on the Travel phase. This is
// NOT a live integration — real-time flight status and hotel PMS lookups are
// out of v1 scope (ARCHITECTURE §12). Values are derived *deterministically*
// from the trip so they stay stable across refreshes and server restarts, and
// read as a believable "case holder" until a real status feed replaces this
// module. The shape mirrors what a live provider would return, so swapping in
// a network call later is a one-file change.

export interface FlightDayStatus {
  terminal: string;              // "T2"
  gate: string;                  // "A12"
  status: 'on-time' | 'delayed';
  delayMinutes: number;          // 0 when on-time
  boarding?: string;             // "8:20 PM" — present when departure time parses
  estimatedDeparture?: string;   // shifted departure when delayed and parseable
}

export interface HotelDayStatus {
  checkIn: string;               // "3:00 PM"
  checkOut: string;              // "11:00 AM"
}

// FNV-1a — small, stable string hash so the same trip always yields the same
// placeholder values.
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

// Parse a loose time string ("9 PM", "9:30 pm", "21:00") into minutes-of-day.
// Returns null when the format is anything we don't recognise.
function parseTime(t?: string): number | null {
  if (!t) return null;
  const m = t.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const mer = m[3]?.toLowerCase();
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function fmtTime(mins: number): string {
  const total = ((mins % 1440) + 1440) % 1440;
  let h = Math.floor(total / 60);
  const m = total % 60;
  const mer = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m.toString().padStart(2, '0')} ${mer}`;
}

export function flightDayStatus(trip: Trip): FlightDayStatus | null {
  const seedBase =
    trip.flightNumber ||
    (trip.flightOrigin && trip.flightDestination
      ? `${trip.flightOrigin}-${trip.flightDestination}`
      : '') ||
    trip.id;
  if (!seedBase) return null;

  const h = hash(`${seedBase}|${trip.dates[0]}`);

  const terminal = `T${(h % 3) + 1}`;
  const gate = `${'ABCDE'[h % 5]}${((h >> 3) % 30) + 1}`;

  // ~30% of trips show a delay, sized 15 / 25 / 35 / 45 min.
  const delayed = h % 10 < 3;
  const delayMinutes = delayed ? 15 + ((h >> 5) % 4) * 10 : 0;

  const depart = parseTime(trip.flightDepartureTime);
  const boarding = depart != null ? fmtTime(depart - 40) : undefined;
  const estimatedDeparture =
    delayed && depart != null ? fmtTime(depart + delayMinutes) : undefined;

  return {
    terminal,
    gate,
    status: delayed ? 'delayed' : 'on-time',
    delayMinutes,
    boarding,
    estimatedDeparture,
  };
}

export function hotelDayStatus(trip: Trip): HotelDayStatus | null {
  if (!trip.hotel) return null;
  const h = hash(`${trip.hotel}|${trip.dates[0]}`);
  const checkIn = (h & 1) === 0 ? '2:00 PM' : '3:00 PM';
  const checkOut = (h & 2) === 0 ? '11:00 AM' : '12:00 PM';
  return { checkIn, checkOut };
}
