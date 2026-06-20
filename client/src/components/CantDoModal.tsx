import { useState } from 'react';
import { useTripStore } from '../store/tripStore';
import { engineApi } from '../services/api';
import type { CantDoReason } from '@trip-engine/shared';
import styles from './CantDoModal.module.css';

const reasons: Array<{ id: CantDoReason; label: string; emoji: string }> = [
  { id: 'running_late', label: 'Running late', emoji: '⏰' },
  { id: 'not_interested', label: 'Not interested anymore', emoji: '🤷' },
  { id: 'place_closed', label: 'Place is closed', emoji: '🚫' },
  { id: 'too_tired', label: 'Too tired', emoji: '😴' },
  { id: 'something_else', label: 'Something else', emoji: '💬' },
];

export function CantDoModal() {
  const { cantDoNodeId, activeTrip, closeCantDo, refreshActive } = useTripStore();
  const [submitting, setSubmitting] = useState(false);

  if (!cantDoNodeId || !activeTrip) return null;

  const handleReason = async (reason: CantDoReason) => {
    setSubmitting(true);
    try {
      await engineApi.cantDo(activeTrip.id, cantDoNodeId, { reason });
      await refreshActive();
      closeCantDo();
    } catch (err) {
      console.error('cantDo failed', err);
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={closeCantDo}>
      <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
        <button className={styles.closeBtn} onClick={closeCantDo}>×</button>

        <div className={styles.title}>Can't do this?</div>
        <div className={styles.subtitle}>Let us know what's up.</div>

        <div className={styles.list}>
          {reasons.map(r => (
            <button
              key={r.id}
              className={styles.reasonBtn}
              onClick={() => handleReason(r.id)}
              disabled={submitting}
            >
              <span className={styles.reasonEmoji}>{r.emoji}</span>
              <span className={styles.reasonLabel}>{r.label}</span>
              <span className={styles.chevron}>›</span>
            </button>
          ))}
        </div>

        <div className={styles.divider}>Other options</div>

        <button className={styles.altBtn} onClick={() => handleReason('not_interested')}>
          <span className={styles.altIcon}>🔄</span>
          <div className={styles.altBody}>
            <div className={styles.altTitle}>Show me alternatives nearby</div>
            <div className={styles.altSub}>Find something else to do</div>
          </div>
        </button>

        <button className={styles.altBtn} onClick={() => handleReason('something_else')}>
          <span className={styles.altIcon}>⏭</span>
          <div className={styles.altBody}>
            <div className={styles.altTitle} style={{ color: 'var(--danger)' }}>Skip this activity</div>
            <div className={styles.altSub}>We'll adjust the plan</div>
          </div>
        </button>
      </div>
    </div>
  );
}
