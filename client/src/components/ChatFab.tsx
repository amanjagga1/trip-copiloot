import { useLocation } from 'react-router-dom';
import { useTripStore } from '../store/tripStore';
import styles from './ChatFab.module.css';

export function ChatFab() {
  const location = useLocation();
  const openChatSheet = useTripStore(s => s.openChatSheet);
  const chatSheetOpen = useTripStore(s => s.chatSheetOpen);

  // Hide on the full-screen chat route and while the sheet is already up.
  if (location.pathname.startsWith('/chat') || chatSheetOpen) return null;

  return (
    <button
      type="button"
      className={styles.fab}
      aria-label="Open chat"
      onClick={openChatSheet}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 11.5a8.4 8.4 0 0 1-9.6 8.4l-3.4 1 1-3.4A8.4 8.4 0 1 1 21 11.5z" />
      </svg>
    </button>
  );
}
