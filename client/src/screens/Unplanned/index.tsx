import { useEffect, useState } from 'react';
import type { TripNode } from '@trip-engine/shared';
import { useTripStore } from '../../store/tripStore';
import { nodesApi } from '../../services/api';
import styles from './Unplanned.module.css';

export function UnplannedScreen() {
  const activeTrip = useTripStore(s => s.activeTrip);
  const refreshActive = useTripStore(s => s.refreshActive);
  const [nodes, setNodes] = useState<TripNode[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!activeTrip) return;
    let cancelled = false;
    setLoading(true);
    nodesApi
      .unplanned(activeTrip.id)
      .then(rows => {
        if (!cancelled) setNodes(rows);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTrip?.id]);

  if (!activeTrip) {
    return (
      <div className={styles.empty}>
        <div className={styles.emptyEmoji}>📌</div>
        <p>No trip yet.</p>
      </div>
    );
  }

  const tripLength = computeTripLength(activeTrip.dates);

  const handleSchedule = async (nodeId: string, dayIndex: number) => {
    await nodesApi.schedule(activeTrip.id, nodeId, dayIndex);
    setNodes(prev => prev.filter(n => n.id !== nodeId));
    refreshActive();
  };

  return (
    <div className={styles.screen}>
      <div className={styles.intro}>
        <div className={styles.eyebrow}>UNPLANNED</div>
        <h2 className={styles.title}>Wishlist</h2>
        <p className={styles.sub}>
          Things you want to do but haven't picked a day for. Schedule them onto a day when you're ready.
        </p>
      </div>

      {loading && <div className={styles.loading}>Loading…</div>}

      {!loading && nodes.length === 0 && (
        <div className={styles.empty}>
          <p>Nothing parked here.</p>
          <p className={styles.hint}>
            Tell the assistant about an activity without naming a day — it'll land here.
          </p>
        </div>
      )}

      <ul className={styles.list}>
        {nodes.map(n => (
          <li key={n.id} className={styles.card}>
            <div className={styles.cardHead}>
              <span className={styles.cardTitle}>{n.title}</span>
              {n.location?.name && <span className={styles.cardLoc}>{n.location.name}</span>}
            </div>
            {n.notes && <p className={styles.cardNotes}>{n.notes}</p>}
            <div className={styles.actions}>
              <span className={styles.actionsLabel}>Schedule:</span>
              {Array.from({ length: tripLength }, (_, i) => i).map(day => (
                <button
                  key={day}
                  className={styles.dayBtn}
                  onClick={() => handleSchedule(n.id, day)}
                >
                  Day {day + 1}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function computeTripLength(dates: [string, string]): number {
  const start = new Date(dates[0]);
  const end = new Date(dates[1]);
  const ms = end.getTime() - start.getTime();
  const days = Math.round(ms / 86_400_000) + 1;
  return Math.max(1, days);
}
