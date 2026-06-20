import { useTripStore } from '../../store/tripStore';
import type { Trip, TripPhase } from '@trip-engine/shared';
import { TravelersChips } from '../../components/visuals/TravelersChips';
import styles from './Trips.module.css';

const phaseLabels: Record<TripPhase, { label: string; tone: string }> = {
  plan: { label: 'PLANNING', tone: 'neutral' },
  prep: { label: 'PREPARING', tone: 'warn' },
  travel: { label: 'TRAVELING', tone: 'info' },
  day: { label: 'IN TRIP', tone: 'accent' },
  departure: { label: 'HEADING HOME', tone: 'info' },
};

export function TripsScreen() {
  const { trips, activeTrip, setActiveTrip, resetChatThread, openChatSheet } = useTripStore();

  const handleSelect = async (trip: Trip) => {
    if (trip.id !== activeTrip?.id) {
      await setActiveTrip(trip);
      resetChatThread();
    }
    openChatSheet();
  };

  const handleNew = async () => {
    await setActiveTrip(null);
    resetChatThread();
    openChatSheet();
  };

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <h1 className={styles.title}>Your trips</h1>
      </header>

      <button className={styles.newTripBtn} onClick={handleNew}>
        <span className={styles.plusIcon}>+</span>
        <div>
          <div className={styles.newTripTitle}>Plan a new trip</div>
          <div className={styles.newTripSub}>Tell chat where and when</div>
        </div>
      </button>

      <div className={styles.list}>
        {trips.map(trip => {
          const isActive = activeTrip?.id === trip.id;
          const phase = phaseLabels[trip.phase] ?? phaseLabels.plan;

          return (
            <button
              key={trip.id}
              className={`${styles.card} ${isActive ? styles.cardActive : ''}`}
              onClick={() => handleSelect(trip)}
            >
              <div className={styles.photoBox}>
                {trip.photoUrl ? (
                  <img src={trip.photoUrl} alt={trip.destination ?? 'Untitled trip'} className={styles.photo} />
                ) : (
                  <div className={styles.photoFallback}>✈️</div>
                )}
                <span className={`${styles.phasePill} ${styles[`tone_${phase.tone}`]}`}>
                  {phase.label}
                </span>
                {isActive && <span className={styles.activeBadge}>Active</span>}
              </div>
              <div className={styles.cardBody}>
                <div className={styles.cardTitle}>{trip.destination ?? 'Untitled trip'}</div>
                <div className={styles.cardDates}>
                  {formatDateRange(trip.dates[0], trip.dates[1])}
                </div>
                <div className={styles.cardChips}>
                  <TravelersChips travelers={trip.travelers} />
                </div>
                {(() => {
                  const flightLabel =
                    trip.flightNumber ??
                    (trip.flightOrigin && trip.flightDestination
                      ? `${trip.flightOrigin} → ${trip.flightDestination}`
                      : trip.flightOrigin ?? trip.flightDestination ?? null);
                  if (!flightLabel && !trip.hotel) return null;
                  return (
                    <div className={styles.cardLogistics}>
                      {flightLabel && <span>✈ {flightLabel}</span>}
                      {trip.hotel && <span>🏨 {trip.hotel}</span>}
                    </div>
                  );
                })()}
              </div>
            </button>
          );
        })}

        {trips.length === 0 && (
          <div className={styles.empty}>No trips yet — start one in chat.</div>
        )}
      </div>
    </div>
  );
}

function formatDateRange(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const sFmt = sameMonth ? s.getDate().toString() : s.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  const eFmt = e.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${sFmt} – ${eFmt}`;
}
