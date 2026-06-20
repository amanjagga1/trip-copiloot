import { NavLink, useLocation } from 'react-router-dom';
import { useTripStore } from '../store/tripStore';
import styles from './BottomNav.module.css';

interface PhaseTab {
  to: string;
  label: string;
  icon: (active: boolean) => JSX.Element;
  // Other paths that should also light up this tab.
  altPrefixes?: string[];
}

const TABS: PhaseTab[] = [
  { to: '/phase/plan', label: 'Plan', icon: PlanIcon },
  { to: '/phase/prep', label: 'Prep', icon: PrepIcon },
  { to: '/phase/travel', label: 'Travel', icon: TravelIcon },
  {
    to: '/phase/trip',
    label: 'On Trip',
    icon: TripIcon,
    altPrefixes: ['/phase/day/', '/timeline'],
  },
  { to: '/phase/departure', label: 'Departure', icon: DepartureIcon },
];

const UNPLANNED_TAB: PhaseTab = {
  to: '/phase/unplanned',
  label: 'Unplanned',
  icon: UnplannedIcon,
};

export function BottomNav() {
  const phase = useTripStore(s => s.phase);
  const location = useLocation();

  const isTabActive = (t: PhaseTab) =>
    location.pathname === t.to ||
    (t.altPrefixes?.some(p => location.pathname.startsWith(p)) ?? false);

  const onTripActive = location.pathname.startsWith('/phase/trip') ||
    location.pathname.startsWith('/phase/day/');

  const tabs = phase?.extraTabs?.includes('unplanned') ? [...TABS, UNPLANNED_TAB] : TABS;

  return (
    <nav className={styles.nav} aria-label="Trip phases">
      <div className={styles.row}>
        {tabs.map(t => {
          const active = isTabActive(t);
          const showDot = t.label === 'On Trip' && phase?.activeDayIndex !== undefined && phase.activeDayIndex >= 0 && !onTripActive;
          return (
            <NavLink
              key={t.to}
              to={t.to}
              className={`${styles.tab} ${active ? styles.active : ''}`}
            >
              <span className={styles.iconWrap}>
                {t.icon(active)}
                {showDot && <span className={styles.dot} aria-hidden />}
              </span>
              <span className={styles.label}>{t.label}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

function PlanIcon(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5h12" /><path d="M4 12h16" /><path d="M4 19h10" />
      <circle cx="19" cy="5" r="1.6" fill={active ? 'currentColor' : 'none'} />
    </svg>
  );
}

function PrepIcon(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 7h14l-1.2 12.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 7z" />
      <path d="M9 7V5a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

function TravelIcon(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 16.5 21 8l-1.5 4.5-7 2.5-2.5 5-2-3-5-1z" />
    </svg>
  );
}

function TripIcon(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z" />
      <circle cx="12" cy="9" r="2.5" fill={active ? 'currentColor' : 'none'} />
    </svg>
  );
}

function DepartureIcon(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 20h18" />
      <path d="M21 14 9.5 11 7 6l2 0 4 3.5 5-1.2a2 2 0 0 1 2.4 2.4L21 14z" />
    </svg>
  );
}

function UnplannedIcon(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8" strokeDasharray="3 3" />
      <path d="M12 8v4" /><circle cx="12" cy="15.5" r="0.6" fill="currentColor" />
    </svg>
  );
}
