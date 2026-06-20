import type { TripNode } from '@trip-engine/shared';
import styles from './ActivityCard.module.css';

interface Props {
  node: TripNode;
  onClick?: () => void;
  layout?: 'wide' | 'compact';
  subActivityCount?: number;
}

const STATUS_LABEL: Record<TripNode['status'], string> = {
  pending: 'Planned',
  active: 'Now',
  done: 'Done',
  skipped: 'Skipped',
};

export function ActivityCard({ node, onClick, layout = 'wide', subActivityCount = 0 }: Props) {
  const klass = layout === 'compact' ? styles.compact : styles.wide;
  // Weather is only meaningful for on-the-ground activities, not flights/prep.
  const weather = node.type !== 'travel' && node.type !== 'prep' ? dummyWeather(node) : null;
  // Flights (travel) and activities can be booked. Prep tasks and sub-notes
  // (e.g. individual rides) are not standalone-purchasable.
  const purchasable = node.type === 'activity' || node.type === 'travel';

  return (
    <div
      className={`${styles.card} ${klass} ${purchasable ? styles.hasCtas : ''}`}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.(); } }}
      role="button"
      tabIndex={0}
    >
      <div className={styles.photoBox}>
        {node.photoUrl ? (
          <img src={node.photoUrl} alt="" className={styles.photo} />
        ) : (
          <div className={styles.photoFallback}>{iconFor(node.type)}</div>
        )}
        <span className={`${styles.statusPill} ${styles[`status_${node.status}`]}`}>
          {STATUS_LABEL[node.status]}
        </span>
      </div>
      <div className={styles.body}>
        <div className={styles.title}>{node.title}</div>
        <div className={styles.meta}>
          {node.time?.preferred && (
            <span className={styles.metaChip}>
              <ClockIcon />
              {node.time.preferred}
            </span>
          )}
          {node.location?.name && (
            <span className={styles.metaChip}>
              <PinIcon />
              {node.location.name}
            </span>
          )}
          {subActivityCount > 0 && (
            <span className={styles.metaChip}>
              {subActivityCount} {subActivityCount === 1 ? 'item' : 'items'} inside
            </span>
          )}
          {weather && (
            <span className={`${styles.weatherChip} ${styles[`weather_${weather.condition}`]}`}>
              <WeatherIcon condition={weather.condition} />
              {weather.temp} · {weather.label}
            </span>
          )}
        </div>
        {node.notes && (
          <div className={styles.userNote}>
            <NoteIcon />
            <span>{node.notes}</span>
          </div>
        )}
        {node.brief?.essentials?.length ? (
          <div className={styles.essentials}>
            {node.brief.essentials.slice(0, 2).map((e, i) => (
              <span key={i} className={styles.essentialChip}>{e}</span>
            ))}
          </div>
        ) : null}
      </div>
      {purchasable && (
        <div className={styles.bookingCtas} onClick={(e) => e.stopPropagation()}>
          <button type="button" className={styles.ctaSecondary}>
            <TicketIcon /> Upload
          </button>
          <button type="button" className={styles.ctaPrimary}>
            <CartIcon /> Purchase
          </button>
        </div>
      )}
    </div>
  );
}

function iconFor(type: TripNode['type']): string {
  if (type === 'travel') return '✈';
  if (type === 'prep') return '✎';
  return '◆';
}

type WeatherCondition = 'hot' | 'rainy' | 'cloudy' | 'mild';
interface DummyWeather {
  condition: WeatherCondition;
  label: string;
  temp: string;
}

// TODO: replace with real forecast keyed on node location + date.
// Dummy for now — derived from the node id so it stays stable across re-renders.
const WEATHER_OPTIONS: DummyWeather[] = [
  { condition: 'hot', label: 'Hot', temp: '34°' },
  { condition: 'rainy', label: 'Rain', temp: '24°' },
  { condition: 'cloudy', label: 'Cloudy', temp: '27°' },
  { condition: 'mild', label: 'Mild', temp: '22°' },
];

function dummyWeather(node: TripNode): DummyWeather {
  let hash = 0;
  for (let i = 0; i < node.id.length; i++) {
    hash = (hash * 31 + node.id.charCodeAt(i)) >>> 0;
  }
  return WEATHER_OPTIONS[hash % WEATHER_OPTIONS.length];
}

const WeatherIcon = ({ condition }: { condition: WeatherCondition }) => {
  const common = {
    width: 11,
    height: 11,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: styles.metaChipIcon,
  };
  if (condition === 'hot') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4.5" />
        <line x1="12" y1="2" x2="12" y2="5" /><line x1="12" y1="19" x2="12" y2="22" />
        <line x1="2" y1="12" x2="5" y2="12" /><line x1="19" y1="12" x2="22" y2="12" />
        <line x1="5" y1="5" x2="7" y2="7" /><line x1="17" y1="17" x2="19" y2="19" />
        <line x1="19" y1="5" x2="17" y2="7" /><line x1="7" y1="17" x2="5" y2="19" />
      </svg>
    );
  }
  if (condition === 'rainy') {
    return (
      <svg {...common}>
        <path d="M16 13a4 4 0 0 0-1-7.87A5.5 5.5 0 0 0 5.5 8 4.5 4.5 0 0 0 6 13" />
        <line x1="8" y1="17" x2="8" y2="20" /><line x1="12" y1="17" x2="12" y2="21" /><line x1="16" y1="17" x2="16" y2="20" />
      </svg>
    );
  }
  // cloudy / mild
  return (
    <svg {...common}>
      <path d="M17.5 18a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6 18z" />
    </svg>
  );
};

const ClockIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={styles.metaChipIcon}>
    <circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" />
  </svg>
);
const PinIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={styles.metaChipIcon}>
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="2.6" />
  </svg>
);
const TicketIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 9a2 2 0 012-2h14a2 2 0 012 2v1a2 2 0 000 4v1a2 2 0 01-2 2H5a2 2 0 01-2-2v-1a2 2 0 000-4z" />
    <line x1="13" y1="7" x2="13" y2="17" strokeDasharray="2 2" />
  </svg>
);
const CartIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
    <path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" />
  </svg>
);
const NoteIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={styles.userNoteIcon}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="9" y1="13" x2="15" y2="13" />
    <line x1="9" y1="17" x2="13" y2="17" />
  </svg>
);
