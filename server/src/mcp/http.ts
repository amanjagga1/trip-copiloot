import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { createMcpServer } from './server.js';
import { McpToolSession } from './toolBridge.js';

// HARDCODED user for now — no auth. Set MCP_USER_ID to your browser's
// localStorage `trip-engine.userId` to operate on trips you created in the web
// app. NOT for production.
// TODO: replace with an OAuth 2.1 flow that maps the ChatGPT user to a real
// trip-engine userId, and derive the user per request instead of globally.
const MCP_USER_ID = process.env.MCP_USER_ID ?? 'mcp-dev-user';

// One transport (and one McpToolSession behind it) per MCP connection, keyed
// by the Streamable HTTP session id. This is what gives ChatGPT a stable
// session whose active tripId persists across tool calls.
const transports: Record<string, StreamableHTTPServerTransport> = {};

export const mcpRouter = Router();

// POST /mcp — client→server JSON-RPC. A request with no session id that is an
// `initialize` opens a new session; everything else must carry a known id.
mcpRouter.post('/', async (req: Request, res: Response) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  let transport: StreamableHTTPServerTransport;

  if (sessionId && transports[sessionId]) {
    transport = transports[sessionId];
  } else if (!sessionId && isInitializeRequest(req.body)) {
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: sid => {
        transports[sid] = transport;
      },
    });
    transport.onclose = () => {
      if (transport.sessionId) delete transports[transport.sessionId];
    };

    const session = new McpToolSession(MCP_USER_ID);
    const server = createMcpServer(session);
    await server.connect(transport);
  } else {
    res.status(400).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Bad Request: no valid session id' },
      id: null,
    });
    return;
  }

  await transport.handleRequest(req, res, req.body);
});

// GET /mcp — server→client SSE stream; DELETE /mcp — session teardown. Both
// require an existing session.
async function handleSessionRequest(req: Request, res: Response): Promise<void> {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send('Invalid or missing session id');
    return;
  }
  await transports[sessionId].handleRequest(req, res);
}

mcpRouter.get('/', handleSessionRequest);
mcpRouter.delete('/', handleSessionRequest);
