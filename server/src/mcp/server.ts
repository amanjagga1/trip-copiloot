import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { SYSTEM_PROMPT } from '../memory/memoryComposer.js';
import { McpToolSession } from './toolBridge.js';

// MCP-specific guidance appended to the shared behavioral prompt. Explains trip
// selection, which only exists on this surface (the chat client manages one
// trip per conversation itself). Kept out of the shared SYSTEM_PROMPT.
const MCP_TRIP_ADDENDUM = `

Trip selection (MCP): tool calls operate on the user's ACTIVE trip — by default the most recently updated one, which persists across this connection. At the START of a conversation, call getTripContext to ground yourself in the active trip's real state (its nodes and ids) before answering or mutating. To target a DIFFERENT existing trip, pass tripHint (a destination or name) on the call, or call listTrips then getTripContext. To start a SEPARATE new trip, call updateTrip with the new destination — that creates a fresh trip rather than changing the current one. Never invent trip or node ids; read them via listTrips / getTripContext.`;

// Build a fresh MCP Server bound to one tool session. One per connection: the
// session carries the per-connection ToolContext (active tripId etc.).
//
// MCP gives no per-request system prompt, so the engine's behavioral
// SYSTEM_PROMPT is passed as server `instructions` — surfaced to the model by
// clients that support it. The per-trip grounding (snapshot + memory) is NOT
// here; the model pulls it on demand via the getTripContext tool.
export function createMcpServer(session: McpToolSession): Server {
  const server = new Server(
    { name: 'trip-engine', version: '1.0.0' },
    { capabilities: { tools: {} }, instructions: SYSTEM_PROMPT + MCP_TRIP_ADDENDUM }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: await session.listTools() };
  });

  server.setRequestHandler(CallToolRequestSchema, async request => {
    const { name, arguments: args } = request.params;
    try {
      const { value, note } = await session.callTool(name, args ?? {});
      const content = [{ type: 'text', text: JSON.stringify(value ?? null) }];
      // A resolver note (ambiguous/unmatched trip reference) rides as a second
      // text block so the model can react without it polluting the result shape.
      if (note) content.push({ type: 'text', text: note });
      return { content };
    } catch (err) {
      // Surface tool errors as structured (isError) results rather than
      // protocol errors, so the model sees the message and can self-correct
      // (e.g. "no active trip — call listTrips first") instead of the call
      // hard-failing the connection.
      return {
        content: [{ type: 'text', text: (err as Error).message }],
        isError: true,
      };
    }
  });

  return server;
}
