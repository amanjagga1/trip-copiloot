import admin from 'firebase-admin';
import { getFirestore, FieldValue, type Firestore } from 'firebase-admin/firestore';
import type {
  Trip,
  TripNode,
  NodeType,
  PreferenceSet,
  UserReminder,
  Message,
  TripMemory,
} from '@trip-engine/shared';
import type { TripStore } from './TripStore.js';

// Firestore-backed implementation. Activated via STORAGE=firestore + a
// FIREBASE_SERVICE_ACCOUNT_JSON env var. All collection paths live here so
// other modules don't reach into Firebase directly.
export class FirestoreStore implements TripStore {
  private db: Firestore;

  constructor() {
    if (admin.apps.length === 0) {
      const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (!serviceAccount) {
        throw new Error(
          'FIREBASE_SERVICE_ACCOUNT_JSON env var is required when STORAGE=firestore'
        );
      }
      admin.initializeApp({
        credential: admin.credential.cert(JSON.parse(serviceAccount)),
      });
    }
    this.db = getFirestore();
    this.db.settings({ ignoreUndefinedProperties: true });
  }

  // ─── Collection helpers ──────────────────────────────────────────────────
  private trip(tripId: string) { return this.db.collection('trips').doc(tripId); }
  private nodes(tripId: string) { return this.trip(tripId).collection('nodes'); }
  private node(tripId: string, nodeId: string) { return this.nodes(tripId).doc(nodeId); }
  private userPrefDoc(userId: string) {
    return this.db.collection('users').doc(userId).collection('preferences').doc('global');
  }
  private tripPrefDoc(tripId: string) {
    return this.trip(tripId).collection('preferences').doc('trip');
  }
  private reminders(tripId: string) { return this.trip(tripId).collection('reminders'); }
  private reminder(tripId: string, id: string) { return this.reminders(tripId).doc(id); }
  private suppressed(tripId: string) { return this.trip(tripId).collection('suppressedSuggestions'); }
  private messages(tripId: string) { return this.trip(tripId).collection('messages'); }
  private memoryDoc(tripId: string) {
    return this.trip(tripId).collection('memory').doc('current');
  }

  // ─── Trips ───────────────────────────────────────────────────────────────
  async createTrip(trip: Trip): Promise<void> {
    await this.trip(trip.id).set(trip);
  }

  async getTrip(tripId: string): Promise<Trip | null> {
    const snap = await this.trip(tripId).get();
    return snap.exists ? (snap.data() as Trip) : null;
  }

  async updateTrip(tripId: string, patch: Partial<Trip>): Promise<Trip> {
    await this.trip(tripId).update({ ...patch, updatedAt: new Date().toISOString() });
    const snap = await this.trip(tripId).get();
    return snap.data() as Trip;
  }

  async listTripsForUser(userId: string): Promise<Trip[]> {
    const snap = await this.db
      .collection('trips')
      .where('userId', '==', userId)
      .orderBy('createdAt', 'desc')
      .get();
    return snap.docs.map(d => d.data() as Trip);
  }

  newTripId(): string {
    return this.db.collection('trips').doc().id;
  }

  // ─── Nodes ───────────────────────────────────────────────────────────────
  async addNode(node: TripNode): Promise<void> {
    await this.node(node.tripId, node.id).set(node);
  }

  async getNode(tripId: string, nodeId: string): Promise<TripNode | null> {
    const snap = await this.node(tripId, nodeId).get();
    return snap.exists ? (snap.data() as TripNode) : null;
  }

  async updateNode(tripId: string, nodeId: string, patch: Partial<TripNode>): Promise<TripNode> {
    await this.node(tripId, nodeId).update({ ...patch, updatedAt: new Date().toISOString() });
    const snap = await this.node(tripId, nodeId).get();
    return snap.data() as TripNode;
  }

  async clearNodeFields(
    tripId: string,
    nodeId: string,
    fields: Array<keyof TripNode>
  ): Promise<TripNode> {
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    for (const f of fields) patch[f as string] = FieldValue.delete();
    await this.node(tripId, nodeId).update(patch);
    const snap = await this.node(tripId, nodeId).get();
    return snap.data() as TripNode;
  }

  async deleteNode(tripId: string, nodeId: string): Promise<void> {
    await this.node(tripId, nodeId).delete();
  }

