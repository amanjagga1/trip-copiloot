import type { PlanCheck } from '@trip-engine/shared';
import styles from './ImmigrationCard.module.css';

// Shape produced by the server's `immigration` plan-check processor and
// carried on PlanCheck.details (typed as `unknown` there).
interface ImmigrationDetails {
  steps?: string[];
  tips?: string[];
  travelerNotes?: string[];
  summary?: string;
}

export function ImmigrationCard({ check }: { check: PlanCheck | undefined }) {
  // Still being generated in the background — show a light placeholder so the
  // section doesn't pop in late without warning.
  if (!check || check.status === 'pending' || check.status === 'processing') {
    return (
      <div className={`${styles.card} ${styles.pending}`}>
        <div className={styles.pendingIcon}>🛂</div>
        <div>
          <div className={styles.pendingTitle}>Preparing arrival guidance…</div>
          <div className={styles.pendingHint}>
            Immigration tips for your group will appear here shortly.
          </div>
        </div>
      </div>
    );
  }

  const d = (check.details ?? {}) as ImmigrationDetails;
  const steps = d.steps ?? [];
  const tips = d.tips ?? [];
  const travelerNotes = d.travelerNotes ?? [];

  if (steps.length === 0 && tips.length === 0 && travelerNotes.length === 0) {
    return null;
  }

  return (
    <div className={styles.card}>
      {check.summary && <div className={styles.summary}>{check.summary}</div>}

      {steps.length > 0 && (
        <div className={styles.block}>
          <div className={styles.blockLabel}>How to clear immigration</div>
          <ol className={styles.steps}>
            {steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      {travelerNotes.length > 0 && (
        <div className={`${styles.block} ${styles.notesBlock}`}>
          <div className={styles.blockLabel}>For your group</div>
          <ul className={styles.notes}>
            {travelerNotes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      {tips.length > 0 && (
        <div className={styles.block}>
          <div className={styles.blockLabel}>Tips</div>
          <ul className={styles.tips}>
            {tips.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
