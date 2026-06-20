import { registerProcessor } from '../planEngine.js';
import { flightsProcessor } from './flights.js';
import { hotelsProcessor } from './hotels.js';
import { visaProcessor } from './visa.js';
import { weatherProcessor } from './weather.js';
import { currencyProcessor } from './currency.js';
import { foodProcessor } from './food.js';
import { insuranceProcessor } from './insurance.js';
import { immigrationProcessor } from './immigration.js';
import { prepChecklistProcessor } from './prepChecklist.js';

export function registerAllProcessors(): void {
  registerProcessor(flightsProcessor);
  registerProcessor(hotelsProcessor);
  registerProcessor(visaProcessor);
  registerProcessor(weatherProcessor);
  registerProcessor(currencyProcessor);
  registerProcessor(foodProcessor);
  registerProcessor(insuranceProcessor);
  registerProcessor(immigrationProcessor);
  // Prep checklist runs last so it can read fresh visa/weather summaries.
  registerProcessor(prepChecklistProcessor);
}
