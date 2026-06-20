import { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from 'ai';
import type { LeaveTimeResult } from '@trip-engine/shared';
import { useTripStore } from '../../store/tripStore';
import { TimingCard } from '../../components/visuals/TimingCard';
import styles from './Chat.module.css';

// Attachments are sent to the LLM (gpt-4o is multimodal). We accept images and
// PDFs/plain text; anything else is rejected client-side before send.
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per file
const ACCEPT_ATTR = 'image/*,application/pdf,.txt';

function isSupportedAttachment(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    file.type === 'application/pdf' ||
    file.type === 'text/plain'
  );
}

// Read a File into a base64 data URL so it serializes into the chat request
// body as a `file` part (the AI SDK transport JSON-stringifies the body).
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function filesToParts(files: File[]) {
  return Promise.all(
    files.map(async f => ({
      type: 'file' as const,
      mediaType: f.type || 'application/octet-stream',
      filename: f.name,
      url: await fileToDataUrl(f),
    }))
  );
}

// V2 §6.1 + §11.1 — chat is the persistent conversational workspace and it
// streams via the AI SDK UI Message protocol.
export function ChatScreen() {
  const userId = useTripStore(s => s.userId);
  const activeTripId = useTripStore(s => s.activeTrip?.id);
  const activeTripName = useTripStore(s => s.activeTrip?.destination);
  const pendingDraft = useTripStore(s => s.pendingChatDraft);
  const consumeChatDraft = useTripStore(s => s.consumeChatDraft);
  const refreshActive = useTripStore(s => s.refreshActive);
  const loadTrips = useTripStore(s => s.loadTrips);
  const setActiveTrip = useTripStore(s => s.setActiveTrip);
  const resetChatThread = useTripStore(s => s.resetChatThread);
  const openVoice = useTripStore(s => s.openVoice);

  // The chat session id only flips when the user explicitly switches trips
  // (sidebar / new-trip). A chat-driven createTrip mid-conversation must
  // NOT regenerate this — otherwise useChat is rekeyed and the in-progress
  // thread vanishes the moment the assistant finishes its first reply.
  const chatId = useTripStore(s => s.chatKey);

  const { messages, sendMessage, status, error, setMessages } = useChat({
    id: chatId,
    transport: new DefaultChatTransport({
      api: '/api/chat',
      // Resolved per-request so changes to active trip are picked up.
      body: () => ({ userId, tripId: activeTripId }),
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onFinish: async ({ message }) => {
      // After the turn settles, refresh trip state. If this turn started
      // without a tripId (updateTrip auto-created), find the new trip and
      // activate it.
      if (!activeTripId) {
        const newTripId = extractCreatedTripId(message);
        if (newTripId) {
          await loadTrips();
          const trip = useTripStore.getState().trips.find(t => t.id === newTripId);
          if (trip) await setActiveTrip(trip);
          return;
        }
      }
      await refreshActive();
    },
  });

  // User confirmed they want to switch to a new destination. Open a new
  // chat (no tripId) and auto-send the new destination so updateTrip
  // auto-creates a fresh trip in the new thread.
  const handleConfirmDestinationChange = async (proposed: string) => {
    await setActiveTrip(null);
    resetChatThread();
    setMessages([]);
    // Defer to the next tick so useChat picks up the reset id before send.
    setTimeout(() => {
      sendMessage({ text: `Plan a trip to ${proposed}.` });
    }, 0);
  };

  // User declined — tell the LLM to keep the current destination so it
  // stops asking and continues with the existing trip.
  const handleDeclineDestinationChange = () => {
    sendMessage({ text: 'Keep the current destination.' });
  };

  const [input, setInput] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // dragenter/dragleave fire for every child element; count depth so the
  // overlay only clears when the cursor truly leaves the drop region.
  const dragDepth = useRef(0);

  // Object URLs for image previews in the composer tray; revoked on change.
  const previews = useMemo(
    () => files.map(f => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')),
    [files]
  );
  useEffect(() => {
    return () => previews.forEach(u => u && URL.revokeObjectURL(u));
  }, [previews]);

  const addFiles = (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    const accepted: File[] = [];
    for (const f of Array.from(incoming)) {
      if (!isSupportedAttachment(f)) {
        setAttachError(`Unsupported file: ${f.name}`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        setAttachError(`${f.name} is larger than 20 MB`);
        continue;
      }
      accepted.push(f);
    }
    if (accepted.length) {
      setAttachError(null);
      setFiles(prev => [...prev, ...accepted]);
    }
  };

  const removeFile = (idx: number) => setFiles(prev => prev.filter((_, i) => i !== idx));

  // Replay persisted conversation when the thread is (re)keyed onto an
  // existing trip — sidebar switch or initial mount with an active trip.
  // Keyed on chatId (not activeTripId) so a mid-conversation auto-create
  // doesn't wipe the in-flight thread; chatId only flips on explicit
  // sidebar / new-trip switches (see comment above).
  useEffect(() => {
    if (!activeTripId) return;
    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(`/api/chat/${activeTripId}/conversation`, {
          signal: ac.signal,
        });
        if (!res.ok) return;
        const stored = (await res.json()) as Array<{
          id: string;
          role: 'user' | 'assistant' | 'tool';
          content: string;
        }>;
        const ui = stored
          .filter(m => (m.role === 'user' || m.role === 'assistant') && m.content)
          .map(m => ({
            id: m.id,
            role: m.role,
            parts: [{ type: 'text', text: m.content }],
          })) as UIMessage[];
        setMessages(ui);
      } catch {
        // best-effort; leave the thread empty on failure
      }
    })();
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  // Voice modal drops drafts here. Consume into the input so the user can
  // edit before sending — V2 §6.2 specifies the editable transcript step.
  useEffect(() => {
    if (pendingDraft) {
      setInput(pendingDraft);
      consumeChatDraft();
      inputRef.current?.focus();
    }
  }, [pendingDraft, consumeChatDraft]);

  // "User left the chat" — aggressively regenerate trip/conversation
  // summaries instead of waiting on the 30-min staleness rule. We fire on
  // both unmount (in-app navigation) and pagehide (tab close / refresh).
  // sendBeacon survives unloading; fetch wouldn't.
  useEffect(() => {
    if (!activeTripId) return;

    const settle = () => {
      const url = `/api/chat/${activeTripId}/settle`;
      try {
        if ('sendBeacon' in navigator) {
          navigator.sendBeacon(url, new Blob([], { type: 'application/json' }));
        } else {
          fetch(url, { method: 'POST', keepalive: true }).catch(() => {});
        }
      } catch {
        // best-effort
      }
    };

    window.addEventListener('pagehide', settle);
    return () => {
      window.removeEventListener('pagehide', settle);
      settle();
    };
  }, [activeTripId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, status]);

  const submit = async (text: string) => {
    const trimmed = text.trim();
    if (status === 'submitted' || status === 'streaming') return;
    if (!trimmed && files.length === 0) return;
    if (files.length) {
      const parts = await filesToParts(files);
      sendMessage({ text: trimmed, files: parts });
    } else {
      sendMessage({ text: trimmed });
    }
    setInput('');
    setFiles([]);
    setAttachError(null);
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit(input);
    }
  };

  // Paste an image straight into the composer (e.g. a screenshot).
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files);
  };

  const isBusy = status === 'submitted' || status === 'streaming';

  // We must preventDefault on BOTH dragenter and dragover for the browser to
  // fire a drop event — and unconditionally, because Safari doesn't expose
  // 'Files' in dataTransfer.types during dragover. We inspect the actual files
  // only in the drop handler, where they're always available.
  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) {
      dragDepth.current = 0;
      setDragging(false);
    }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (isBusy) return;
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  return (
    <div
      className={styles.screen}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dragging && (
        <div className={styles.dropOverlay}>
          <div className={styles.dropCard}>Drop files to attach</div>
        </div>
      )}
      <header className={styles.header}>
        <div className={styles.title}>{activeTripName ?? 'New trip'}</div>
        <div className={styles.subtitle}>
          {activeTripId
            ? 'Tell me what changed, what to add, or what you need.'
            : 'Where are you going, and when?'}
        </div>
      </header>

      <div className={styles.thread} ref={scrollRef}>
        {messages.length === 0 && status === 'ready' && (
          <div className={styles.empty}>
            <p>Start typing to plan your trip.</p>
            <ul>
              <li>"Plan a 4-day trip to Jaipur in May for two adults and a toddler."</li>
              <li>"Add dinner at Niros tomorrow at 8 PM."</li>
              <li>"I changed the hotel to Hotel Ramada Jaipur."</li>
              <li>"What should I do next?"</li>
            </ul>
          </div>
        )}

        {messages.map(msg => (
          <MessageView
            key={msg.id}
            message={msg}
            streaming={status === 'streaming'}
            busy={isBusy}
            onConfirmDestinationChange={handleConfirmDestinationChange}
            onDeclineDestinationChange={handleDeclineDestinationChange}
          />
        ))}

        {status === 'submitted' && (
          <div className={`${styles.bubbleRow} ${styles.assistant}`}>
            <div className={styles.typingRow} aria-label="Assistant is replying">
              <span className={styles.typingDot} />
              <span className={styles.typingDot} />
              <span className={styles.typingDot} />
            </div>
          </div>
        )}

        {error && (
          <div className={styles.errorLine}>
            <span>⚠ {error.message}</span>
          </div>
        )}
      </div>

      {(files.length > 0 || attachError) && (
        <div className={styles.attachTray}>
          {files.map((f, i) => (
            <div key={i} className={styles.attachChip}>
              {previews[i] ? (
                <img src={previews[i]} className={styles.attachThumb} alt="" />
              ) : (
                <span className={styles.attachIcon}>
                  <FileIcon />
                </span>
              )}
              <span className={styles.attachName}>{f.name}</span>
              <button
                type="button"
                className={styles.attachRemove}
                onClick={() => removeFile(i)}
                aria-label={`Remove ${f.name}`}
              >
                ×
              </button>
            </div>
          ))}
          {attachError && <div className={styles.attachError}>{attachError}</div>}
        </div>
      )}

      <div className={styles.composer}>
        <button
          type="button"
          className={styles.voiceBtn}
          onClick={openVoice}
          aria-label="Voice input"
          disabled={isBusy}
        >
          <MicIcon />
        </button>
        <button
          type="button"
          className={styles.voiceBtn}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach file"
          disabled={isBusy}
        >
          <PaperclipIcon />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          hidden
          onChange={e => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <textarea
          ref={inputRef}
          className={styles.input}
          placeholder="Message Trip Engine…"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          rows={1}
          disabled={isBusy}
        />
        <button
          type="button"
          className={styles.sendBtn}
          onClick={() => void submit(input)}
          disabled={(!input.trim() && files.length === 0) || isBusy}
          aria-label="Send"
        >
          <SendIcon />
        </button>
      </div>
    </div>
  );
}

const MicIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0" />
    <line x1="12" y1="19" x2="12" y2="22" />
  </svg>
);
const SendIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
const PaperclipIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
  </svg>
);
const FileIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);

// Render a single UIMessage as a stack of bubbles (text) and tool lines.
// `streaming` indicates the very last part of the very last assistant
// message is still receiving tokens — only that one renders the caret.
interface MessageViewProps {
  message: UIMessage;
  streaming: boolean;
  busy: boolean;
  onConfirmDestinationChange: (proposed: string) => void;
  onDeclineDestinationChange: () => void;
}

function MessageView({
  message,
  streaming,
  busy,
  onConfirmDestinationChange,
  onDeclineDestinationChange,
}: MessageViewProps) {
  const isUser = message.role === 'user';
  const lastPartIdx = message.parts.length - 1;

  return (
    <div className={styles.messageBlock}>
      {message.parts.map((part, i) => {
        if (part.type === 'file') {
          const fp = part as {
            type: 'file';
            mediaType: string;
            url: string;
            filename?: string;
          };
          const isImage = fp.mediaType.startsWith('image/');
          return (
            <div
              key={i}
              className={`${styles.bubbleRow} ${isUser ? styles.user : styles.assistant}`}
            >
              {isImage ? (
                <img
                  src={fp.url}
                  className={styles.attachImage}
                  alt={fp.filename ?? 'attachment'}
                />
              ) : (
                <a
                  className={styles.fileCard}
                  href={fp.url}
                  download={fp.filename}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileIcon />
                  <span>{fp.filename ?? 'Attachment'}</span>
                </a>
              )}
            </div>
          );
        }

        if (part.type === 'text') {
          const text = (part as { type: 'text'; text: string }).text;
          if (!text) return null;
          const showCaret = !isUser && streaming && i === lastPartIdx;
          return (
            <div key={i} className={`${styles.bubbleRow} ${isUser ? styles.user : styles.assistant}`}>
              <div className={styles.bubble}>
                {text}
                {showCaret && <span className={styles.cursor} aria-hidden />}
              </div>
            </div>
          );
        }

        if (typeof part.type === 'string' && part.type.startsWith('tool-')) {
          const tp = part as {
            type: string;
            toolCallId: string;
            state: 'input-streaming' | 'input-available' | 'output-available' | 'output-error';
            input?: Record<string, unknown>;
            output?: unknown;
            errorText?: string;
          };
          const name = tp.type.slice('tool-'.length);
          const summary = renderToolSummary(name, tp.input);
          const state = tp.state;

          // Structured-UI tools render their result as a card in place of the
          // status line — the card IS the answer (the model is told not to
          // restate it in prose). See computeLeaveTime.
          if (state === 'output-available') {
            const card = renderToolCard(name, tp.output);
            if (card) return <div key={i}>{card}</div>;
          }

          const dotClass =
            state === 'output-available'
              ? styles.toolDotDone
              : state === 'output-error'
                ? styles.toolDotError
                : styles.toolDotPending;

          const confirm = extractDestinationChangeConfirm(name, tp.output);

          return (
            <div key={i}>
              <div
                className={`${styles.toolLine} ${state === 'output-error' ? styles.toolError : ''}`}
              >
                <span className={`${styles.toolDot} ${dotClass}`}>
                  {state === 'output-available' ? '✓' : state === 'output-error' ? '!' : ''}
                </span>
                <span>{summary}</span>
                {state === 'output-error' && tp.errorText && (
                  <span className={styles.toolErrorText}> — {tp.errorText}</span>
                )}
              </div>
              {confirm && (
                <div className={styles.confirmCard}>
                  <div className={styles.confirmTitle}>Switch destination?</div>
                  <div className={styles.confirmBody}>
                    Currently planning <strong>{confirm.current}</strong>. Switching to{' '}
                    <strong>{confirm.proposed}</strong> will start a new trip in a new chat.
                  </div>
                  <div className={styles.confirmButtons}>
                    <button
                      type="button"
                      className={styles.confirmBtnPrimary}
                      disabled={busy}
                      onClick={() => onConfirmDestinationChange(confirm.proposed)}
                    >
                      Start new trip
                    </button>
                    <button
                      type="button"
                      className={styles.confirmBtnSecondary}
                      disabled={busy}
                      onClick={onDeclineDestinationChange}
                    >
                      Keep current
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}

// Some tools answer with a structured card instead of a status line. Returns
// a card element when this tool's output is a known card payload, else null
// (the caller falls back to the one-line tool summary).
function renderToolCard(name: string, output: unknown): React.ReactNode {
  if (name === 'computeLeaveTime' && output && typeof output === 'object') {
    const out = output as Partial<LeaveTimeResult>;
    if (out.kind === 'leaveTime') {
      return <TimingCard data={out as LeaveTimeResult} />;
    }
  }
  return null;
}

// Friendly one-liner for each tool call. Falls back to the tool name + raw
// args, but for the common ones we print something users can read.
function renderToolSummary(name: string, args?: Record<string, unknown>): string {
  if (!args) return name;
  switch (name) {
    case 'createTrip':
      return `Creating trip: ${args.destination ?? '(destination)'}…`;
    case 'updateTrip':
      return `Updating trip details…`;
    case 'addNode':
      return `Adding ${args.title ?? 'activity'}${args.dayIndex !== undefined ? ` on day ${(args.dayIndex as number) + 1}` : ''}…`;
    case 'updateNode':
      return `Updating activity…`;
    case 'removeNode':
      return `Removing activity…`;
    case 'skipNode':
      return `Skipping activity…`;
    case 'cantDoNode':
      return `Adapting plan (${args.reason ?? 'reason'})…`;
    case 'changeAnchor':
      return `Changing ${args.anchorType ?? 'anchor'} → ${args.newValue ?? '?'}…`;
    case 'computeTiming':
      return `Refreshing travel times…`;
    case 'computeLeaveTime':
      return `Working out when to leave${args.destination ? ` for ${args.destination}` : ''}…`;
    case 'computePhase':
      return `Computing trip phase…`;
    case 'computeWhatNext':
      return `Looking up what's next…`;
    case 'listSuggestions':
      return `Pulling suggestions for day ${(args.dayIndex as number) + 1}…`;
    case 'addReminder':
      return `Saving reminder: ${args.text ?? ''}…`;
    case 'getPreferences':
      return `Reading preferences…`;
    case 'updatePreferences':
      return `Saving ${args.scope ?? 'trip'} preferences…`;
    case 'webLookup':
      return `Looking up: ${args.query ?? '…'}`;
    default:
      return name;
  }
}

// Pull a created tripId out of an updateTrip tool result that auto-created
// the trip, so the client can switch to the new trip after onFinish.
function extractCreatedTripId(message: UIMessage): string | undefined {
  for (const part of message.parts) {
    const tp = part as { type: string; output?: unknown };
    if (tp.type === 'tool-updateTrip' && tp.output && typeof tp.output === 'object') {
      const out = tp.output as { tripId?: string; created?: boolean };
      if (out.created && out.tripId) return out.tripId;
    }
    // Backward compatibility for any historic tool-createTrip results.
    if (tp.type === 'tool-createTrip' && tp.output && typeof tp.output === 'object') {
      const out = tp.output as { tripId?: string };
      if (out.tripId) return out.tripId;
    }
    // Creation tools (addNode, suggestNode, addReminder) auto-create a
    // placeholder trip via ensureTrip when none exists yet. They surface
    // the new id as `autoCreatedTripId` on their result envelope.
    if (
      (tp.type === 'tool-addNode' ||
        tp.type === 'tool-suggestNode' ||
        tp.type === 'tool-addReminder') &&
      tp.output &&
      typeof tp.output === 'object'
    ) {
      const out = tp.output as { autoCreatedTripId?: string };
      if (out.autoCreatedTripId) return out.autoCreatedTripId;
    }
  }
  return undefined;
}

// If an updateTrip tool result is asking for destination-change confirmation,
// return the current/proposed pair so the UI can surface a confirm card.
function extractDestinationChangeConfirm(
  toolName: string,
  output: unknown
): { current: string; proposed: string } | null {
  if (toolName !== 'updateTrip' || !output || typeof output !== 'object') return null;
  const out = output as {
    requiresConfirmation?: string;
    current?: string;
    proposed?: string;
  };
  if (out.requiresConfirmation !== 'destination_change') return null;
  if (!out.current || !out.proposed) return null;
  return { current: out.current, proposed: out.proposed };
}
