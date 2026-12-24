/**
 * hooks/use-agent-chat.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * useChat-compatible hook that uses Electron IPC as its transport instead of
 * HTTP. The agent runs entirely in the main process; this hook receives the
 * JSON-serialised chunks of the AI SDK's `fullStream` (TextStreamPart) and
 * folds them into a UI-shaped `UIMessage[]` in real time.
 *
 * Because the agent loop is stateless, a turn is always "send the full message
 * list to main". That is what makes human-in-the-loop approvals work: responding
 * to an approval rewrites the tool part to `approval-responded` and re-runs the
 * turn, and `convertToModelMessages` (main side) turns that part into the
 * `tool-approval-response` message the model needs to continue.
 *
 * Exported API (mirrors @ai-sdk/react useChat):
 *   messages           – UIMessage[]
 *   sendMessage        – (text: string) => void
 *   respondToApproval  – ({ approvalId, toolCallId, approved }) => void
 *   status             – 'ready' | 'streaming' | 'error'
 *   error              – Error | undefined
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { UIMessage } from 'ai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIpcEvent } from '../../../src/hooks/use-ipc.js';
import type { AgentIntent } from '@qeda/ipc-contracts';
import {
  applyStreamPart,
  applyApprovalResponse,
  type StreamPart,
} from '../../../src/lib/agent-stream.js';

export { applyStreamPart } from '../../../src/lib/agent-stream.js';

export type AgentStatus = 'ready' | 'streaming' | 'error';

export type AgentChatError = Error & {
  code?: string;
  action?: 'manage-chatgpt-usage';
};

/** Where a turn is invoked and where its stream is pushed back from. */
export interface AgentTransport {
  invokeChannel: string;
  chunkChannel: string;
  doneChannel: string;
  errorChannel: string;
  fallbackChannel: string;
  /** Optional surface-specific cancellation route; defaults to `agent:abort`. */
  abortChannel?: string;
}

/** The main chat's transport. Other agents pass their own channel names. */
export const DEFAULT_AGENT_TRANSPORT: AgentTransport = {
  invokeChannel: 'agent:chat',
  chunkChannel: 'agent:stream-chunk',
  doneChannel: 'agent:stream-done',
  errorChannel: 'agent:stream-error',
  fallbackChannel: 'agent:stream-fallback',
};

export interface UseAgentChatOptions {
  sessionId: string;
  initialMessages?: UIMessage[];
  /** Workspace context bound to this chat (page, notebook, project, or take). */
  context?: {
    pageId?: string;
    notebookId?: string;
    projectId?: string;
    takeId?: string;
    currentTimeMs?: number;
    [key: string]: unknown;
  };
  /** Optional lazy context merger evaluated right before each turn invokes IPC. */
  resolveContext?: () => Partial<NonNullable<UseAgentChatOptions['context']>>;
  /** Channel names for this agent. Defaults to the main chat's. */
  transport?: AgentTransport;
  /**
   * Declared operating mode for every turn this hook runs.
   *
   * Set it when the surface *knows* it is doing research or generating a
   * notebook — the dialog does, via the prompt it hands over. Leave it
   * undefined for free-form chat and main infers the mode from the wording.
   */
  intent?: AgentIntent;
  /** Persist the rebuilt conversation on completion (default true). */
  persist?: boolean;
  /** Load any persisted conversation for `sessionId` (default true). */
  hydrate?: boolean;
}

export interface RespondToApprovalArgs {
  approvalId: string;
  toolCallId: string;
  approved: boolean;
}

/** Set when a turn had to be retried on a different provider. */
export interface FallbackNotice {
  fromProvider: string;
  fromModel: string;
  toProvider: string;
  toModel: string;
  reason: string;
}

/**
 * Set when a copilot save lost a revision race with an editor save.
 *
 * The user's editor copy was kept and the copilot's changes were not applied.
 * The UI must surface this rather than pretending the turn's edits landed.
 */
export interface AgentDriftNotice {
  projectId?: string;
  expectedRevision?: number;
  message: string;
}

export interface UseAgentChatReturn {
  messages: UIMessage[];
  status: AgentStatus;
  error: AgentChatError | undefined;
  /** Populated when the active provider was rate limited or unavailable. */
  fallbackNotice: FallbackNotice | undefined;
  dismissFallbackNotice: () => void;
  sendMessage: (text: string) => void;
  respondToApproval: (args: RespondToApprovalArgs) => void;
  /** Abort the in-flight stream (no-op if not streaming). */
  abortStream: () => void;
  clearMessages: () => void;
}

