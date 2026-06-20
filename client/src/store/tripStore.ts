import { create } from 'zustand';
import type {
  Trip,
  TripNode,
  WhatNextOutput,
  Suggestion,
  PhaseOutput,
  UserReminder,
} from '@trip-engine/shared';
import { tripsApi, nodesApi, engineApi, remindersApi } from '../services/api';

const USER_ID_KEY = 'trip-engine.userId';
const ACTIVE_TRIP_KEY = 'trip-engine.activeTripId';

// Single anonymous user identity for v1 — no auth.
function loadOrCreateUserId(): string {
  let id = localStorage.getItem(USER_ID_KEY);
  if (!id) {
    id = `u_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(USER_ID_KEY, id);
  }
  return id;
}

interface TripStore {
  // ─── Identity ───────────────────────────────────────────────────────────
  userId: string;

  // ─── Trip state ────────────────────────────────────────────────────────
  trips: Trip[];
  activeTrip: Trip | null;
  nodes: TripNode[];
  whatNext: WhatNextOutput | null;
  suggestions: Suggestion[];
  phase: PhaseOutput | null;
  reminders: UserReminder[];
  loading: boolean;
  error: string | null;

  // ─── Modal / sheet state ───────────────────────────────────────────────
  voiceOpen: boolean;
  cantDoNodeId: string | null;
  activeNodeSheet: TripNode | null;
  sidebarOpen: boolean;
  chatSheetOpen: boolean;

  // Voice → chat handoff: VoiceModal sets this; ChatScreen consumes it via
  // useChat.sendMessage. Cleared by the Chat screen after consuming.
  pendingChatDraft: string | null;

  // Stable id passed to useChat. Only changes when the user explicitly
  // switches trips (sidebar / new-trip), so a chat-driven createTrip
  // doesn't blow away the in-progress thread.
  chatKey: string;

  // ─── Actions ───────────────────────────────────────────────────────────
  loadTrips: () => Promise<void>;
  setActiveTrip: (trip: Trip | null) => Promise<void>;
  refreshActive: () => Promise<void>;
  loadNodes: (tripId: string, dayIndex: number) => Promise<void>;
  loadSuggestions: (tripId: string, dayIndex: number) => Promise<void>;

  markNodeDone: (tripId: string, nodeId: string) => Promise<void>;
  markNodeSkipped: (tripId: string, nodeId: string) => Promise<void>;
  setNodeStatus: (tripId: string, nodeId: string, status: TripNode['status']) => Promise<void>;

  // Store an uploaded booking document on the trip and mark it shared, so the
  // prep screen stops asking for it and travel day can surface it.
  shareTicket: (
    tripId: string,
    kind: 'flight' | 'hotel',
    dataUrl: string
  ) => Promise<void>;

  openVoice: () => void;
  closeVoice: () => void;
  openCantDo: (nodeId: string) => void;
  closeCantDo: () => void;
  openActivitySheet: (node: TripNode) => void;
  closeActivitySheet: () => void;
  openSidebar: () => void;
  closeSidebar: () => void;
  openChatSheet: () => void;
  closeChatSheet: () => void;

  addSuggestionToGraph: (
    tripId: string,
    suggestion: Suggestion,
    dayIndex: number
  ) => Promise<void>;
  suppressSuggestion: (tripId: string, suggestionId: string) => void;

  setChatDraft: (text: string) => void;
  consumeChatDraft: () => void;

  // Regenerate the chat key. Called when the user explicitly switches to a
  // different trip (sidebar, new-trip button) so the thread starts fresh.
  resetChatThread: () => void;
}

function makeChatKey(): string {
  return `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const useTripStore = create<TripStore>((set, get) => ({
  userId: loadOrCreateUserId(),
  trips: [],
  activeTrip: null,
  nodes: [],
  whatNext: null,
  suggestions: [],
  phase: null,
  reminders: [],
  loading: false,
  error: null,
  voiceOpen: false,
  cantDoNodeId: null,
  activeNodeSheet: null,
  sidebarOpen: false,
  chatSheetOpen: false,
  pendingChatDraft: null,
  chatKey: makeChatKey(),

  // ─── Loading ──────────────────────────────────────────────────────────
  loadTrips: async () => {
    const userId = get().userId;
    set({ loading: true, error: null });
    try {
      const trips = await tripsApi.list(userId);
      set({ trips, loading: false });

      const lastId = localStorage.getItem(ACTIVE_TRIP_KEY);
      const restored = trips.find(t => t.id === lastId);
      if (restored && !get().activeTrip) {
        await get().setActiveTrip(restored);
      } else if (!get().activeTrip && trips.length > 0) {
        await get().setActiveTrip(trips[0]);
      }
    } catch (e) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  setActiveTrip: async (trip) => {
    if (!trip) {
      localStorage.removeItem(ACTIVE_TRIP_KEY);
      set({ activeTrip: null, nodes: [], whatNext: null, phase: null, suggestions: [], reminders: [] });
      return;
    }
    localStorage.setItem(ACTIVE_TRIP_KEY, trip.id);
    set({ activeTrip: trip });
    await get().refreshActive();
  },

  refreshActive: async () => {
    const current = get().activeTrip;
    if (!current) return;
    try {
      // Refetch the trip itself so trip-level fields (flight, hotel, dates,
      // phase) reflect any mutations the chat just made on the server.
      // Pull the full graph (every day's nodes) so /phase/day/N tabs and the
      // timeline can show activities on days other than today.
      const [trip, phase, whatNext, reminders, graph] = await Promise.all([
        tripsApi.get(current.id),
        engineApi.phase(current.id),
        engineApi.whatNext(current.id),
        remindersApi.list(current.id).catch(() => [] as UserReminder[]),
        tripsApi.graph(current.id).catch(() => ({ byDay: {} as Record<number, TripNode[]>, conflicts: [] })),
      ]);
      const allNodes = Object.values(graph.byDay).flat();
      const dayIndex = phase.activeDayIndex >= 0 ? phase.activeDayIndex : 0;
      const suggestions = await engineApi
        .suggestions(trip.id, dayIndex, 'manual', get().userId)
        .catch(() => [] as Suggestion[]);
      set(state => ({
        activeTrip: trip,
        trips: state.trips.map(t => (t.id === trip.id ? trip : t)),
        phase,
        whatNext,
        nodes: allNodes,
        suggestions,
        reminders,
      }));
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  loadNodes: async (tripId, dayIndex) => {
    try {
      const nodes = await nodesApi.forDay(tripId, dayIndex);
      set({ nodes });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  loadSuggestions: async (tripId, dayIndex) => {
    try {
      const suggestions = await engineApi.suggestions(tripId, dayIndex, 'manual', get().userId);
      set({ suggestions });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // ─── Mutations ────────────────────────────────────────────────────────
  markNodeDone: async (tripId, nodeId) => {
    await nodesApi.setStatus(tripId, nodeId, 'done');
    await get().refreshActive();
  },

  markNodeSkipped: async (tripId, nodeId) => {
    await nodesApi.setStatus(tripId, nodeId, 'skipped');
    await get().refreshActive();
  },

  setNodeStatus: async (tripId, nodeId, status) => {
    // Optimistic: flip the node locally so the checklist tick/cross responds
    // instantly, then sync.
    set(state => ({
      nodes: state.nodes.map(n => (n.id === nodeId ? { ...n, status } : n)),
    }));
    await nodesApi.setStatus(tripId, nodeId, status);
    await get().refreshActive();
  },

  shareTicket: async (tripId, kind, dataUrl) => {
    const patch =
      kind === 'flight'
        ? { flightTicketUrl: dataUrl, flightTicketShared: true }
        : { hotelBookingUrl: dataUrl, hotelBookingShared: true };
    await tripsApi.update(tripId, patch);
    await get().refreshActive();
  },

  openVoice: () => set({ voiceOpen: true }),
  closeVoice: () => set({ voiceOpen: false }),
  openCantDo: (nodeId) => set({ cantDoNodeId: nodeId }),
  closeCantDo: () => set({ cantDoNodeId: null }),
  openActivitySheet: (node) => set({ activeNodeSheet: node }),
  closeActivitySheet: () => set({ activeNodeSheet: null }),
  openSidebar: () => set({ sidebarOpen: true }),
  closeSidebar: () => set({ sidebarOpen: false }),
  openChatSheet: () => set({ chatSheetOpen: true }),
  closeChatSheet: () => set({ chatSheetOpen: false }),

  addSuggestionToGraph: async (tripId, suggestion, dayIndex) => {
    await nodesApi.add(tripId, {
      title: suggestion.title,
      type: 'activity',
      dayIndex,
      location: suggestion.location ? { name: suggestion.location } : undefined,
      tags: suggestion.tags,
    });
    await get().refreshActive();
  },

  suppressSuggestion: (tripId, suggestionId) => {
    engineApi.suppressSuggestion(tripId, suggestionId).catch(() => {});
    set(state => ({
      suggestions: state.suggestions.filter(s => s.id !== suggestionId),
    }));
  },

  setChatDraft: (text) => set({ pendingChatDraft: text }),
  consumeChatDraft: () => set({ pendingChatDraft: null }),
  resetChatThread: () => set({ chatKey: makeChatKey() }),
}));
