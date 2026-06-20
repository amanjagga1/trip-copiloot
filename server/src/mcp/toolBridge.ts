import { asSchema, tool, type ToolSet } from 'ai';
import type { JSONSchema7 } from 'json-schema';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import {
  buildTools,
  applyMajorMutationSideEffects,
  type ToolContext,
} from '../orchestrator/toolRegistry.js';
import { composeContext } from '../memory/memoryComposer.js';
import { scheduleRegeneration } from '../memory/memoryScheduler.js';
import { getStore } from '../storage/index.js';
import { resolveTargetTrip } from './tripResolver.js';

// Injected into every trip-scoped tool's schema so the model can carry the
// user's trip reference into the call. resolveTargetTrip turns it into a
// concrete tripId; see tripResolver.ts.
const TRIP_HINT_DESC =
  'Optional. If the user referred to a specific trip (e.g. "my Tokyo trip", "the beach one", or a destination name), pass that phrase here so the right trip is targeted. Omit it to use the current/most-recent trip.';

// One McpToolSession is created per MCP connection (keyed by the Streamable
// HTTP session id). It owns a single ToolContext for the whole connection —
// this is what lets `ctx.tripId`, set by createTrip/getTripContext, survive
// across independent tool calls the way the chat orchestrator's per-turn ctx
// does within one turn. See server.ts for the session lifecycle.
//
// The chat path (chatController) runs the OpenAI tool loop itself and applies
// mutation side-effects once at end of turn. ChatGPT owns that loop here, so
// we relocate the same side-effects (markDirty + memory regeneration) to fire
// per tool call whenever a call performs a "major" mutation.
export class McpToolSession {
  readonly ctx: ToolContext;
  private readonly tools: ToolSet;
  private listCache: McpToolDescriptor[] | null = null;

  constructor(userId: string, tripId?: string) {
    this.ctx = {
      userId,
      tripId,
      affectedNodeIds: new Set<string>(),
      tripUpdated: false,
      majorMutations: [],
    };
    // The engine's own mutation/compute tools, plus MCP-only read tools that
    // give ChatGPT a way to discover trips and pull grounding (the chat client
    // gets these injected automatically; ChatGPT must call for them).
    this.tools = { ...buildTools(this.ctx), ...this.buildReadTools() };
  }

  // MCP-only read tools. Defined with the same AI-SDK `tool()` helper so they
  // flow through the identical list/call bridge as the engine tools.
  private buildReadTools(): ToolSet {
    const ctx = this.ctx;
    return {
      listTrips: tool({
        description:
          "List the current user's trips (id, destination, dates, phase). Call this FIRST to find an existing trip's id before reading or mutating it — never invent a trip id.",
        inputSchema: z.object({}),
        execute: async () => {
          const trips = await getStore().listTripsForUser(ctx.userId);
          return trips.map(t => ({
            id: t.id,
            destination: t.destination ?? '(untitled trip)',
            dates: t.dates,
            phase: t.phase,
          }));
        },
      }),
      getTripContext: tool({
        description:
          'Load a trip\'s full structured snapshot + memory (itinerary, every node with its id, trip/conversation summaries) and set it as the ACTIVE trip for this session, so later tool calls operate on it without you re-passing the id. Call this before answering questions about an itinerary or mutating its nodes, so you work from real state and never invent ids.',
        inputSchema: z.object({
          tripId: z
            .string()
            .optional()
            .describe('Trip to load. Omit to use the session\'s active trip.'),
        }),
        execute: async (args: { tripId?: string }) => {
          const tripId = args.tripId ?? ctx.tripId;
          if (!tripId) {
            return {
              error:
                'No tripId given and no active trip in this session. Call listTrips first, then pass a tripId.',
            };
          }
          ctx.tripId = tripId; // make it the session-active trip
          const composed = await composeContext(tripId);
          return { tripId, context: composed.grounding.trim() };
        },
      }),
    };
  }

  // Tool metadata for MCP tools/list. JSON Schema is derived from the same Zod
  // input schemas the chat tools already use (asSchema handles Zod → JSON
  // Schema). Cached after first build — the set is fixed per session.
  async listTools(): Promise<McpToolDescriptor[]> {
    if (this.listCache) return this.listCache;
    const out: McpToolDescriptor[] = [];
    for (const [name, def] of Object.entries(this.tools)) {
      const inputSchema = (await asSchema(def.inputSchema).jsonSchema) as JSONSchema7;
      // Advertise tripHint on every trip-scoped tool (everything but listTrips)
      // so ChatGPT can pass the user's trip reference; the resolver consumes it.
      if (name !== 'listTrips' && inputSchema && typeof inputSchema === 'object') {
        const props = (inputSchema.properties ??= {});
        if (!('tripHint' in props)) {
          props.tripHint = { type: 'string', description: TRIP_HINT_DESC };
        }
      }
      out.push({
        name,
        description: def.description ?? '',
        inputSchema,
      });
    }
    this.listCache = out;
    return out;
  }

  // Execute one tool. Returns the tool result plus any resolver note (server.ts
  // wraps both as MCP content). Throws if the tool is unknown; engine tools
  // throw their own Errors for bad args/state, which server.ts surfaces as
  // structured tool errors so the model can self-correct.
  async callTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<{ value: unknown; note?: string }> {
    const def = this.tools[name];
    if (!def || typeof def.execute !== 'function') {
      throw new Error(`Unknown tool: ${name}`);
    }

    // Resolve which trip this call targets BEFORE executing, so the underlying
    // tool (which reads the ambient ctx.tripId) operates on the right trip.
    let note: string | undefined;
    if (name !== 'listTrips') {
      const tripHint = typeof args.tripHint === 'string' ? args.tripHint : undefined;
      const explicitId = typeof args.tripId === 'string' ? args.tripId : undefined;
      const destinationArg =
        name === 'updateTrip' && typeof args.destination === 'string'
          ? args.destination
          : undefined;
      ({ note } = await resolveTargetTrip(this.ctx, {
        tripId: explicitId,
        tripHint,
        destinationArg,
      }));
    }

    // Strip the injected hint so it never reaches the underlying tool.
    const { tripHint: _omitHint, ...execArgs } = args;

    const beforeMutations = this.ctx.majorMutations.length;
    const value = await def.execute(execArgs, {
      toolCallId: randomUUID(),
      messages: [],
    });

    // Mirror chatController's end-of-turn side-effects, but per call: if this
    // call performed a major mutation, mark memory dirty and schedule regen.
    // These are background bookkeeping (V2 §18: never block the user), so we
    // don't await them — markDirty is a read+write round-trip we shouldn't keep
    // the tool response waiting on. We still chain so regeneration observes the
    // dirty flag rather than racing the markDirty write.
    if (this.ctx.majorMutations.length > beforeMutations && this.ctx.tripId) {
      const tripId = this.ctx.tripId;
      void applyMajorMutationSideEffects(this.ctx)
        .then(() => scheduleRegeneration(tripId))
        .catch(err => console.error('mcp mutation side-effects failed', err));
    }

    return { value, note };
  }
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  inputSchema: JSONSchema7;
}
