import type { Trip } from '@trip-engine/shared';
import type { FlightDayStatus } from '../../services/dayOfStatus';
import { ShareTicketPrompt } from './TicketShare';
import styles from './FlightCard.module.css';

// Map of common IATA airline codes → name + brand color. Unknown codes get a
// generic gradient. We intentionally keep this in-app (no external CDN) so
// the card is offline-friendly.
const AIRLINES: Record<string, { name: string; from: string; to: string }> = {
  AI: { name: 'Air India', from: '#e21c1c', to: '#ff6f3c' },
  '6E': { name: 'IndiGo', from: '#1d4ed8', to: '#60a5fa' },
  UK: { name: 'Vistara', from: '#3b1574', to: '#a855f7' },
  SG: { name: 'SpiceJet', from: '#dc2626', to: '#fbbf24' },
  IX: { name: 'Air India Express', from: '#fb923c', to: '#facc15' },
  EK: { name: 'Emirates', from: '#b91c1c', to: '#f87171' },
  QR: { name: 'Qatar Airways', from: '#5b1149', to: '#a21caf' },
  EY: { name: 'Etihad', from: '#9a3412', to: '#facc15' },
  SQ: { name: 'Singapore Airlines', from: '#0f4c81', to: '#3b82f6' },
  TG: { name: 'Thai Airways', from: '#5b21b6', to: '#fbbf24' },
  CX: { name: 'Cathay Pacific', from: '#065f46', to: '#10b981' },
  AA: { name: 'American', from: '#0a3a72', to: '#cc3344' },
  BA: { name: 'British Airways', from: '#0a3a72', to: '#dc2626' },
  LH: { name: 'Lufthansa', from: '#fbbf24', to: '#0a3a72' },
};

function parseAirline(flightNumber?: string): { iata: string; airline: typeof AIRLINES[string] | null } {
  if (!flightNumber) return { iata: '', airline: null };
  const m = flightNumber.match(/^([A-Z0-9]{2,3})\s*\d+/i);
  const iata = (m?.[1] ?? '').toUpperCase();
  return { iata, airline: AIRLINES[iata] ?? null };
}

export function FlightCard({
  trip,
  dayStatus,
  onShareTicket,
}: {
  trip: Trip;
  dayStatus?: FlightDayStatus | null;
  // When provided (prep screen, ticket not yet shared), renders a prompt
  // asking the user to upload their ticket so it's ready on travel day.
  onShareTicket?: (dataUrl: string) => void | Promise<void>;
}) {
  // Show the card whenever we have any flight info to display — origin,
  // destination, times, or a flight number. The four route fields are
  // enough to render a useful card even without the booking ref.
  const hasAnyFlightInfo =
    trip.flightOrigin ||
    trip.flightDestination ||
    trip.flightDepartureTime ||
    trip.flightArrivalTime ||
    trip.flightNumber;

  if (!hasAnyFlightInfo) {
    return (
      <div className={`${styles.card} ${styles.empty}`}>
        <div className={styles.emptyIcon}>✈</div>
        <div className={styles.emptyText}>
          <div className={styles.emptyTitle}>No flight yet</div>
          <div className={styles.emptyHint}>Tell chat your flight — e.g. "AI302 at 9 PM from Delhi to Goa"</div>
        </div>
      </div>
    );
  }

  const { iata, airline } = parseAirline(trip.flightNumber);
  const gradient = airline
    ? { background: `linear-gradient(135deg, ${airline.from} 0%, ${airline.to} 100%)` }
    : { background: 'linear-gradient(135deg, #1f2937 0%, #4b5563 100%)' };

  const origin = trip.flightOrigin ?? '—';
  const dest = trip.flightDestination ?? trip.destination ?? '—';

  return (
    <div className={styles.card}>
      <div className={styles.brandStripe} style={gradient}>
        <div className={styles.airlineBadge}>
          <span className={styles.airlineCode}>{iata || '✈'}</span>
        </div>
        <div className={styles.airlineName}>{airline?.name ?? 'Flight'}</div>
        <div className={styles.flightNumber}>{trip.flightNumber ?? '—'}</div>
      </div>
      <div className={styles.routeRow}>
        <div className={styles.endpoint}>
          <div className={styles.airport}>{abbreviate(origin)}</div>
          <div className={styles.time}>{trip.flightDepartureTime ?? '—'}</div>
          <div className={styles.label}>Depart</div>
        </div>
        <div className={styles.routeLine}>
          <div className={styles.dotLeft} />
          <div className={styles.line} />
          <div className={styles.plane}>✈</div>
          <div className={styles.line} />
          <div className={styles.dotRight} />
        </div>
        <div className={styles.endpoint}>
          <div className={styles.airport}>{abbreviate(dest)}</div>
          <div className={styles.time}>{trip.flightArrivalTime ?? '—'}</div>
          <div className={styles.label}>Arrive</div>
        </div>
      </div>
      {dayStatus && (
        <div className={styles.dayStatus}>
          <div className={styles.statusGrid}>
            <div className={styles.statusCell}>
              <div className={styles.statusLabel}>Terminal</div>
              <div className={styles.statusValue}>{dayStatus.terminal}</div>
            </div>
            <div className={styles.statusCell}>
              <div className={styles.statusLabel}>Gate</div>
              <div className={styles.statusValue}>{dayStatus.gate}</div>
            </div>
            <div className={styles.statusCell}>
              <div className={styles.statusLabel}>Boarding</div>
              <div className={styles.statusValue}>{dayStatus.boarding ?? '—'}</div>
            </div>
            <div className={styles.statusCell}>
              <div className={styles.statusLabel}>Status</div>
              {dayStatus.status === 'delayed' ? (
                <div className={`${styles.statusBadge} ${styles.delayed}`}>
                  Delayed {dayStatus.delayMinutes}m
                </div>
              ) : (
                <div className={`${styles.statusBadge} ${styles.onTime}`}>On time</div>
              )}
            </div>
          </div>
          <div className={styles.statusFoot}>
            {dayStatus.status === 'delayed' && dayStatus.estimatedDeparture
              ? `Now departing ~${dayStatus.estimatedDeparture} · placeholder status`
              : 'Placeholder status — not a live feed'}
          </div>
        </div>
      )}
      {onShareTicket && (
        <ShareTicketPrompt label="ticket" onShare={onShareTicket} />
      )}
    </div>
  );
}

// "Delhi" → "DEL", "DEL" stays "DEL", longer names get first 3 letters.
function abbreviate(s: string): string {
  if (!s) return '—';
  if (s.length <= 4 && /^[A-Z]+$/.test(s)) return s;
  // Take the first word, uppercase first 3 letters
  const word = s.split(/[\s,]+/)[0];
  return word.slice(0, 3).toUpperCase();
}
