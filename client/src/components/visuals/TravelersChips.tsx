import type { TripTravelers } from '@trip-engine/shared';
import styles from './TravelersChips.module.css';

interface Props {
  travelers: TripTravelers;
  variant?: 'overlay' | 'card';
}

// Compact visual rep of who's on the trip — adult silhouettes + child labels.
// "overlay" variant is for top-of-photo placement (white text + shadow);
// "card" is for inline cards (uses theme colors).
export function TravelersChips({ travelers, variant = 'card' }: Props) {
  const adultCount = travelers.adults;
  const children = travelers.children;
  const klass = variant === 'overlay' ? styles.overlay : styles.card;

  return (
    <div className={`${styles.row} ${klass}`}>
      <div className={styles.stack}>
        {Array.from({ length: Math.min(adultCount, 3) }).map((_, i) => (
          <span key={`a${i}`} className={styles.bubble} aria-hidden>
            🧑
          </span>
        ))}
        {children.slice(0, 2).map((c, i) => (
          <span key={`c${i}`} className={styles.bubble} aria-hidden>
            {c.label === 'infant' ? '👶' : c.age && c.age < 13 ? '🧒' : '👦'}
          </span>
        ))}
      </div>
      <span className={styles.label}>
        {adultCount} adult{adultCount !== 1 ? 's' : ''}
        {children.length > 0 && (
          <>
            {' · '}
            {children.length} {children.length === 1 ? 'child' : 'children'}
            {children.some(c => c.label || c.age) && (
              <> ({children.map(c => c.label ?? `age ${c.age}`).join(', ')})</>
            )}
          </>
        )}
      </span>
    </div>
  );
}
