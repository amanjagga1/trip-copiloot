import type { Trip } from '@trip-engine/shared';
import type { HotelDayStatus } from '../../services/dayOfStatus';
import { ShareTicketPrompt } from './TicketShare';
import styles from './HotelCard.module.css';

export function HotelCard({
  trip,
  dayStatus,
  onShareTicket,
}: {
  trip: Trip;
  dayStatus?: HotelDayStatus | null;
  // When provided (prep screen, booking not yet shared), renders a prompt
  // asking the user to upload their booking so it's ready on travel day.
  onShareTicket?: (dataUrl: string) => void | Promise<void>;
}) {
  if (!trip.hotel) {
    return (
      <div className={`${styles.card} ${styles.empty}`}>
        <div className={styles.emptyIcon}>🏨</div>
        <div>
          <div className={styles.emptyTitle}>No stay yet</div>
          <div className={styles.emptyHint}>
            Tell chat where you're staying — e.g. "we booked Taj Jaipur"
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.photoBox}>
        {trip.hotelPhotoUrl ? (
          <img src={trip.hotelPhotoUrl} alt={trip.hotel} className={styles.photo} />
        ) : (
          <div className={styles.photoFallback}>🏨</div>
        )}
        <div className={styles.eyebrowBadge}>STAY</div>
      </div>
      <div className={styles.body}>
        <div className={styles.name}>{trip.hotel}</div>
        <div className={styles.location}>{trip.destination}</div>
        {dayStatus && (
          <div className={styles.dayStatus}>
            <div className={styles.statusCell}>
              <div className={styles.statusLabel}>Check-in</div>
              <div className={styles.statusValue}>{dayStatus.checkIn}</div>
            </div>
            <div className={styles.statusDivider} />
            <div className={styles.statusCell}>
              <div className={styles.statusLabel}>Check-out</div>
              <div className={styles.statusValue}>{dayStatus.checkOut}</div>
            </div>
          </div>
        )}
      </div>
      {onShareTicket && (
        <ShareTicketPrompt label="booking" onShare={onShareTicket} />
      )}
    </div>
  );
}
