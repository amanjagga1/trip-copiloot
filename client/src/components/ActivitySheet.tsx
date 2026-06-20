import { useTripStore } from '../store/tripStore';
import styles from './ActivitySheet.module.css';

export function ActivitySheet() {
  const {
    activeNodeSheet: node,
    activeTrip,
    nodes,
    reminders,
    closeActivitySheet,
    openActivitySheet,
    markNodeDone,
    markNodeSkipped,
    openCantDo,
  } = useTripStore();

  if (!node || !activeTrip) return null;
  const subActivities = nodes.filter(n => n.parentId === node.id);
  const nodeReminders = reminders.filter(r => r.triggerNodeId === node.id);
  // Flights (travel) and activities can be booked. Prep tasks and sub-notes
  // (e.g. individual rides) are not standalone-purchasable.
  const purchasable = node.type === 'activity' || node.type === 'travel';

  const handleDone = async () => {
    await markNodeDone(activeTrip.id, node.id);
    closeActivitySheet();
  };

  const handleSkip = async () => {
    await markNodeSkipped(activeTrip.id, node.id);
    closeActivitySheet();
  };

  return (
    <div className={styles.overlay} onClick={closeActivitySheet}>
      <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
        {node.photoUrl && (
          <div className={styles.heroWrap}>
            <img src={node.photoUrl} alt={node.title} className={styles.hero} />
            <button className={styles.closeBtn} onClick={closeActivitySheet}>×</button>
          </div>
        )}

        <div className={styles.body}>
          <div className={styles.titleRow}>
            <div>
              <h2 className={styles.title}>{node.title}</h2>
              {node.location?.name && (
                <div className={styles.location}>
                  <PinIcon /> {node.location.name}
                </div>
              )}
            </div>
            <button className={styles.editBtn} aria-label="Edit"><EditIcon /></button>
          </div>

          <div className={styles.metaRow}>
            {node.time?.preferred && (
              <div className={styles.metaItem}>
                <ClockIcon /> Today, {node.time.preferred}
                {node.time.window && (
                  <span className={styles.windowHint}>
                    {' '} · window {node.time.window[0]} – {node.time.window[1]}
                  </span>
                )}
              </div>
            )}
            {node.tags && node.tags.length > 0 && (
              <div className={styles.tags}>
                {node.tags.map(t => <span key={t} className={styles.tag}>{t}</span>)}
              </div>
            )}
          </div>

          {node.notes && (
            <div className={styles.userNoteBlock}>
              <div className={styles.sectionLabel}>Your notes</div>
              <p className={styles.userNoteText}>{node.notes}</p>
            </div>
          )}

          {nodeReminders.length > 0 && (
            <div className={styles.section}>
              <div className={styles.sectionLabel}>Reminders</div>
              <ul className={styles.bulletList}>
                {nodeReminders.map(r => (
                  <li key={r.id}>{r.text}</li>
                ))}
              </ul>
            </div>
          )}

          {subActivities.length > 0 && (
            <div className={styles.section}>
              <div className={styles.sectionLabel}>Inside this activity ({subActivities.length})</div>
              <ul className={styles.subList}>
                {subActivities
                  .sort((a, b) => a.order - b.order)
                  .map(sub => (
                    <li key={sub.id}>
                      <button
                        className={styles.subItem}
                        type="button"
                        onClick={() => openActivitySheet(sub)}
                      >
                        <span className={styles.subBullet}>{sub.status === 'done' ? '✓' : '○'}</span>
                        <span className={styles.subTitle}>{sub.title}</span>
                        {sub.time?.preferred && (
                          <span className={styles.subTime}>{sub.time.preferred}</span>
                        )}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {node.brief?.essentials && node.brief.essentials.length > 0 && (
            <div className={styles.section}>
              <div className={styles.sectionLabel}>Good to know</div>
              <ul className={styles.bulletList}>
                {node.brief.essentials.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div>
          )}

          {node.brief?.checklist && node.brief.checklist.length > 0 && (
            <div className={styles.section}>
              <div className={styles.sectionLabel}>What to bring</div>
              <ul className={styles.bulletList}>
                {node.brief.checklist.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div>
          )}

          {node.brief?.bookingInfo && (
            <div className={styles.bookingCard}>
              <strong>Booking:</strong> {node.brief.bookingInfo}
            </div>
          )}

          {purchasable && (
            <div className={styles.bookingCtas}>
              <button type="button" className={styles.ctaSecondary}>
                <TicketIcon /> Upload tickets
              </button>
              <button type="button" className={styles.ctaPrimary}>
                <CartIcon /> Purchase
              </button>
            </div>
          )}

          <div className={styles.actionsLabel}>ACTIONS</div>
          <div className={styles.actions}>
            <button className={styles.actionRow}>
              <span>🔄</span> Replace activity <span className={styles.chevron}>›</span>
            </button>
            <button className={styles.actionRow}>
              <ClockIcon /> Change time <span className={styles.chevron}>›</span>
            </button>
            <button className={styles.actionRow}>
              <PinIcon /> Change location <span className={styles.chevron}>›</span>
            </button>
            <button className={styles.actionRowDanger} onClick={handleSkip}>
              <SkipIcon /> Skip this activity <span className={styles.chevron}>›</span>
            </button>
            <button className={styles.actionRowSuccess} onClick={handleDone}>
              <CheckIcon /> Mark as done <span className={styles.chevron}>›</span>
            </button>
            <button className={styles.actionRow} onClick={() => { closeActivitySheet(); openCantDo(node.id); }}>
              <span>⚠</span> Can't do this <span className={styles.chevron}>›</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const ClockIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
  </svg>
);
const PinIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" />
  </svg>
);
const EditIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 113 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);
const SkipIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);
const CheckIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const TicketIcon = () => (
  <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M3 9a2 2 0 012-2h14a2 2 0 012 2v1a2 2 0 000 4v1a2 2 0 01-2 2H5a2 2 0 01-2-2v-1a2 2 0 000-4z" />
    <line x1="13" y1="7" x2="13" y2="17" strokeDasharray="2 2" />
  </svg>
);
const CartIcon = () => (
  <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
    <path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" />
  </svg>
);
