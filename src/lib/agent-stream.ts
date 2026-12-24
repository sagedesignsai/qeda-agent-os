/**
 * lib/agent-stream.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure UIMessage folding helpers shared by the renderer chat hook and the
 * headless agent harness.
 *
 * The production UI receives `fullStream` chunks from the main process and
 * folds them into `UIMessage[]` with `applyStreamPart`. Approving or denying a
 * tool rewrites the pending tool part with `applyApprovalResponse` before the
 * turn is re-sent. Both operations live here so the headless harness cannot
 * drift from what the UI does with the same chunks.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { UIMessage } from 'ai';

/** A single `fullStream` chunk (an AI SDK TextStreamPart) after JSON parsing. */
export interface StreamPart {
  type: string;
  id?: string;
  text?: string;
  delta?: string;
  toolName?: string;
  toolCallId?: string;
  input?: unknown;
  output?: unknown;
  error?: unknown;
  errorText?: string;
  approvalId?: string;
  reason?: string;
  /**
   * True when the policy resolved this call itself (`'approved'` / `'denied'`)
   * rather than deferring to the user. Carried through so the UI can withhold
   * Approve/Deny buttons — a card that invites a click on a call the agent
   * already resolved is worse than no card.
   */
  isAutomatic?: boolean;
  toolCall?: { toolCallId?: string; toolName?: string; input?: unknown };
}

/** Loosely-typed view of a UIMessage part, for incremental construction. */
type DraftPart = { type: string; [key: string]: unknown };

const isToolPart = (part: DraftPart, toolCallId: string | undefined): boolean =>
  part.type.startsWith('tool-') && part.toolCallId === toolCallId;

/**
 * Fold one stream chunk into the message list.
 *
 * Always operates on the trailing assistant message, appending one first if the
 * last message is not already an assistant turn.
 */
export function applyStreamPart(
  messages: UIMessage[],
  part: StreamPart,
): UIMessage[] {
  const next = messages.slice();
  let last = next[next.length - 1];

  if (!last || last.role !== 'assistant') {
    last = { id: crypto.randomUUID(), role: 'assistant', parts: [] };
    next.push(last);
  }

  const parts = (last.parts as unknown as DraftPart[]).slice();
  const commit = () => {
    next[next.length - 1] = {
      ...last,
      parts: parts as unknown as UIMessage['parts'],
    } as UIMessage;
  };

  /** Append to the trailing part when it matches, otherwise start a new one. */
  const appendToTrailing = (type: string, text: string) => {
    const trailing = parts[parts.length - 1];
    if (trailing?.type === type) {
      parts[parts.length - 1] = {
        ...trailing,
        text: `${String(trailing.text ?? '')}${text}`,
      };
    } else {
      parts.push({ type, text });
    }
  };

  /** Patch an existing tool part in place (upserting when `create` is given). */
  const patchToolPart = (
    toolCallId: string | undefined,
    patch: Record<string, unknown>,
    create?: () => DraftPart,
  ) => {
    const index = parts.findIndex((p) => isToolPart(p, toolCallId));
    if (index >= 0) {
      parts[index] = { ...parts[index], ...patch };
    } else if (create) {
      parts.push({ ...create(), ...patch });
    }
  };

  switch (part.type) {
    // ── Assistant text ───────────────────────────────────────────────────────
    case 'text-delta':
      appendToTrailing('text', part.text ?? part.delta ?? '');
      break;

    // ── Reasoning / chain of thought ─────────────────────────────────────────
    case 'reasoning-delta':
      appendToTrailing('reasoning', part.text ?? part.delta ?? '');
      break;

    // ── Tool calls ───────────────────────────────────────────────────────────
    case 'tool-input-start':
      patchToolPart(part.id, { state: 'input-streaming' }, () => ({
        type: `tool-${part.toolName ?? 'unknown'}`,
        toolCallId: part.id,
        toolName: part.toolName,
      }));
      break;

    case 'tool-call':
      patchToolPart(
        part.toolCallId,
        { input: part.input, state: 'input-available' },
        () => ({
          type: `tool-${part.toolName ?? 'unknown'}`,
          toolCallId: part.toolCallId,
          toolName: part.toolName,
        }),
      );
      break;

    case 'tool-input-error':
      patchToolPart(
        part.toolCallId ?? part.id,
        {
          input: part.input,
          state: 'output-error',
          errorText: part.errorText ?? String(part.error ?? 'Tool input was invalid.'),
        },
        () => ({
          type: `tool-${part.toolName ?? 'unknown'}`,
          toolCallId: part.toolCallId ?? part.id,
          toolName: part.toolName,
        }),
      );
      break;

    case 'tool-approval-request': {
      const toolCallId = part.toolCall?.toolCallId ?? part.toolCallId;
      patchToolPart(toolCallId, {
        state: 'approval-requested',
        approval: {
          id: part.approvalId,
          requestReason: part.reason,
          isAutomatic: part.isAutomatic,
        },
      });
      break;
    }

    case 'tool-result':
      patchToolPart(part.toolCallId, {
        state: 'output-available',
        output: part.output,
      });
      break;

    case 'tool-error':
      patchToolPart(part.toolCallId, {
        state: 'output-error',
        errorText:
          part.errorText ?? String(part.error ?? 'Tool execution failed'),
      });
      break;

    case 'tool-output-denied':
      patchToolPart(part.toolCallId, { state: 'output-denied' });
      break;

    // Everything else (start, finish, step boundaries, sources, …) is not
    // rendered, so it is intentionally dropped.
    default:
      return messages;
  }

  commit();
  return next;
}

export interface ApprovalResponseArgs {
  approvalId: string;
  toolCallId: string;
  approved: boolean;
}

/**
 * Mark a pending tool part as answered so the next request carries the
 * approval decision in its message history. Shared by the chat hook and the
 * headless harness so both answer approvals the same way.
 */
export function applyApprovalResponse(
  messages: UIMessage[],
  { approvalId, toolCallId, approved }: ApprovalResponseArgs,
): UIMessage[] {
  return messages.map((message) => {
    if (message.role !== 'assistant') return message;
    const parts = message.parts as unknown as DraftPart[];
    if (!parts.some((p) => isToolPart(p, toolCallId))) return message;

    return {
      ...message,
      parts: parts.map((p) =>
        isToolPart(p, toolCallId)
          ? {
              ...p,
              state: 'approval-responded',
              approval: { id: approvalId, approved },
            }
          : p,
      ) as unknown as UIMessage['parts'],
    } as UIMessage;
  });
}
