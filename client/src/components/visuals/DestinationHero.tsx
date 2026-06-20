import type { Trip } from '@trip-engine/shared';
import styles from './DestinationHero.module.css';
import { TravelersChips } from './TravelersChips';

const PHASE_LABEL: Record<Trip['phase'], string> = {
  plan: 'Planning',
  prep: 'Prep',
  travel: 'Travel day',
  day: 'In trip',
  departure: 'Heading home',
};

// Hero banner shown at the top of Plan / Prep / Travel / Departure screens.
// Falls back to a vivid gradient + emoji when no destination photo is set.
export function DestinationHero({ trip }: { trip: Trip }) {
  const start = new Date(trip.dates[0]);
  const end = new Date(trip.dates[1]);
  const sameMonth =
    start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const dateLabel = sameMonth
    ? `${start.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('en-US', { day: 'numeric', year: 'numeric' })}`
    : `${start.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} → ${end.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const dayCount = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;

  return (
    <div className={styles.hero}>
      {trip.photoUrl ? (
        <img className={styles.photo} src={trip.photoUrl} alt={trip.destination} />
      ) : (
        <div className={styles.photoFallback}>
          <span className={styles.fallbackEmoji}>✈</span>
        </div>
      )}
      <div className={styles.gradient} />
      <span className={styles.phaseBadge}>{PHASE_LABEL[trip.phase]}</span>
      <div className={styles.content}>
        <div className={styles.eyebrow}>YOUR TRIP</div>
        <h1 className={styles.destination}>{trip.destination}</h1>
        <div className={styles.metaRow}>
          <span>{dateLabel}</span>
          <span className={styles.dot}>·</span>
          <span>{dayCount} days</span>
        </div>
        <div className={styles.travelers}>
          <TravelersChips travelers={trip.travelers} variant="overlay" />
        </div>
      </div>
    </div>
  );
}
