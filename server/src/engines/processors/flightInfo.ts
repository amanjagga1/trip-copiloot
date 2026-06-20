import type { Trip } from '@trip-engine/shared';

// The four fields that constitute "enough flight information" for downstream
// processors (visa, currency, insurance) to run. flightNumber alone does not
// satisfy this — the LLM is expected to resolve a number into these fields
// (or ask the user) before downstream watchers fire.
export function hasFlightInfo(trip: Trip): boolean {
  return Boolean(
    trip.flightOrigin &&
      trip.flightDestination &&
      trip.flightDepartureTime &&
      trip.flightArrivalTime
  );
}

export function missingFlightFields(trip: Trip): string[] {
  const missing: string[] = [];
  if (!trip.flightOrigin) missing.push('origin');
  if (!trip.flightDestination) missing.push('destination');
  if (!trip.flightDepartureTime) missing.push('departure time');
  if (!trip.flightArrivalTime) missing.push('arrival time');
  return missing;
}
