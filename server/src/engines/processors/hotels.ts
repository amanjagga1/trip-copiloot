import type { PlanProcessor } from '../planEngine.js';

export const hotelsProcessor: PlanProcessor = {
  kind: 'hotels',
  watches: ['hotel'],
  prereqsMet: () => true,
  run: async trip => {
    if (trip.hotel) {
      return {
        status: 'satisfied',
        summary: `Staying at ${trip.hotel}`,
      };
    }
    return {
      status: 'required',
      summary: 'No hotel booked yet',
    };
  },
};
