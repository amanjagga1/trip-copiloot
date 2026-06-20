import { useEffect, useState } from 'react';
import { useVoice } from '../hooks/useVoice';
import { useTripStore } from '../store/tripStore';
import styles from './VoiceModal.module.css';

// V2 §6.2 — voice flow is: capture → editable transcript → user sends to chat.
// We never run intent parsing on the raw transcript; the LLM in the chat
// orchestrator does that work.
export function VoiceModal() {
  const { closeVoice, setChatDraft, openChatSheet } = useTripStore();
  const [draft, setDraft] = useState('');

  const { state, transcript, start, stop, reset } = useVoice({
    onResult: (text) => setDraft(prev => (prev ? `${prev} ${text}` : text)),
    onError: (err) => console.error('Voice error:', err),
  });

  useEffect(() => {
    start();
    return () => reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state === 'listening' && transcript) {
      setDraft(transcript);
    }
  }, [transcript, state]);

  const handleCancel = () => {
    reset();
    closeVoice();
  };

  // Voice doesn't send on its own — it drops the draft into the chat input
  // (V2 §6.2) so the user can edit before pressing Send.
  const handleSend = () => {
    const text = draft.trim();
    if (!text) return;
    reset();
    setChatDraft(text);
    closeVoice();
    openChatSheet();
  };

  return (
    <div className={styles.overlay}>
      <button className={styles.closeBtn} onClick={handleCancel}>×</button>

      <div className={styles.body}>
        <div className={styles.label}>
          {state === 'listening' && 'Listening…'}
          {state === 'processing' && 'Got it'}
          {state === 'idle' && 'Tap to speak'}
          {state === 'error' && 'Mic error — type instead'}
        </div>

        <button
          className={`${styles.micBtn} ${state === 'listening' ? styles.micActive : ''}`}
          onClick={state === 'listening' ? stop : start}
          aria-label="Microphone"
        >
          <MicIcon />
          {state === 'listening' && (
            <>
              <span className={styles.pulseRing} />
              <span className={styles.pulseRing2} />
            </>
          )}
        </button>

        <textarea
          className={styles.transcriptInput}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder="Edit before sending, or type if mic isn't working"
          rows={3}
        />

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={handleCancel}>
            Cancel
          </button>
          <button
            className={styles.sendBtn}
            onClick={handleSend}
            disabled={!draft.trim()}
          >
            Send to chat
          </button>
        </div>

        <div className={styles.examples}>
          <div className={styles.examplesLabel}>Try saying</div>
          <div className={styles.example}>"Plan a 4-day trip to Jaipur in May for two adults and a toddler"</div>
          <div className={styles.example}>"I changed the hotel to Hotel Ramada"</div>
          <div className={styles.example}>"Remind me to carry passport at the airport"</div>
        </div>
      </div>
    </div>
  );
}

const MicIcon = () => (
  <svg width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <rect x="9" y="2" width="6" height="11" rx="3" />
    <path d="M19 10a7 7 0 01-14 0" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </svg>
);
