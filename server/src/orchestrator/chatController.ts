import {
  streamText,
  convertToModelMessages,
  stepCountIs,
  type UIMessage,
} from 'ai';
import { openai } from '@ai-sdk/openai';
import type { Response } from 'express';
import type { Message } from '@trip-engine/shared';
import { getStore } from '../storage/index.js';
import { composeContext } from '../memory/memoryComposer.js';
import { scheduleRegeneration } from '../memory/memoryScheduler.js';
import { buildTools, applyMajorMutationSideEffects, type ToolContext } from './toolRegistry.js';

const CHAT_MODEL = process.env.CHAT_MODEL ?? 'gpt-4o';
const MAX_TOOL_STEPS = 6;

export interface ChatHandlerInput {
  messages: UIMessage[];
  userId: string;
  tripId?: string;
}

// Normalize a UIMessage to the persistent Message shape we store. UIMessage
// `parts` contains text segments and tool-* parts; we flatten them into
// content strings + structured toolCalls so the audit trail in storage stays
// independent of any specific stream protocol.
function uiMessageToStored(
  m: UIMessage,
  newMessageId: () => string
): Message[] {
  const ts = new Date().toISOString();
  const out: Message[] = [];

  if (m.role === 'user') {
    const text = m.parts
      .filter(p => p.type === 'text')
      .map(p => (p as { type: 'text'; text: string }).text)
      .join('');
    if (text) {
      out.push({
        id: m.id || newMessageId(),
        role: 'user',
        content: text,
        ts,
      });
    }
    return out;
  }

  if (m.role === 'assistant') {
    const text = m.parts
      .filter(p => p.type === 'text')
      .map(p => (p as { type: 'text'; text: string }).text)
      .join('');

    const toolCalls = m.parts
      .filter(p => typeof p.type === 'string' && p.type.startsWith('tool-'))
      .map(p => {
        const tp = p as { type: string; toolCallId: string; input?: Record<string, unknown> };
        return {
          id: tp.toolCallId,
          name: tp.type.slice('tool-'.length),
          args: tp.input ?? {},
        };
      });

    if (text || toolCalls.length === 0) {
      out.push({
        id: m.id || newMessageId(),
        role: 'assistant',
        content: text,
        ts,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      });
    } else {
      // No assistant text, only tool calls — still record the tool-call message
      // so the audit trail is faithful.
      out.push({
        id: m.id || newMessageId(),
        role: 'assistant',
        content: '',
        ts,
        toolCalls,
      });
    }

    // Tool result parts become role=tool messages.
    for (const part of m.parts) {
      const tp = part as {
        type: string;
        toolCallId?: string;
        state?: string;
        output?: unknown;
        errorText?: string;
      };
      if (
        typeof tp.type === 'string' &&
        tp.type.startsWith('tool-') &&
        (tp.state === 'output-available' || tp.state === 'output-error') &&
        tp.toolCallId
      ) {
        out.push({
          id: newMessageId(),
          role: 'tool',
          content: JSON.stringify(
            tp.state === 'output-error'
              ? { error: tp.errorText }
              : tp.output ?? null
          ),
          ts,
          toolCallId: tp.toolCallId,
        });
      }
    }
  }

  return out;
}

// Persist any messages from `final` that aren't already in storage. The
// useChat client is the source of truth during a turn — `final` is the full
// conversation (including the new ones from this turn). We diff against the
// existing stored ids so re-sending old turns doesn't re-persist.
async function persistTurn(
  tripId: string,
  finalMessages: UIMessage[]
): Promise<void> {
  const store = getStore();
  const existing = await store.getConversation(tripId);
  const existingIds = new Set(existing.map(m => m.id));

  const toAppend: Message[] = [];
  for (const m of finalMessages) {
    const stored = uiMessageToStored(m, () => store.newMessageId());
    for (const s of stored) {
      if (!existingIds.has(s.id)) toAppend.push(s);
    }
  }

  for (const m of toAppend) {
    await store.appendMessage(tripId, m);
  }
}

// Run a chat turn, streaming the UI message protocol back to the Express
// response. The client (useChat) sends the full message history; the server
// just appends a fresh assistant turn (with tool calls + final text).
export async function handleChat(
  input: ChatHandlerInput,
  res: Response
): Promise<void> {
  const ctx: ToolContext = {
    userId: input.userId,
    tripId: input.tripId,
    affectedNodeIds: new Set<string>(),
    tripUpdated: false,
    majorMutations: [],
  };

  const composed = await composeContext(ctx.tripId);

  const modelMessages = await convertToModelMessages(input.messages);

  const result = streamText({
    model: openai(CHAT_MODEL),
    system: composed.systemPrompt,
    messages: modelMessages,
    tools: buildTools(ctx),
    stopWhen: stepCountIs(MAX_TOOL_STEPS),
  });

  // Persist after the turn finishes so the conversation log stays up to date
  // and dirty memory gets scheduled for regeneration. onFinish.messages
  // contains only the new assistant + tool messages, so we also pass the
  // request's input messages — persistTurn diffs against existing IDs to
  // avoid duplicates on later turns.
  result.pipeUIMessageStreamToResponse(res, {
    onFinish: async ({ messages: newMessages }) => {
      try {
        await applyMajorMutationSideEffects(ctx);
        if (ctx.tripId) {
          const all = [...input.messages, ...(newMessages as UIMessage[])];
          await persistTurn(ctx.tripId, all);
          scheduleRegeneration(ctx.tripId);
        }
      } catch (err) {
        console.error('chat onFinish failed', err);
      }
    },
  });
}
