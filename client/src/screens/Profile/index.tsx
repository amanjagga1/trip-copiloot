import { useTripStore } from '../../store/tripStore';
import styles from './Profile.module.css';

export function ProfileScreen() {
  const { activeTrip, reminders, userId } = useTripStore();

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <h1 className={styles.title}>Profile</h1>
      </header>

      <div className={styles.section}>
        <div className={styles.sectionLabel}>YOU</div>
        <div className={styles.card}>
          <div className={styles.row}>
            <span className={styles.rowLabel}>User ID</span>
            <span className={styles.rowValue}>{userId}</span>
          </div>
          <div className={styles.row}>
            <span className={styles.rowLabel}>Storage</span>
            <span className={styles.rowValue}>Server-managed</span>
          </div>
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.sectionLabel}>GLOBAL PREFERENCES</div>
        <div className={styles.card}>
          <PrefRow label="Food" value="Vegetarian" emoji="🥗" />
          <PrefRow label="Pace" value="Moderate — 4–5 activities/day" emoji="🚶" />
          <PrefRow label="Interests" value="Historical · Food · Family" emoji="🏛" />
          <PrefRow label="Walking budget" value="Up to 1 km between stops" emoji="📏" />
          <div className={styles.helpText}>
            Update preferences by saying so in chat — the assistant will save them.
          </div>
        </div>
      </div>

      {activeTrip && reminders.length > 0 && (
        <div className={styles.section}>
          <div className={styles.sectionLabel}>YOUR REMINDERS</div>
          <div className={styles.card}>
            {reminders.map(r => (
              <div key={r.id} className={styles.reminderRow}>
                <span className={styles.bell}>🔔</span>
                <div className={styles.reminderBody}>
                  <div className={styles.reminderText}>{r.text}</div>
                  <div className={styles.reminderTrigger}>
                    {r.triggerType === 'anchor' && `When at ${r.triggerAnchor}`}
                    {r.triggerType === 'node' && `For specific activity`}
                    {r.triggerType === 'time' && `At ${formatTime(r.triggerTime)}`}
                    {r.triggerType === 'always' && `Anytime`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={styles.footer}>Trip Engine · v2</div>
    </div>
  );
}

function PrefRow({ label, value, emoji }: { label: string; value: string; emoji: string }) {
  return (
    <div className={styles.prefRow}>
      <span className={styles.prefEmoji}>{emoji}</span>
      <div className={styles.prefBody}>
        <div className={styles.prefLabel}>{label}</div>
        <div className={styles.prefValue}>{value}</div>
      </div>
    </div>
  );
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
