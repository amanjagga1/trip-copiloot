import type { LeaveTimeResult } from '@trip-engine/shared';
import styles from './TimingCard.module.css';

// Structured answer to a "what time should I leave?" question. Rendered in
// chat in place of the tool-status line — the card IS the answer (the LLM is
// instructed not to restate it in prose). Falls back to a degraded state when
// timingEngine couldn't resolve coords or reach Maps.
export function TimingCard({ data }: { data: LeaveTimeResult }) {
  const degraded = !data.leaveBy;

  if (degraded) {
    return (
      <div className={`${styles.card} ${styles.degraded}`}>
        <div className={styles.clock}>🕒</div>
        <div className={styles.degradedBody}>
          <div className={styles.degradedTitle}>
            {data.origin.label} → {data.destination.label}
          </div>
          <div className={styles.degradedHint}>
            {data.warning ?? "Couldn't compute a leave time."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <div className={styles.eyebrow}>Leave by</div>
        <div className={styles.leaveTime}>{data.leaveBy}</div>
        <div className={styles.subline}>
          {data.basis === 'arriveBy' ? `to arrive by ${data.arriveBy}` : `arrive ~${data.arriveBy}`}
        </div>
      </div>

      <div className={styles.route}>
        <div className={styles.endpoint}>
          <div className={styles.endpointLabel}>From</div>
          <div className={styles.place}>{data.origin.label}</div>
        </div>
        <div className={styles.connector}>
          <span className={styles.dot} />
          <span className={styles.line} />
          <span className={styles.travelChip}>{data.travelTime}</span>
          <span className={styles.line} />
          <span className={styles.pin}>📍</span>
        </div>
        <div className={`${styles.endpoint} ${styles.endpointRight}`}>
          <div className={styles.endpointLabel}>To</div>
          <div className={styles.place}>{data.destination.label}</div>
        </div>
      </div>

      {data.staticMapUrl && (
        <img className={styles.map} src={data.staticMapUrl} alt="Route preview" loading="lazy" />
      )}
    </div>
  );
}
