import { useState } from 'react';
import type { WhatNextOutput } from '@trip-engine/shared';
import styles from './WhatNextCard.module.css';

interface Props {
  whatNext: WhatNextOutput;
  onCantDo: (nodeId: string) => void;
  onStartNavigation?: (nodeId: string) => void;
  onMarkDone?: (nodeId: string) => void;
}

export function WhatNextCard({ whatNext, onCantDo, onStartNavigation, onMarkDone }: Props) {
  const [expanded, setExpanded] = useState(false);
  const { now, next, later, staticMapUrl } = whatNext;

  if (!now) {
    return (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>You're all caught up.</p>
        <p className={styles.emptyHint}>Add an activity or check back later.</p>
      </div>
    );
  }

  return (
    <>
      <div className={`${styles.nowCard} ${now.asQuestion ? styles.nowCardQuestion : ''}`}>
        <div className={styles.nowHeader}>
          <span className={styles.nowBadge}>{now.asQuestion ? 'CHECK' : 'NOW'}</span>
          {now.leaveTime && (
            <span className={styles.nowLeaveTime}>
              <ClockIcon />
              Leave by {now.leaveTime}
            </span>
          )}
        </div>

        <h2 className={styles.nowTitle}>{now.rationale.summary}</h2>

        {staticMapUrl && (
          <div className={styles.mapWrap}>
            <img src={staticMapUrl} alt="Route preview" className={styles.map} loading="lazy" />
          </div>
        )}

        {(now.rationale.factors.length > 0 || now.activeReminders.length > 0) && (
          <button
            className={styles.expandBtn}
            onClick={() => setExpanded(e => !e)}
            aria-expanded={expanded}
          >
            {expanded ? 'Hide details' : 'Why this'}
            <span className={`${styles.chevron} ${expanded ? styles.chevronUp : ''}`}>›</span>
          </button>
        )}

        {expanded && (
          <div className={styles.details}>
            {now.rationale.factors.length > 0 && (
              <ul className={styles.factors}>
                {now.rationale.factors.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            )}

            {now.activeReminders.length > 0 && (
              <div className={styles.reminders}>
                <div className={styles.remindersLabel}>Reminders</div>
                {now.activeReminders.map(r => (
                  <div key={r.id} className={styles.reminderItem}>
                    <BellIcon /> {r.text}
                  </div>
                ))}
              </div>
            )}

            {now.brief?.checklist && now.brief.checklist.length > 0 && (
              <div className={styles.checklist}>
                <div className={styles.checklistLabel}>Bring with you</div>
                {now.brief.checklist.map((item, i) => (
                  <div key={i} className={styles.checklistItem}>
                    <CheckIcon /> {item}
                  </div>
                ))}
              </div>
            )}

            {now.brief?.bookingInfo && (
              <div className={styles.bookingInfo}>
                <InfoIcon /> {now.brief.bookingInfo}
              </div>
            )}
          </div>
        )}

        <div className={styles.nowActions}>
          <button className={styles.primaryBtn} onClick={() => onStartNavigation?.(now.id)}>
            <NavIcon /> Start Navigation
          </button>
          <button className={styles.secondaryBtn} onClick={() => onCantDo(now.id)}>
            Can't do this
          </button>
        </div>

        {onMarkDone && (
          <button className={styles.doneBtn} onClick={() => onMarkDone(now.id)}>
            Mark as done
          </button>
        )}
      </div>

      {next && (
        <div className={styles.nextRow}>
          <span className={styles.nextLabel}>NEXT</span>
          <div className={styles.nextContent}>
            <span className={styles.nextTitle}>{next.title}</span>
            {next.time?.preferred && (
              <span className={styles.nextTime}>{next.time.preferred}</span>
            )}
          </div>
          <span className={styles.chevron}>›</span>
        </div>
      )}

      {later.length > 0 && (
        <div className={styles.laterSection}>
          <div className={styles.laterLabel}>LATER</div>
          {later.slice(0, 3).map(item => (
            <div key={item.id} className={styles.laterItem}>
              <span className={styles.laterDot} />
              <span className={styles.laterTitle}>{item.title}</span>
              {item.time?.preferred && (
                <span className={styles.laterTime}>{item.time.preferred}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const ClockIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
  </svg>
);
const NavIcon = () => (
  <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24">
    <path d="M12 2L4 22l8-4 8 4z" />
  </svg>
);
const BellIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 01-3.4 0" />
  </svg>
);
const CheckIcon = () => (
  <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const InfoIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
  </svg>
);