// Stream folding lives in lib/agent-stream.ts so the harness shares it.

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useAgentChat({
  sessionId,
  initialMessages = [],
  context,
  resolveContext,
  transport = DEFAULT_AGENT_TRANSPORT,
  intent,
  persist = true,
  hydrate = true,
}: UseAgentChatOptions): UseAgentChatReturn {
  const [messages, setMessages] = useState<UIMessage[]>(initialMessages);
  const [status, setStatus] = useState<AgentStatus>('ready');
  const [error, setError] = useState<Error | undefined>();
  const [fallbackNotice, setFallbackNotice] = useState<
    FallbackNotice | undefined
  >();

  // Refs mirror state so IPC listeners (bound once) always see current values.
  const messagesRef = useRef<UIMessage[]>(initialMessages);
  const sessionIdRef = useRef(sessionId);
  const contextRef = useRef(context);
  const resolveContextRef = useRef(resolveContext);
  // Mirrored the same way: `runTurn` is a `useCallback` bound to the transport,
  // so a bare `intent` in its closure would go stale on the second turn.
  const intentRef = useRef(intent);
  const streamingRef = useRef(false);

  // Keep the context ref current without re-binding IPC listeners.
  useEffect(() => {
    contextRef.current = context;
  }, [context]);

  useEffect(() => {
    resolveContextRef.current = resolveContext;
  }, [resolveContext]);

  useEffect(() => {
    intentRef.current = intent;
  }, [intent]);

  /** Update state and the mirror ref together, synchronously. */
  const commitMessages = useCallback(
    (updater: (prev: UIMessage[]) => UIMessage[]) => {
      const next = updater(messagesRef.current);
      messagesRef.current = next;
      setMessages(next);
    },
    [],
  );

  const failTurn = useCallback((err: unknown) => {
    streamingRef.current = false;
    setError(err instanceof Error ? (err as AgentChatError) : new Error(String(err)));
    setStatus('error');
  }, []);

  // ── Streaming events from the main process ────────────────────────────────

  useIpcEvent(transport.chunkChannel, (raw: unknown) => {
    const line = String(raw);
    if (!line.trim()) return;
    try {
      const part = JSON.parse(line) as StreamPart;
      commitMessages((prev) => applyStreamPart(prev, part));
    } catch {
      // Ignore malformed chunk payloads.
    }
  });

  useIpcEvent(
    transport.doneChannel,
    (payload: unknown) => {
      streamingRef.current = false;
      setStatus('ready');

      // Attach usage metadata to the last assistant message if provided
      const usageData = (payload as { usage?: unknown })?.usage;
      if (usageData) {
        commitMessages((prev) => {
          const copy = prev.slice();
          const lastAssistant = [...copy].reverse().find((m) => m.role === 'assistant');
          if (lastAssistant) {
            const idx = copy.indexOf(lastAssistant);
            if (idx >= 0) {
              copy[idx] = {
                ...lastAssistant,
                __usage__: usageData,
              } as unknown as UIMessage;
            }
          }
          return copy;
        });
      }

      if (!persist) return;
      // Persist the reconstructed conversation so it survives a restart and
      // shows up in the rail's conversation list. Upserts are keyed by message
      // id.
      const current = messagesRef.current;
      const activeSession = sessionIdRef.current;
      if (!activeSession || current.length === 0) return;
      window.electron.ipc
        .invoke('sessions:save-messages', {
          sessionId: activeSession,
          messages: current,
          projectId: contextRef.current?.projectId, // Pass project context if available
        })
        .catch(() => {
          // Persistence is best-effort – never block the UI on it.
        });
    },
    [persist],
  );

  useIpcEvent(
    transport.errorChannel,
    (payload: unknown) => {
      const details = payload as {
        error?: string;
        code?: string;
        action?: AgentChatError['action'];
      };
      const error = new Error(details?.error ?? 'Unknown agent error') as AgentChatError;
      error.code = details?.code;
      error.action =
        details?.action === 'manage-chatgpt-usage'
          ? details.action
          : undefined;
      failTurn(error);
    },
    [],
  );

  // A user abort is not a failure: return to a ready composer instead of
  // setting `error`, which would render a red card for a deliberate stop.
  useIpcEvent(
    'agent:stream-cancelled',
    (payload: unknown) => {
      const forSession = (payload as { sessionId?: string })?.sessionId;
      if (forSession && forSession !== sessionIdRef.current) return;
      streamingRef.current = false;
      setError(undefined);
      setStatus('ready');
    },
    [],
  );

  // The main process retried the turn on another provider. No output had been
  // rendered yet, so the turn simply continues – we only explain the swap.
  useIpcEvent(
    transport.fallbackChannel,
    (payload: unknown) => {
      const notice = payload as Partial<FallbackNotice>;
      if (!notice?.toProvider) return;
      setFallbackNotice(notice as FallbackNotice);
    },
    [],
  );

  // ── Turn runner ───────────────────────────────────────────────────────────

  const runTurn = useCallback(
    (contextOverride?: Partial<NonNullable<UseAgentChatOptions['context']>>) => {
      setError(undefined);
      setFallbackNotice(undefined);
      setStatus('streaming');
      streamingRef.current = true;
      const context = resolveContextRef.current
        ? { ...contextRef.current, ...resolveContextRef.current() }
        : contextRef.current;
      window.electron.ipc
        .invoke(transport.invokeChannel, {
          sessionId: sessionIdRef.current,
          messages: messagesRef.current,
          context: contextOverride ? { ...context, ...contextOverride } : context,
          // Omitted entirely when unset, so main's heuristic stays the fallback.
          ...(intentRef.current ? { intent: intentRef.current } : {}),
        })
        .catch(failTurn);
    },
    [failTurn, transport.invokeChannel],
  );

  // ── Send a new user message ───────────────────────────────────────────────

  const sendMessage = useCallback(
    (
      text: string,
      contextOverride?: Partial<NonNullable<UseAgentChatOptions['context']>>,
    ) => {
      if (streamingRef.current || !text.trim()) return;

      const userMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text }],
      } as UIMessage;

      commitMessages((prev) => [...prev, userMessage]);
      runTurn(contextOverride);
    },
    [commitMessages, runTurn],
  );

  // ── Answer an approval request and resume the run ─────────────────────────

  const respondToApproval = useCallback(
    ({ approvalId, toolCallId, approved }: RespondToApprovalArgs) => {
      // FIX: Remove the streamingRef.current guard that was silently dropping approvals
      // The approval UI only appears when streaming is paused on main's side,
      // so this guard should never fire in normal operation. If it does, we still
      // want to respond rather than silently dropping the user's action.
      
      commitMessages((prev) =>
        applyApprovalResponse(prev, { approvalId, toolCallId, approved }),
      );

      runTurn();
    },
    [commitMessages, runTurn],
  );

  // ── Reset messages ────────────────────────────────────────────────────────

  const clearMessages = useCallback(() => {
    commitMessages(() => []);
    setStatus('ready');
    setError(undefined);

    // Persist the deletion. `sessions:save-messages` upserts, so an empty list
    // is the explicit "nothing remains" signal — without it the cleared
    // conversation reappeared on the next hydration.
    const activeSession = sessionIdRef.current;
    if (!persist || !activeSession) return;
    window.electron.ipc
      .invoke('sessions:save-messages', {
        sessionId: activeSession,
        messages: [],
        projectId: contextRef.current?.projectId, // Pass project context if available
      })
      .catch(() => {
        // Persistence is best-effort – never block the UI on it.
      });
  }, [commitMessages, persist]);

  // ── Abort the in-flight stream ────────────────────────────────────────────

  const abortStream = useCallback(() => {
    if (!streamingRef.current) return;
    window.electron.ipc
      .invoke(transport.abortChannel ?? 'agent:abort', { sessionId: sessionIdRef.current })
      .catch(() => {
        // Ignore errors from abort – the stream may have already completed.
      });
  }, [transport.abortChannel]);

  // ── Hydrate from the database when the session changes ────────────────────

  const hydrationTokenRef = useRef(0);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    const token = hydrationTokenRef.current + 1;
    hydrationTokenRef.current = token;

    if (!hydrate || !sessionId) {
      if (!hydrate) commitMessages(() => initialMessages);
      return undefined;
    }

    window.electron.ipc
      .invoke<UIMessage[]>('sessions:messages', { id: sessionId })
      .then((loaded) => {
        // Drop stale responses, and never overwrite a turn that has already
        // started for this session (e.g. the first message of a new chat).
        if (token !== hydrationTokenRef.current || streamingRef.current) return;
        if (!Array.isArray(loaded)) return;
        commitMessages(() => loaded);
      })
      .catch(() => {
        // A missing session simply renders as an empty conversation.
      });

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, commitMessages, hydrate]);

  const dismissFallbackNotice = useCallback(
    () => setFallbackNotice(undefined),
    [],
  );

  return {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    sendMessage,
    respondToApproval,
    abortStream,
    clearMessages,
  };
}