  async listNodes(
    tripId: string,
    opts: { dayIndex?: number; type?: NodeType } = {}
  ): Promise<TripNode[]> {
    let q: FirebaseFirestore.Query = this.nodes(tripId);
    if (opts.dayIndex !== undefined) q = q.where('dayIndex', '==', opts.dayIndex);
    if (opts.type !== undefined) q = q.where('type', '==', opts.type);
    // Don't add Firestore orderBy on dayIndex+order together — needs composite index.
    // Sort in-process instead.
    const snap = await q.get();
    return snap.docs
      .map(d => d.data() as TripNode)
      .sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order);
  }

  async setNodeOrders(
    tripId: string,
    updates: Array<{ nodeId: string; order: number }>
  ): Promise<void> {
    if (updates.length === 0) return;
    const batch = this.db.batch();
    const now = new Date().toISOString();
    for (const u of updates) {
      batch.update(this.node(tripId, u.nodeId), { order: u.order, updatedAt: now });
    }
    await batch.commit();
  }

  newNodeId(tripId: string): string {
    return this.nodes(tripId).doc().id;
  }

  // ─── Preferences ─────────────────────────────────────────────────────────
  async getUserPreferences(userId: string): Promise<PreferenceSet> {
    const snap = await this.userPrefDoc(userId).get();
    return (snap.exists ? snap.data() : {}) as PreferenceSet;
  }

  async getTripPreferences(tripId: string): Promise<Partial<PreferenceSet>> {
    const snap = await this.tripPrefDoc(tripId).get();
    return (snap.exists ? snap.data() : {}) as Partial<PreferenceSet>;
  }

  async mergeUserPreferences(userId: string, patch: Partial<PreferenceSet>): Promise<void> {
    await this.userPrefDoc(userId).set(patch, { merge: true });
  }

  async mergeTripPreferences(tripId: string, patch: Partial<PreferenceSet>): Promise<void> {
    await this.tripPrefDoc(tripId).set(patch, { merge: true });
  }

  // ─── Reminders ───────────────────────────────────────────────────────────
  async addReminder(reminder: UserReminder): Promise<void> {
    await this.reminder(reminder.tripId, reminder.id).set(reminder);
  }

  async listReminders(tripId: string): Promise<UserReminder[]> {
    const snap = await this.reminders(tripId).get();
    return snap.docs.map(d => d.data() as UserReminder);
  }

  async updateReminder(
    tripId: string,
    reminderId: string,
    patch: Partial<UserReminder>
  ): Promise<void> {
    await this.reminder(tripId, reminderId).update(patch);
  }

  async deleteReminder(tripId: string, reminderId: string): Promise<void> {
    await this.reminder(tripId, reminderId).delete();
  }

  newReminderId(tripId: string): string {
    return this.reminders(tripId).doc().id;
  }

  // ─── Suggestions suppression ────────────────────────────────────────────
  async suppressSuggestion(tripId: string, suggestionId: string): Promise<void> {
    await this.suppressed(tripId).doc(suggestionId).set({
      suppressedAt: new Date().toISOString(),
    });
  }

  async listSuppressedSuggestions(tripId: string): Promise<string[]> {
    const snap = await this.suppressed(tripId).get();
    return snap.docs.map(d => d.id);
  }

  // ─── Conversation ────────────────────────────────────────────────────────
  async appendMessage(tripId: string, message: Message): Promise<void> {
    await this.messages(tripId).doc(message.id).set(message);
  }

  async getConversation(tripId: string, limit?: number): Promise<Message[]> {
    if (limit !== undefined) {
      // Tail: query newest-first then reverse.
      const snap = await this.messages(tripId).orderBy('ts', 'desc').limit(limit).get();
      return snap.docs.map(d => d.data() as Message).reverse();
    }
    const snap = await this.messages(tripId).orderBy('ts', 'asc').get();
    return snap.docs.map(d => d.data() as Message);
  }

  async countMessages(tripId: string): Promise<number> {
    const snap = await this.messages(tripId).count().get();
    return snap.data().count;
  }

  newMessageId(): string {
    return this.db.collection('_').doc().id; // use a throwaway path for ID generation
  }

  // ─── Memory ──────────────────────────────────────────────────────────────
  async getMemory(tripId: string): Promise<TripMemory | null> {
    const snap = await this.memoryDoc(tripId).get();
    return snap.exists ? (snap.data() as TripMemory) : null;
  }

  async saveMemory(memory: TripMemory): Promise<void> {
    await this.memoryDoc(memory.tripId).set(memory);
  }
}
