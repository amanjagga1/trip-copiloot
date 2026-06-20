import { NavLink } from 'react-router-dom';
import { useTripStore } from '../store/tripStore';
import styles from './Sidebar.module.css';

// Persistent on desktop (≥1024), drawer with backdrop on mobile.
// CSS owns the responsive switching — the component always renders.
export function Sidebar() {
  const {
    sidebarOpen,
    closeSidebar,
    trips,
    activeTrip,
    setActiveTrip,
    resetChatThread,
    openChatSheet,
  } = useTripStore();

  const handlePick = async (tripId: string) => {
    const trip = trips.find(t => t.id === tripId);
    if (trip && trip.id !== activeTrip?.id) {
      await setActiveTrip(trip);
      resetChatThread();
    }
    closeSidebar();
    openChatSheet();
  };

  const handleNewTrip = async () => {
    await setActiveTrip(null);
    resetChatThread();
    closeSidebar();
    openChatSheet();
  };

  return (
    <>
      {/* Mobile-only backdrop */}
      <div
        className={`${styles.backdrop} ${sidebarOpen ? styles.backdropOpen : ''}`}
        onClick={closeSidebar}
        aria-hidden
      />

      <aside
        className={`${styles.panel} ${sidebarOpen ? styles.panelOpen : ''}`}
        aria-label="Trips"
      >
        <div className={styles.brandRow}>
          <div className={styles.brandMark} aria-hidden>
            <BrandGlyph />
          </div>
          <div className={styles.brandText}>
            <div className={styles.brandTitle}>Trip Engine</div>
            <div className={styles.brandSub}>Plan, prep, execute</div>
          </div>
        </div>

        <button className={styles.newBtn} onClick={handleNewTrip}>
          <span className={styles.newPlus}>+</span>
          <span>New trip</span>
        </button>

        <div className={styles.sectionLabel}>YOUR TRIPS</div>
        <nav className={styles.list}>
          {trips.length === 0 && (
            <div className={styles.empty}>No trips yet.<br />Start one in chat.</div>
          )}
          {trips.map(t => {
            const isActive = activeTrip?.id === t.id;
            return (
              <button
                key={t.id}
                className={`${styles.tripRow} ${isActive ? styles.active : ''}`}
                onClick={() => handlePick(t.id)}
              >
                {t.photoUrl ? (
                  <img src={t.photoUrl} alt="" className={styles.thumb} />
                ) : (
                  <div className={styles.thumbFallback}>
                    {t.destination?.[0]?.toUpperCase() ?? '✈'}
                  </div>
                )}
                <div className={styles.tripBody}>
                  <div className={styles.tripDest}>{t.destination}</div>
                  <div className={styles.tripMeta}>
                    {formatDateRange(t.dates[0], t.dates[1])}
                  </div>
                </div>
                <span
                  className={`${styles.phaseDot} ${styles[`phase_${t.phase}`]}`}
                  title={t.phase}
                  aria-hidden
                />
              </button>
            );
          })}
        </nav>

        <div className={styles.bottomLinks}>
          <NavLink
            to="/profile"
            onClick={closeSidebar}
            className={({ isActive }) => `${styles.linkRow} ${isActive ? styles.linkActive : ''}`}
          >
            <ProfileIcon />
            <span>Profile</span>
          </NavLink>
        </div>
      </aside>
    </>
  );
}

function formatDateRange(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const sFmt = sameMonth ? s.getDate().toString() : s.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  const eFmt = e.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  return `${sFmt} – ${eFmt}`;
}

const BrandGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
    <path
      d="M3 12 L10 5 L17 12 L21 12 M10 5 L10 19"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const ProfileIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 21c0-3.3 3.1-6 7-6s7 2.7 7 6" />
  </svg>
);
