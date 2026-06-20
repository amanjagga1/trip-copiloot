import type {
  Trip,
  TripNode,
  NodeType,
  PreferenceSet,
  UserReminder,
  Message,
  TripMemory,
} from '@trip-engine/shared';

// Storage abstraction. V1 default is InMemoryStore; FirestoreStore is opt-in
// via STORAGE=firestore. All persistence flows through this interface — no
// service should reach into Firebase directly.
export interface TripStore {
  // ─── Trips ─────────────────────────────────────────────────────────────────
  createTrip(trip: Trip): Promise<void>;
  getTrip(tripId: string): Promise<Trip | null>;
  updateTrip(tripId: string, patch: Partial<Trip>): Promise<Trip>;
  listTripsForUser(userId: string): Promise<Trip[]>;
  newTripId(): string;

  // ─── Nodes ─────────────────────────────────────────────────────────────────
  addNode(node: TripNode): Promise<void>;
  getNode(tripId: string, nodeId: string): Promise<TripNode | null>;
  updateNode(tripId: string, nodeId: string, patch: Partial<TripNode>): Promise<TripNode>;
  // Atomically clear specific fields (Firestore: FieldValue.delete; memory: delete keys).
  clearNodeFields(tripId: string, nodeId: string, fields: Array<keyof TripNode>): Promise<TripNode>;
  deleteNode(tripId: string, nodeId: string): Promise<void>;
  listNodes(
    tripId: string,
    opts?: { dayIndex?: number; type?: NodeType }
  ): Promise<TripNode[]>;
  setNodeOrders(
    tripId: string,
    updates: Array<{ nodeId: string; order: number }>
  ): Promise<void>;
  newNodeId(tripId: string): string;

  // ─── Preferences ───────────────────────────────────────────────────────────
  getUserPreferences(userId: string): Promise<PreferenceSet>;
  getTripPreferences(tripId: string): Promise<Partial<PreferenceSet>>;
  mergeUserPreferences(userId: string, patch: Partial<PreferenceSet>): Promise<void>;
  mergeTripPreferences(tripId: string, patch: Partial<PreferenceSet>): Promise<void>;

  // ─── Reminders ─────────────────────────────────────────────────────────────
  addReminder(reminder: UserReminder): Promise<void>;
  listReminders(tripId: string): Promise<UserReminder[]>;
  updateReminder(tripId: string, reminderId: string, patch: Partial<UserReminder>): Promise<void>;
  deleteReminder(tripId: string, reminderId: string): Promise<void>;
  newReminderId(tripId: string): string;

  // ─── Suggestions suppression ──────────────────────────────────────────────
  suppressSuggestion(tripId: string, suggestionId: string): Promise<void>;
  listSuppressedSuggestions(tripId: string): Promise<string[]>;

  // ─── Conversation ──────────────────────────────────────────────────────────
  appendMessage(tripId: string, message: Message): Promise<void>;
  // Returns messages oldest → newest. `limit` returns the most recent N.
  getConversation(tripId: string, limit?: number): Promise<Message[]>;
  countMessages(tripId: string): Promise<number>;
  newMessageId(): string;

  // ─── Memory ────────────────────────────────────────────────────────────────
  getMemory(tripId: string): Promise<TripMemory | null>;
  saveMemory(memory: TripMemory): Promise<void>;
}
