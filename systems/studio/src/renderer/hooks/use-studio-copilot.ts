/**
 * hooks/use-studio-copilot.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * React hook binding the Studio Copilot Agent to IPC streaming channels.
 *
 * Runs turns over `studio-copilot:*` channels with take and playhead context.
 * Persistent sessions scoped to take + project: each take/project pair can have
 * multiple chat sessions with full history preservation.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useState } from 'react';
import { useIpcInvoke } from '@qeda/copilot-ui';
import {
  useAgentChat,
  type AgentTransport,
  type UseAgentChatReturn,
} from '@qeda/copilot-ui';
import { useIpcPlan } from '@qeda/copilot-ui';
import type { AgentPlan } from '@qeda/ipc-contracts';
import type { Session } from '@qeda/ipc-contracts';

const STUDIO_COPILOT_TRANSPORT: AgentTransport = {
  invokeChannel: 'studio-copilot:chat',
  chunkChannel: 'studio-copilot:stream-chunk',
  doneChannel: 'studio-copilot:stream-done',
  errorChannel: 'studio-copilot:stream-error',
  fallbackChannel: 'studio-copilot:stream-fallback',
};

export type StudioCopilotMode = 'edit' | 'showcase';

export interface UseStudioCopilotOptions {
  takeId: string;
  projectId?: string;
  currentTimeMs?: number;
  /** 'showcase' turns every turn into the multi-track project workflow. */
  mode?: StudioCopilotMode;
  /** Optional: load a specific session by id. If not provided, creates a new session. */
  sessionId?: string;
  /** Callback when session list changes. */
  onSessionsChanged?: (sessions: Session[]) => void;
}

export interface UseStudioCopilotReturn extends UseAgentChatReturn {
  plan: AgentPlan | null;
  clearPlan: () => void;
  currentSessionId: string;
  sessions: Session[];
  createNewSession: () => Promise<Session>;
  deleteSession: (id: string) => Promise<boolean>;
  switchSession: (sessionId: string) => void;
}

export function useStudioCopilot({
  takeId,
  projectId,
  currentTimeMs,
  mode = 'edit',
  sessionId: initialSessionId,
  onSessionsChanged,
}: UseStudioCopilotOptions): UseStudioCopilotReturn {
  const ipcInvoke = useIpcInvoke();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState(
    initialSessionId || `studio-${takeId}-${Date.now()}`,
  );

  // Load all sessions for this take on mount and when take changes
  useEffect(() => {
    const loadSessions = async () => {
      try {
        const allSessions = await ipcInvoke<Session[]>('sessions:list', {
          projectId,
        });
        // Filter to only studio copilot sessions for this take
        const studioCopilotSessions = allSessions.filter(
          (s) => s.title?.startsWith(`Studio Copilot - ${takeId}`) || false,
        );
        setSessions(studioCopilotSessions);
        onSessionsChanged?.(studioCopilotSessions);

        // If we don't have any sessions yet, we'll auto-create on first use
        if (studioCopilotSessions.length === 0 && !initialSessionId) {
          // Don't auto-create yet - let the user choose when to start
          setCurrentSessionId(`studio-${takeId}-${Date.now()}`);
        }
      } catch (err) {
        console.error('Failed to load studio copilot sessions:', err);
      }
    };
    loadSessions();
  }, [takeId, projectId, ipcInvoke, onSessionsChanged, initialSessionId]);

  const agent = useAgentChat({
    sessionId: currentSessionId,
    transport: STUDIO_COPILOT_TRANSPORT,
    context: {
      takeId,
      projectId,
      currentTimeMs,
      mode,
    },
    persist: true,
    hydrate: true,
  });

  const { plan, clearPlan } = useIpcPlan('studio-copilot:plan-event', agent.messages);

  const createNewSession = async (): Promise<Session> => {
    try {
      const timestamp = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const session = await ipcInvoke<Session>('sessions:create', {
        title: `Studio Copilot - ${takeId} (${timestamp})`,
        projectId: projectId || null,
      });
      setCurrentSessionId(session.id);
      setSessions((prev) => [session, ...prev]);
      return session;
    } catch (err) {
      console.error('Failed to create studio copilot session:', err);
      throw err;
    }
  };

  const deleteSession = async (id: string): Promise<boolean> => {
    try {
      const removed = await ipcInvoke<boolean>('sessions:delete', { id });
      if (removed) {
        setSessions((prev) => prev.filter((s) => s.id !== id));
        // If deleted session was current, switch to the first remaining or create new
        if (id === currentSessionId) {
          if (sessions.length > 1) {
            const next = sessions.find((s) => s.id !== id);
            if (next) setCurrentSessionId(next.id);
          } else {
            const newSession = await createNewSession();
            setCurrentSessionId(newSession.id);
          }
        }
      }
      return removed;
    } catch (err) {
      console.error('Failed to delete studio copilot session:', err);
      throw err;
    }
  };

  return {
    ...agent,
    plan,
    clearPlan,
    currentSessionId,
    sessions,
    createNewSession,
    deleteSession,
    switchSession: (sessionId: string) => {
      setCurrentSessionId(sessionId);
    },
  };
}
