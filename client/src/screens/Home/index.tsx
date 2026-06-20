import { useEffect } from 'react';
import { useTripStore } from '../../store/tripStore';
import { WhatNextCard } from './WhatNextCard';
import { SuggestionsStrip } from './SuggestionsStrip';
import styles from './Home.module.css';

export function HomeScreen() {
  const {
    activeTrip,
    whatNext,
    nodes,
    suggestions,
    refreshActive,
    openVoice,
    openCantDo,
    openActivitySheet,
    markNodeDone,
  } = useTripStore();

  useEffect(() => {
    if (!activeTrip) return;
    refreshActive();
  }, [activeTrip?.id, refreshActive]);

  if (!activeTrip) {
    return (
      <div className={styles.empty}>
        <p>No active trip.</p>
        <a href="/trips" className={styles.cta}>+ Create your first trip</a>
      </div>
    );
  }

  const todayIndex = getTodayIndex(activeTrip.dates[0]);
  const dayLabel = `Day ${todayIndex + 1} · ${formatDate(activeTrip.dates[0], todayIndex)}`;

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <button className={styles.menuBtn} aria-label="Menu">☰</button>
          <div>
            <div className={styles.destination}>{activeTrip.destination ?? 'Untitled trip'}</div>
            <div className={styles.dayLabel}>{dayLabel}</div>
          </div>
        </div>
        <button className={styles.micBtn} onClick={openVoice} aria-label="Voice input">🎙</button>
      </header>

      <section className={styles.whatNext}>
        <div className={styles.sectionLabel}>WHAT'S NEXT?</div>
        {whatNext ? (
          <WhatNextCard
            whatNext={whatNext}
            onCantDo={openCantDo}
            onMarkDone={(nodeId) => markNodeDone(activeTrip.id, nodeId)}
            onStartNavigation={(nodeId) => {
              const node = nodes.find(n => n.id === nodeId) ?? whatNext.now;
              if (node) openActivitySheet(node);
            }}
          />
        ) : (
          <div className={styles.loading}>Computing your next step…</div>
        )}
      </section>

      {suggestions.length > 0 && (
        <section className={styles.suggestions}>
          <SuggestionsStrip
            suggestions={suggestions}
            tripId={activeTrip.id}
            dayIndex={todayIndex}
          />
        </section>
      )}
    </div>
  );
}

function getTodayIndex(tripStart: string): number {
  const start = new Date(tripStart);
  start.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.floor((today.getTime() - start.getTime()) / 86400000));
}

function formatDate(tripStart: string, dayOffset: number): string {
  const d = new Date(tripStart);
  d.setDate(d.getDate() + dayOffset);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
}
