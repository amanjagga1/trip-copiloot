import axios from 'axios';
import type {
  Trip,
  TripNode,
  WhatNextOutput,
  Suggestion,
  PhaseOutput,
  CantDoResult,
  DelayPropagationResult,
  CreateTripRequest,
  AddNodeRequest,
  UpdateNodeRequest,
  NodeStatus,
  CantDoRequest,
  MergedPreferences,
  UserReminder,
  AddReminderRequest,
} from '@trip-engine/shared';

const http = axios.create({ baseURL: '/api' });

// ─── Trips ────────────────────────────────────────────────────────────────────

export const tripsApi = {
  create: (body: CreateTripRequest) =>
    http.post<Trip>('/trips', body).then(r => r.data),

  list: (userId: string) =>
    http.get<Trip[]>('/trips', { params: { userId } }).then(r => r.data),

  get: (tripId: string) =>
    http.get<Trip>(`/trips/${tripId}`).then(r => r.data),

  update: (tripId: string, body: Partial<Trip>) =>
    http.patch<Trip>(`/trips/${tripId}`, body).then(r => r.data),

  graph: (tripId: string) =>
    http
      .get<{ byDay: Record<number, TripNode[]>; conflicts: unknown[] }>(`/trips/${tripId}/graph`)
      .then(r => r.data),

  preferences: (tripId: string, userId: string) =>
    http
      .get<MergedPreferences>(`/trips/${tripId}/preferences`, { params: { userId } })
      .then(r => r.data),
};

// ─── Nodes ────────────────────────────────────────────────────────────────────

export const nodesApi = {
  add: (tripId: string, body: AddNodeRequest) =>
    http.post<TripNode>(`/trips/${tripId}/nodes`, body).then(r => r.data),

  get: (tripId: string, nodeId: string) =>
    http.get<TripNode>(`/trips/${tripId}/nodes/${nodeId}`).then(r => r.data),

  update: (tripId: string, nodeId: string, body: UpdateNodeRequest) =>
    http.patch<TripNode>(`/trips/${tripId}/nodes/${nodeId}`, body).then(r => r.data),

  setStatus: (tripId: string, nodeId: string, status: NodeStatus) =>
    http
      .patch<TripNode>(`/trips/${tripId}/nodes/${nodeId}/status`, { status })
      .then(r => r.data),

  delete: (tripId: string, nodeId: string) =>
    http.delete(`/trips/${tripId}/nodes/${nodeId}`).then(r => r.data),

  forDay: (tripId: string, dayIndex: number) =>
    http
      .get<TripNode[]>(`/trips/${tripId}/nodes`, { params: { dayIndex } })
      .then(r => r.data),

  unplanned: (tripId: string) =>
    http
      .get<TripNode[]>(`/trips/${tripId}/nodes`, { params: { dayIndex: 'unplanned' } })
      .then(r => r.data),

  schedule: (tripId: string, nodeId: string, dayIndex: number) =>
    http
      .post<TripNode>(`/trips/${tripId}/nodes/${nodeId}/schedule`, { dayIndex })
      .then(r => r.data),

  unschedule: (tripId: string, nodeId: string) =>
    http
      .post<TripNode>(`/trips/${tripId}/nodes/${nodeId}/unschedule`)
      .then(r => r.data),
};

// ─── Engines (read endpoints; mutations now flow through chat) ───────────────

export const engineApi = {
  whatNext: (tripId: string, opts?: { time?: string; lat?: number; lng?: number }) =>
    http
      .get<WhatNextOutput>(`/trips/${tripId}/whats-next`, { params: opts })
      .then(r => r.data),

  phase: (tripId: string) =>
    http.get<PhaseOutput>(`/trips/${tripId}/phase`).then(r => r.data),

  suggestions: (
    tripId: string,
    dayIndex: number,
    triggerType: 'gap' | 'manual' = 'manual',
    userId?: string
  ) =>
    http
      .get<Suggestion[]>(`/trips/${tripId}/suggestions`, {
        params: { dayIndex, triggerType, userId },
      })
      .then(r => r.data),

  suppressSuggestion: (tripId: string, suggestionId: string) =>
    http.post(`/trips/${tripId}/suggestions/${suggestionId}/suppress`).then(r => r.data),

  cantDo: (tripId: string, nodeId: string, body: CantDoRequest) =>
    http
      .post<CantDoResult>(`/trips/${tripId}/nodes/${nodeId}/cant-do`, body)
      .then(r => r.data),

  propagateDelay: (tripId: string, nodeId: string, delayMinutes: number) =>
    http
      .post<DelayPropagationResult>(`/trips/${tripId}/timing/propagate-delay`, {
        nodeId,
        delayMinutes,
      })
      .then(r => r.data),
};

export const remindersApi = {
  list: (tripId: string) =>
    http.get<UserReminder[]>(`/trips/${tripId}/reminders`).then(r => r.data),

  add: (tripId: string, body: AddReminderRequest) =>
    http.post<UserReminder>(`/trips/${tripId}/reminders`, body).then(r => r.data),

  delete: (tripId: string, reminderId: string) =>
    http.delete(`/trips/${tripId}/reminders/${reminderId}`).then(r => r.data),
};
