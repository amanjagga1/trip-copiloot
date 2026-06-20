import type { TripNode } from '@trip-engine/shared';
import styles from './PrepChecklistItem.module.css';

interface Props {
  node: TripNode;
  onDone: () => void;
  onSkip: () => void;
}

// Compact single-row checklist item. A tick marks the item done; a cross
// marks it not needed (skipped). No popup — the row is the whole interaction.
export function PrepChecklistItem({ node, onDone, onSkip }: Props) {
  const done = node.status === 'done';
  const skipped = node.status === 'skipped';
  const isMust = node.tags?.includes('priority:must');

  return (
    <div
      className={`${styles.row} ${done ? styles.isDone : ''} ${skipped ? styles.isSkipped : ''}`}
    >
      <span className={styles.title}>
        {node.title}
        {isMust && !done && !skipped && <span className={styles.mustDot} title="Must" />}
      </span>
      <div className={styles.actions}>
        <button
          type="button"
          className={`${styles.btn} ${styles.tick} ${done ? styles.active : ''}`}
          aria-label="Mark done"
          aria-pressed={done}
          onClick={onDone}
        >
          <TickIcon />
        </button>
        <button
          type="button"
          className={`${styles.btn} ${styles.cross} ${skipped ? styles.active : ''}`}
          aria-label="Not needed"
          aria-pressed={skipped}
          onClick={onSkip}
        >
          <CrossIcon />
        </button>
      </div>
    </div>
  );
}

const TickIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const CrossIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);
