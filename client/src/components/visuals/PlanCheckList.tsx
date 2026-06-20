import type { PlanCheck, PlanCheckKind, PlanCheckStatus } from '@trip-engine/shared';
import styles from './PlanCheckList.module.css';

const KIND_LABEL: Record<PlanCheckKind, string> = {
  flights: 'Flights',
  hotels: 'Hotels',
  visa: 'Visa',
  weather: 'Weather',
  currency: 'Currency',
  food: 'Food',
  insurance: 'Insurance',
  immigration: 'Immigration',
  prep_checklist: 'Prep checklist',
};

const KIND_ICON: Record<PlanCheckKind, string> = {
  flights: '✈',
  hotels: '🏨',
  visa: '🛂',
  weather: '☀',
  currency: '💱',
  food: '🍽',
  insurance: '🛡',
  immigration: '🛂',
  prep_checklist: '🧳',
};

// Display order — flights/hotels first since they drive the rest, then the
// derived briefings, finally lower-priority info.
const KIND_ORDER: PlanCheckKind[] = [
  'flights',
  'hotels',
  'visa',
  'insurance',
  'currency',
  'weather',
  'food',
];

const STATUS_LABEL: Record<PlanCheckStatus, string> = {
  pending: 'Waiting',
  processing: 'Checking…',
  required: 'Action needed',
  'not-required': 'Not required',
  satisfied: 'Done',
  failed: 'Failed',
};

const STATUS_CLASS: Record<PlanCheckStatus, string> = {
  pending: styles.pillPending,
  processing: styles.pillProcessing,
  required: styles.pillRequired,
  'not-required': styles.pillNotRequired,
  satisfied: styles.pillSatisfied,
  failed: styles.pillFailed,
};

export function PlanCheckList({ checks }: { checks: PlanCheck[] | undefined }) {
  if (!checks || checks.length === 0) return null;

  const sorted = [...checks].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
  );

  return (
    <div className={styles.list}>
      {sorted.map(check => (
        <div key={check.id} className={styles.row}>
          <div className={styles.icon}>{KIND_ICON[check.kind]}</div>
          <div className={styles.body}>
            <div className={styles.head}>
              <span className={styles.kind}>{KIND_LABEL[check.kind]}</span>
              <span className={`${styles.pill} ${STATUS_CLASS[check.status]}`}>
                {STATUS_LABEL[check.status]}
              </span>
            </div>
            <div className={styles.summary}>
              {check.status === 'failed' && check.error
                ? check.error
                : check.summary ?? '—'}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
