import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { getStore } from './storage/index.js';
import { tripsRouter } from './api/trips.js';
import { nodesRouter } from './api/nodes.js';
import { suggestionsRouter } from './api/suggestions.js';
import { timingRouter } from './api/timing.js';
import { phaseRouter } from './api/phase.js';
import { remindersRouter } from './api/reminders.js';
import { recoveryRouter } from './api/recovery.js';
import { chatRouter } from './api/chat.js';
import { planChecksRouter } from './api/planChecks.js';
import { mcpRouter } from './mcp/http.js';
import { initPlanEngine } from './engines/planEngine.js';
import { registerAllProcessors } from './engines/processors/index.js';

// Eagerly init the store so any startup errors surface immediately.
getStore();

// Plan engine: register processors, then subscribe to trip events.
registerAllProcessors();
initPlanEngine();

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
// Chat attachments ride inline as base64 data URLs inside the message parts,
// so the JSON body can be far larger than Express's 100kb default.
app.use(express.json({ limit: '25mb' }));

app.use('/api/trips', tripsRouter);
app.use('/api/trips', nodesRouter);
app.use('/api/trips', suggestionsRouter);
app.use('/api/trips', timingRouter);
app.use('/api/trips', phaseRouter);
app.use('/api/trips', remindersRouter);
app.use('/api/trips', recoveryRouter);
app.use('/api/trips', planChecksRouter);
app.use('/api/chat', chatRouter);

// MCP server (Streamable HTTP) — exposes the engine's tools to MCP clients
// like ChatGPT. Same tools as the chat orchestrator, re-bridged, with
// server-side trip resolution (mcp/tripResolver). See mcp/.
app.use('/mcp', mcpRouter);

app.get('/health', (_req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on :${PORT}`));
