import { Router } from 'express';
import type { UIMessage } from 'ai';
import { handleChat } from '../orchestrator/chatController.js';
import { getStore } from '../storage/index.js';
import { scheduleRegeneration } from '../memory/memoryScheduler.js';

export const chatRouter = Router();

interface ChatPostBody {
  messages: UIMessage[];
  // Custom fields supplied via useChat's `body` option:
  userId?: string;
  tripId?: string;
}

// Streams a chat turn back as the AI SDK UI Message protocol. Drives
// useChat() on the client.
chatRouter.post('/', async (req, res) => {
  const body = req.body as ChatPostBody;
  if (!Array.isArray(body?.messages) || typeof body.userId !== 'string') {
    res.status(400).json({ error: 'messages and userId required' });
    return;
  }

  try {
    await handleChat(
      { messages: body.messages, userId: body.userId, tripId: body.tripId },
      res
    );
  } catch (err) {
    console.error('chat handler failed', err);
    if (!res.headersSent) {
      res.status(500).json({ error: (err as Error).message });
    } else {
      res.end();
    }
  }
});

// Replay endpoint used by the client to seed useChat({ initialMessages })
// when the user switches between trips. Returns the persisted Message[]
// reconstructed into the minimal shape useChat needs.
chatRouter.get('/:tripId/conversation', async (req, res) => {
  try {
    const messages = await getStore().getConversation(req.params.tripId);
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Signals that the user has navigated away from the chat — the conversation
// is "settled". Triggers an aggressive memory regeneration that bypasses the
// 30-min time threshold (any new messages → regenerate now). Returns
// immediately; regen happens fire-and-forget.
chatRouter.post('/:tripId/settle', async (req, res) => {
  try {
    scheduleRegeneration(req.params.tripId, { aggressive: true });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
