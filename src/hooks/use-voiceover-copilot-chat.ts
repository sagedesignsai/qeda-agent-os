/**
 * hooks/use-voiceover-copilot-chat.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Specialized copilot chat hook for voiceover generation.
 *
 * Uses the same streaming infrastructure as other copilots but with a dedicated
 * agent and project context.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback } from 'react';
import type { UIMessage } from 'ai';
import {
  useAgentChat,
  type AgentTransport,
  type UseAgentChatReturn,
} from './use-agent-chat';

/** Namespaced for voiceover copilot. */
const VOICEOVER_TRANSPORT: AgentTransport = {
  invokeChannel: 'studio:voiceover-chat',
  chunkChannel: 'studio:voiceover-stream-chunk',
  doneChannel: 'studio:voiceover-stream-done',
  errorChannel: 'studio:voiceover-stream-error',
  fallbackChannel: 'studio:voiceover-stream-fallback',
};

export interface UseVoiceoverCopilotChatOptions {
  projectId?: string;
  trackNotes?: string;
}

/**
 * Hook for voiceover generation conversation.
 * Passes project context and track notes to the agent.
 */
export function useVoiceoverCopilotChat(
  opts?: UseVoiceoverCopilotChatOptions,
): UseAgentChatReturn {
  return useAgentChat({
    sessionId: 'voiceover-copilot',
    transport: VOICEOVER_TRANSPORT,
    context: {
      projectId: opts?.projectId,
      trackNotes: opts?.trackNotes,
    },
    persist: false,
    hydrate: false,
  });
}
