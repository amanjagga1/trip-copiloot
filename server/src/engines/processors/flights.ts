import type { PlanProcessor } from '../planEngine.js';
import { hasFlightInfo, missingFlightFields } from './flightInfo.js';

export const flightsProcessor: PlanProcessor = {
  kind: 'flights',
  watches: [
    'flightOrigin',
    'flightDestination',
    'flightDepartureTime',
    'flightArrivalTime',
  ],
  prereqsMet: () => true,
  run: async trip => {
    if (hasFlightInfo(trip)) {
      const route = `${trip.flightOrigin} → ${trip.flightDestination}`;
      const times = `${trip.flightDepartureTime}–${trip.flightArrivalTime}`;
      const ref = trip.flightNumber ? ` (${trip.flightNumber})` : '';
      return {
        status: 'satisfied',
        summary: `Flight ${route}, ${times}${ref}`,
      };
    }
    const missing = missingFlightFields(trip);
    return {
      status: 'required',
      summary: `Flight details incomplete — missing ${missing.join(', ')}`,
    };
  },
};
