import { randomUUID } from 'node:crypto';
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

// Process-local in-memory store. Default for v1 — zero setup, resets on
// restart. Single-process; not safe across multiple node workers.
export class InMemoryStore implements TripStore {
  private trips = new Map<string, Trip>();
  private nodes = new Map<string, Map<string, TripNode>>(); // tripId → (nodeId → node)
  private userPrefs = new Map<string, PreferenceSet>();
  private tripPrefs = new Map<string, Partial<PreferenceSet>>();
  private reminders = new Map<string, Map<string, UserReminder>>();
  private suppressed = new Map<string, Set<string>>();
  private messages = new Map<string, Message[]>();
  private memory = new Map<string, TripMemory>();

  // ─── Trips ───────────────────────────────────────────────────────────────
  async createTrip(trip: Trip): Promise<void> {
    this.trips.set(trip.id, trip);
  }

  async getTrip(tripId: string): Promise<Trip | null> {
    return this.trips.get(tripId) ?? null;
  }

  async updateTrip(tripId: string, patch: Partial<Trip>): Promise<Trip> {
    const current = this.trips.get(tripId);
    if (!current) throw new Error(`Trip not found: ${tripId}`);
    const merged: Trip = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.trips.set(tripId, merged);
    return merged;
  }

  async listTripsForUser(userId: string): Promise<Trip[]> {
    return [...this.trips.values()]
      .filter(t => t.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  newTripId(): string {
    return randomUUID();
  }

  // ─── Nodes ───────────────────────────────────────────────────────────────
  async addNode(node: TripNode): Promise<void> {
    const map = this.nodes.get(node.tripId) ?? new Map<string, TripNode>();
    map.set(node.id, node);
    this.nodes.set(node.tripId, map);
  }

  async getNode(tripId: string, nodeId: string): Promise<TripNode | null> {
    return this.nodes.get(tripId)?.get(nodeId) ?? null;
  }

  async updateNode(tripId: string, nodeId: string, patch: Partial<TripNode>): Promise<TripNode> {
    const map = this.nodes.get(tripId);
    const current = map?.get(nodeId);
    if (!map || !current) throw new Error(`Node not found: ${tripId}/${nodeId}`);
    const merged: TripNode = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    map.set(nodeId, merged);
    return merged;
  }

  async clearNodeFields(
    tripId: string,
    nodeId: string,
    fields: Array<keyof TripNode>
  ): Promise<TripNode> {
    const map = this.nodes.get(tripId);
    const current = map?.get(nodeId);
    if (!map || !current) throw new Error(`Node not found: ${tripId}/${nodeId}`);
    const clone: TripNode = { ...current, updatedAt: new Date().toISOString() };
    for (const f of fields) delete (clone as unknown as Record<string, unknown>)[f as string];
    map.set(nodeId, clone);
    return clone;
  }

  async deleteNode(tripId: string, nodeId: string): Promise<void> {
    this.nodes.get(tripId)?.delete(nodeId);
  }

  async listNodes(
    tripId: string,
    opts: { dayIndex?: number; type?: NodeType } = {}
  ): Promise<TripNode[]> {
    const map = this.nodes.get(tripId);
    if (!map) return [];
    return [...map.values()]
      .filter(n => {
        if (opts.dayIndex !== undefined && n.dayIndex !== opts.dayIndex) return false;
        if (opts.type !== undefined && n.type !== opts.type) return false;
        return true;
      })
      .sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order);
  }

  async setNodeOrders(
    tripId: string,
    updates: Array<{ nodeId: string; order: number }>
  ): Promise<void> {
    const map = this.nodes.get(tripId);
    if (!map) return;
    const now = new Date().toISOString();
    for (const u of updates) {
      const node = map.get(u.nodeId);
      if (node) map.set(u.nodeId, { ...node, order: u.order, updatedAt: now });
    }
  }

  newNodeId(_tripId: string): string {
    return randomUUID();
  }

  // ─── Preferences ─────────────────────────────────────────────────────────
  async getUserPreferences(userId: string): Promise<PreferenceSet> {
    return this.userPrefs.get(userId) ?? {};
  }

  async getTripPreferences(tripId: string): Promise<Partial<PreferenceSet>> {
    return this.tripPrefs.get(tripId) ?? {};
  }

  async mergeUserPreferences(userId: string, patch: Partial<PreferenceSet>): Promise<void> {
    this.userPrefs.set(userId, { ...this.userPrefs.get(userId), ...patch } as PreferenceSet);
  }

  async mergeTripPreferences(tripId: string, patch: Partial<PreferenceSet>): Promise<void> {
    this.tripPrefs.set(tripId, { ...this.tripPrefs.get(tripId), ...patch });
  }

  // ─── Reminders ───────────────────────────────────────────────────────────
  async addReminder(reminder: UserReminder): Promise<void> {
    const map = this.reminders.get(reminder.tripId) ?? new Map<string, UserReminder>();
    map.set(reminder.id, reminder);
    this.reminders.set(reminder.tripId, map);
  }

  async listReminders(tripId: string): Promise<UserReminder[]> {
    return [...(this.reminders.get(tripId)?.values() ?? [])];
  }

  async updateReminder(
    tripId: string,
    reminderId: string,
    patch: Partial<UserReminder>
  ): Promise<void> {
    const map = this.reminders.get(tripId);
    const current = map?.get(reminderId);
    if (!map || !current) return;
    map.set(reminderId, { ...current, ...patch });
  }

  async deleteReminder(tripId: string, reminderId: string): Promise<void> {
    this.reminders.get(tripId)?.delete(reminderId);
  }

  newReminderId(_tripId: string): string {
    return randomUUID();
  }

  // ─── Suggestions suppression ────────────────────────────────────────────
  async suppressSuggestion(tripId: string, suggestionId: string): Promise<void> {
    const set = this.suppressed.get(tripId) ?? new Set<string>();
    set.add(suggestionId);
    this.suppressed.set(tripId, set);
  }

  async listSuppressedSuggestions(tripId: string): Promise<string[]> {
    return [...(this.suppressed.get(tripId) ?? [])];
  }

  // ─── Conversation ────────────────────────────────────────────────────────
  async appendMessage(tripId: string, message: Message): Promise<void> {
    const arr = this.messages.get(tripId) ?? [];
    arr.push(message);
    this.messages.set(tripId, arr);
  }

  async getConversation(tripId: string, limit?: number): Promise<Message[]> {
    const arr = this.messages.get(tripId) ?? [];
    if (limit === undefined || limit >= arr.length) return [...arr];
    return arr.slice(arr.length - limit);
  }

  async countMessages(tripId: string): Promise<number> {
    return this.messages.get(tripId)?.length ?? 0;
  }

  newMessageId(): string {
    return randomUUID();
  }

  // ─── Memory ──────────────────────────────────────────────────────────────
  async getMemory(tripId: string): Promise<TripMemory | null> {
    return this.memory.get(tripId) ?? null;
  }

  async saveMemory(memory: TripMemory): Promise<void> {
    this.memory.set(memory.tripId, memory);
  }
}
