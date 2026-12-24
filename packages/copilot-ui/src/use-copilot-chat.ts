/**
 * hooks/use-copilot-chat.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Binds the shared `useAgentChat` machinery to the copilot's IPC channels.
 *
 * The copilot conversation is deliberately ephemeral (`persist: false`,
 * `hydrate: false`): it is a working session against the task board, not a
 * chat thread to file away. The tools it calls are what persist.
 *
 * When an offline model is selected, this hook routes through `useOfflineAI`
 * in the renderer instead of the main-process agent.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UIMessage } from 'ai';
import {
  useAgentChat,
  type AgentTransport,
  type UseAgentChatReturn,
  type AgentStatus,
} from './use-agent-chat.js';
import { useOfflineAI } from '../../../src/hooks/use-offline-ai.js';

/** Namespaced so a copilot turn never collides with a main-chat turn. */
const COPILOT_TRANSPORT: AgentTransport = {
  invokeChannel: 'copilot:chat',
  chunkChannel: 'copilot:stream-chunk',
  doneChannel: 'copilot:stream-done',
  errorChannel: 'copilot:stream-error',
  fallbackChannel: 'copilot:stream-fallback',
};

/**
 * Read the active provider and offline model id from settings via IPC.
 * Cached so the hook does not re-fetch on every render.
 */
function useActiveProvider() {
  const [offlineModel, setOfflineModel] = useState('');

  useEffect(() => {
    let cancelled = false;
    window.electron.ipc
      .invoke<Record<string, unknown>>('settings:get')
      .then((s) => {
        if (cancelled) return;
        setOfflineModel((s?.offlineModel as string) ?? '');
      })
      .catch(() => {});

    // Listen for settings changes (e.g., user switches provider in Settings)
    const handler = () => {
      window.electron.ipc
        .invoke<Record<string, unknown>>('settings:get')
        .then((s) => {
          if (cancelled) return;
          setOfflineModel((s?.offlineModel as string) ?? '');
        })
        .catch(() => {});
    };
    const cleanup = window.electron.ipc.on('settings:changed', handler);
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  return offlineModel;
}

/**
 * Adapter that wraps `useOfflineAI` to produce a `UseAgentChatReturn`-compatible
 * interface so the copilot UI works with both cloud and offline models.
 */
function useOfflineCopilotChat(
  modelId: string,
): UseAgentChatReturn {
  const offline = useOfflineAI({ modelId: modelId || undefined });

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [status, setStatus] = useState<AgentStatus>('ready');
  const [error, setError] = useState<Error | undefined>();
  const streamingRef = useRef(false);

  const sendMessage = useCallback(
    async (text: string) => {
      if (streamingRef.current || !text.trim()) return;

      const userMessage: UIMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text }],
      };
      setMessages((prev) => [...prev, userMessage]);
      setStatus('streaming');
      streamingRef.current = true;
      setError(undefined);

      // Build a system prompt from prior messages for context
      const priorMessages = messages;
      const systemParts = priorMessages
        .map((m) => {
          const part = m.parts[0] as { type?: string; text?: string };
          const role = m.role === 'user' ? 'User' : 'Assistant';
          return part?.text ? `${role}: ${part.text}` : '';
        })
        .filter(Boolean)
        .join('\n\n');

      const prompt = systemParts
        ? `${systemParts}\n\nAssistant:`
        : text;

      try {
        // Initialize the model if needed
        if (offline.status === 'idle' || offline.status === 'error') {
          await offline.initialize();
        }

        const stream = await offline.generate(prompt);
        let assistantMessage: UIMessage = {
          id: crypto.randomUUID(),
          role: 'assistant',
          parts: [{ type: 'text', text: '' }],
        };

        setMessages((prev) => [...prev, assistantMessage]);

        for await (const chunk of stream) {
          assistantMessage = {
            ...assistantMessage,
            parts: [
              {
                type: 'text',
                text:
                  ((assistantMessage.parts[0] as { text?: string })?.text ?? '') +
                  chunk,
              },
            ],
          };
          setMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = assistantMessage;
            return copy;
          });
        }
      } catch (err) {
        setError(
          err instanceof Error ? err : new Error(String(err)),
        );
      } finally {
        setStatus('ready');
        streamingRef.current = false;
      }
    },
    [messages, offline],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    setStatus('ready');
    setError(undefined);
  }, []);

  return {
    messages,
    status,
    error,
    fallbackNotice: undefined,
    dismissFallbackNotice: () => {},
    sendMessage,
    respondToApproval: () => {},
    abortStream: () => {
      streamingRef.current = false;
      setStatus('ready');
    },
    clearMessages,
  };
}

export function useCopilotChat(opts?: {
  projectId?: string;
}): UseAgentChatReturn {
  const offlineModel = useActiveProvider();
  const offlineChat = useOfflineCopilotChat(offlineModel);
  const agentChat = useAgentChat({
    sessionId: 'focus-copilot',
    transport: COPILOT_TRANSPORT,
    context: opts?.projectId ? { projectId: opts.projectId } : undefined,
    persist: false,
    hydrate: false,
  });

  // A default selected in Offline Models opts this copilot into local inference
  // without changing the model used by main-process agents.
  return offlineModel ? offlineChat : agentChat;
}
