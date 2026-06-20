import { useEffect, useRef, useState } from 'react';
import { useTripStore } from '../store/tripStore';
import { ChatScreen } from '../screens/Chat';
import styles from './ChatSheet.module.css';

// Bottom sheet that hosts the chat surface when chat is opened from buttons /
// links other than a top-level chat tab. Sits at ~70vh, dismissible via close
// button, backdrop click, Escape, or swipe-down on the drag handle.
export function ChatSheet() {
  const open = useTripStore(s => s.chatSheetOpen);
  const close = useTripStore(s => s.closeChatSheet);

  // Render after mount so the slide-in transition plays.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (open) {
      const id = requestAnimationFrame(() => setMounted(true));
      return () => cancelAnimationFrame(id);
    }
    setMounted(false);
  }, [open]);

  // Escape to dismiss.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  // Swipe-down dismiss on the drag handle.
  const dragStartY = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current == null) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (sheetRef.current && dy > 0) {
      sheetRef.current.style.transform = `translateY(${dy}px)`;
    }
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (dragStartY.current == null) return;
    const dy = e.changedTouches[0].clientY - dragStartY.current;
    dragStartY.current = null;
    if (sheetRef.current) sheetRef.current.style.transform = '';
    if (dy > 100) close();
  };

  if (!open) return null;

  return (
    <div
      className={`${styles.backdrop} ${mounted ? styles.backdropIn : ''}`}
      onClick={close}
      role="dialog"
      aria-modal="true"
      aria-label="Chat"
    >
      <div
        ref={sheetRef}
        className={`${styles.sheet} ${mounted ? styles.sheetIn : ''}`}
        onClick={e => e.stopPropagation()}
      >
        <div
          className={styles.handleArea}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <div className={styles.handle} aria-hidden />
        </div>

        <button
          className={styles.close}
          onClick={close}
          aria-label="Close chat"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="6" y1="6" x2="18" y2="18" />
            <line x1="18" y1="6" x2="6" y2="18" />
          </svg>
        </button>

        <div className={styles.body}>
          <ChatScreen />
        </div>
      </div>
    </div>
  );
}
