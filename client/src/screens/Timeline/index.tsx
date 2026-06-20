import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTripStore } from '../../store/tripStore';
import { ActivityCard } from '../../components/visuals/ActivityCard';
import styles from './Timeline.module.css';

export function TimelineScreen() {
  const { activeTrip, nodes, openActivitySheet, refreshActive } = useTripStore();
  const params = useParams<{ day?: string }>();

  // Build day list from trip dates
  const days = useMemo(() => {
    if (!activeTrip) return [];
    const start = new Date(activeTrip.dates[0]);
    const end = new Date(activeTrip.dates[1]);
    const list: Date[] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      list.push(new Date(d));
    }
    return list;
  }, [activeTrip?.id, activeTrip?.dates[0], activeTrip?.dates[1]]);

  const todayIndex = useMemo(() => {
    if (!activeTrip) return 0;
    const start = new Date(activeTrip.dates[0]);
    start.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.max(0, Math.floor((today.getTime() - start.getTime()) / 86400000));
  }, [activeTrip?.dates[0]]);

  // Day from URL takes precedence so bottom-nav day tabs work.
  const dayFromRoute = params.day !== undefined ? parseInt(params.day, 10) : NaN;
  const initialDay = Number.isFinite(dayFromRoute) ? dayFromRoute : todayIndex;
  const [selectedDay, setSelectedDay] = useState(initialDay);

  useEffect(() => {
    if (Number.isFinite(dayFromRoute)) setSelectedDay(dayFromRoute);
  }, [dayFromRoute]);

  useEffect(() => {
    if (activeTrip) refreshActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrip?.id]);

  const dayNodes = nodes
    .filter(n => n.dayIndex === selectedDay && !n.parentId)
    .sort((a, b) => a.order - b.order);
  const childrenByParent = new Map<string, typeof nodes>();
  for (const n of nodes) {
    if (n.parentId && n.dayIndex === selectedDay) {
      const arr = childrenByParent.get(n.parentId) ?? [];
      arr.push(n);
      childrenByParent.set(n.parentId, arr);
    }
  }

  if (!activeTrip) {
    return <div className={styles.empty}>No active trip.</div>;
  }

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div>
          <div className={styles.headerEyebrow}>{(activeTrip.destination ?? 'Untitled trip').toUpperCase()}</div>
          <div className={styles.title}>
            {days[selectedDay]?.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short' }) ?? '—'}
          </div>
        </div>
      </header>

      <div className={styles.dateStrip}>
        {days.map((d, i) => (
          <button
            key={i}
            className={`${styles.dateChip} ${i === selectedDay ? styles.dateChipActive : ''}`}
            onClick={() => setSelectedDay(i)}
          >
            <span className={styles.dayName}>
              {d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3)}
            </span>
            <span className={styles.dayNum}>{d.getDate()}</span>
            <span className={styles.dayTag}>Day {i + 1}</span>
          </button>
        ))}
      </div>

      <div className={styles.cardList}>
        {dayNodes.length === 0 ? (
          <div className={styles.emptyDay}>
            <div className={styles.emptyEmoji}>📭</div>
            <p>Nothing planned yet.</p>
            <p className={styles.hint}>Ask chat to add an activity.</p>
          </div>
        ) : (
          dayNodes.map(node => {
            const children = (childrenByParent.get(node.id) ?? []).sort((a, b) => a.order - b.order);
            const card = (
              <ActivityCard
                node={node}
                onClick={() => openActivitySheet(node)}
                subActivityCount={children.length}
              />
            );
            if (children.length === 0) return <div key={node.id}>{card}</div>;
            return (
              <details key={node.id} className={styles.subActivityGroup}>
                <summary className={styles.subActivitySummary}>
                  {card}
                  <span className={styles.subActivityToggle}>Show {children.length} item{children.length === 1 ? '' : 's'} inside</span>
                </summary>
                <ul className={styles.subActivityList}>
                  {children.map(c => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className={styles.subActivityRow}
                        onClick={() => openActivitySheet(c)}
                      >
                        <span className={styles.subActivityBullet}>{c.status === 'done' ? '✓' : '○'}</span>
                        <span className={styles.subActivityTitle}>{c.title}</span>
                        {c.time?.preferred && (
                          <span className={styles.subActivityTime}>{c.time.preferred}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })
        )}
      </div>
    </div>
  );
}
