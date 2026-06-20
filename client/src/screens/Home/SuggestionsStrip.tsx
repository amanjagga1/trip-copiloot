import type { Suggestion } from '@trip-engine/shared';
import { useTripStore } from '../../store/tripStore';
import styles from './SuggestionsStrip.module.css';

interface Props {
  suggestions: Suggestion[];
  tripId: string;
  dayIndex: number;
}

export function SuggestionsStrip({ suggestions, tripId, dayIndex }: Props) {
  const { addSuggestionToGraph, suppressSuggestion } = useTripStore();

  const handleAdd = (s: Suggestion) => {
    addSuggestionToGraph(tripId, s, dayIndex);
  };

  const handleDismiss = (s: Suggestion) => {
    suppressSuggestion(tripId, s.id);
  };

  return (
    <div className={styles.section}>
      <div className={styles.header}>
        <span className={styles.label}>Suggestions for you</span>
        <a href="#" className={styles.seeAll}>See all</a>
      </div>

      <div className={styles.list}>
        {suggestions.slice(0, 3).map(s => (
          <div key={s.id} className={styles.card}>
            <div className={styles.imageWrap}>
              {s.photoUrl ? (
                <img src={s.photoUrl} alt={s.title} className={styles.image} />
              ) : (
                <div className={styles.imagePlaceholder} />
              )}
            </div>

            <div className={styles.body}>
              <div className={styles.cardTitle}>{s.title}</div>
              <div className={styles.meta}>
                {s.location && <span>{s.location}</span>}
                {s.rating && <span> · {s.rating} ★</span>}
              </div>
              {s.reason && <div className={styles.reason}>{s.reason}</div>}
            </div>

            <div className={styles.actions}>
              <button className={styles.addBtn} onClick={() => handleAdd(s)}>Add</button>
              <button className={styles.dismissBtn} onClick={() => handleDismiss(s)} aria-label="Dismiss">×</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
