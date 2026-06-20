import { useRef, useState } from 'react';
import { fileToDataUrl } from '../../services/fileUpload';
import styles from './TicketShare.module.css';

// Upload prompt shown below a flight/hotel card on the prep screen when the
// booking document hasn't been shared. Reads the picked file into a data URL
// and hands it back to the parent, which persists it on the trip.
export function ShareTicketPrompt({
  label,
  onShare,
}: {
  label: string; // e.g. "ticket", "booking"
  onShare: (dataUrl: string) => void | Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      await onShare(dataUrl);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.prompt}>
      <div className={styles.promptText}>
        <div className={styles.promptTitle}>Share your {label}</div>
        <div className={styles.promptHint}>
          Upload it now so it's ready to use on travel day.
        </div>
      </div>
      <button
        type="button"
        className={styles.button}
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? 'Uploading…' : '↑ Share'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        className={styles.hiddenInput}
        onChange={handlePick}
      />
    </div>
  );
}

// Collapsed confirmation shown in place of the full card once the booking
// document is shared (prep screen only).
export function SharedTicketRow({
  icon,
  label,
  fileUrl,
}: {
  icon: string;
  label: string; // e.g. "Flight ticket"
  fileUrl?: string;
}) {
  return (
    <div className={styles.sharedRow}>
      <div className={styles.sharedIcon}>{icon}</div>
      <div className={styles.sharedText}>
        <div className={styles.sharedLabel}>{label}</div>
        <div className={styles.sharedStatus}>Shared · ready for travel day</div>
      </div>
      {fileUrl ? (
        <a
          className={styles.viewLink}
          href={fileUrl}
          target="_blank"
          rel="noreferrer"
        >
          View
        </a>
      ) : (
        <span className={styles.check}>✓</span>
      )}
    </div>
  );
}
