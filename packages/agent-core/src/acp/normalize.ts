/**
 * lib/acp/normalize.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * ACP `session/update` notifications → the client's normalized event vocabulary.
 *
 * Pure functions only: no transport, no process, no timers. This is the part of
 * the library worth testing hardest, because every ACP agent phrases its
 * updates a little differently.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type {
  ContentBlock,
  SessionUpdate,
  ToolCall,
  ToolCallContent,
} from '@agentclientprotocol/sdk';
import type { AcpEvent, AcpPlanEntry } from '@qeda/ipc-contracts';

export const AGENT_MESSAGE_ID = 'acp-agent';

/** Flatten a content block to text without inventing a rendering format. */
export function contentText(content: ContentBlock): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'resource_link':
      return content.title ?? content.name ?? content.uri;
    case 'resource': {
      const resource = content.resource;
      if ('text' in resource && typeof resource.text === 'string') {
        return resource.text;
      }
      return 'uri' in resource ? String(resource.uri) : '';
    }
    default:
      return '';
  }
}

function contentTexts(
  items: readonly ToolCallContent[] | null | undefined,
): string {
  return (items ?? [])
    .map((item) => (item.type === 'content' ? contentText(item.content) : ''))
    .filter(Boolean)
    .join('\n');
}

/** Paths a tool call touches, from both location hints and diff content. */
export function toolPaths(tool: {
  locations?: readonly { path?: string | null }[] | null;
  content?: readonly ToolCallContent[] | null;
}): string[] {
  const content = tool.content ?? [];
  const paths = new Set<string>();
  for (const location of tool.locations ?? []) {
    if (location.path) paths.add(location.path);
  }
  for (const item of content) {
    if (item.type === 'diff' && item.path) paths.add(item.path);
  }
  return [...paths];
}

function toolOutput(tool: {
  content?: readonly ToolCallContent[] | null;
  rawOutput?: unknown;
  title?: string | null;
}): string {
  const text = contentTexts(tool.content);
  if (text) return text;
  if (tool.rawOutput !== undefined && tool.rawOutput !== null) {
    if (typeof tool.rawOutput === 'string') return tool.rawOutput;
    try {
      return JSON.stringify(tool.rawOutput);
    } catch {
      return String(tool.rawOutput);
    }
  }
  return '';
}

function toolError(tool: {
  content?: readonly ToolCallContent[] | null;
  rawOutput?: unknown;
}): string {
  return toolOutput(tool) || 'The agent reported a failed tool call.';
}

function planEntries(
  entries: readonly { content: string; status: string; priority: string }[],
): AcpPlanEntry[] {
  return entries.map((entry, index) => ({
    id: `acp-plan-${index + 1}`,
    title: entry.content,
    status:
      entry.status === 'completed'
        ? 'done'
        : entry.status === 'in_progress'
          ? 'in-progress'
          : 'pending',
    priority:
      entry.priority === 'high'
        ? 'high'
        : entry.priority === 'low'
          ? 'low'
          : 'medium',
  }));
}

function fileEvents(paths: string[]): AcpEvent[] {
  return paths.map((path) => ({ type: 'file-changed', path }) as const);
}

/**
 * Translate one ACP update into zero or more normalized events.
 *
 * `user_message_chunk` is intentionally dropped: the caller already echoed the
 * prompt it sent, and replaying the agent's echo would duplicate it in the feed.
 */
export function normalizeSessionUpdate(update: SessionUpdate): AcpEvent[] {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const delta = contentText(update.content);
      return delta
        ? [
            {
              type: 'text-delta',
              messageId: update.messageId ?? AGENT_MESSAGE_ID,
              delta,
            },
          ]
        : [];
    }
    case 'agent_thought_chunk': {
      const delta = contentText(update.content);
      return delta ? [{ type: 'thought-delta', delta }] : [];
    }
    case 'tool_call': {
      return normalizeToolCall(update);
    }
    case 'tool_call_update': {
      const events: AcpEvent[] = [];
      if (update.rawInput !== undefined && update.rawInput !== null) {
        events.push({
          type: 'tool-input',
          callId: update.toolCallId,
          input: update.rawInput,
        });
      }
      const paths = toolPaths(update);
      if (paths.length > 0) events.push(...fileEvents(paths));

      switch (update.status) {
        case 'completed':
          events.push({
            type: 'tool-completed',
            callId: update.toolCallId,
            output: toolOutput(update),
          });
          break;
        case 'failed':
          events.push({
            type: 'tool-failed',
            callId: update.toolCallId,
            error: toolError(update),
          });
          break;
        case 'pending':
        case 'in_progress':
          events.push({
            type: 'tool-progress',
            callId: update.toolCallId,
            title: update.title ?? undefined,
          });
          break;
        default:
          break;
      }
      return events;
    }
    case 'plan':
      return [{ type: 'plan', entries: planEntries(update.entries) }];
    default:
      // Plans v2 (`plan_update`, `plan_removed`), available commands, mode and
      // config updates are not part of this client's UI contract.
      return [];
  }
}

function normalizeToolCall(
  tool: ToolCall & { sessionUpdate: 'tool_call' },
): AcpEvent[] {
  const start: AcpEvent = {
    type: 'tool-started',
    callId: tool.toolCallId,
    name: tool.name || tool.title,
    title: tool.title,
    kind: tool.kind ?? null,
    input: tool.rawInput ?? {},
  };
  const events: AcpEvent[] = [start];

  if (tool.rawInput !== undefined && tool.rawInput !== null) {
    events.push({
      type: 'tool-input',
      callId: tool.toolCallId,
      input: tool.rawInput,
    });
  }

  const paths = toolPaths(tool);
  if (paths.length > 0) events.push(...fileEvents(paths));

  // Some agents report a completed tool call in a single `tool_call` rather
  // than a create-then-update pair.
  if (tool.status === 'completed') {
    events.push({
      type: 'tool-completed',
      callId: tool.toolCallId,
      output: toolOutput(tool),
    });
  } else if (tool.status === 'failed') {
    events.push({
      type: 'tool-failed',
      callId: tool.toolCallId,
      error: toolError(tool),
    });
  }

  return events;
}
