/**
 * hooks/use-builder-session.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Owns the renderer-side Builder session lifecycle: workspace selection, event
 * subscription, re-attach, prompt submission, abort, and explicit
 * form/permission responses.
 *
 * Re-attach is the reason this hook does not stop the session on unmount: a
 * coding turn keeps running in the main process when the user navigates away,
 * and `builder:session-state` replays the buffered feed when they come back.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BuilderFormReply,
  BuilderSessionEvent,
  BuilderSessionStart,
  BuilderSessionState,
  BuilderSessionSummary,
  BuilderWorkspace,
} from '@/main/ipc/channels';
import type { BuilderPermissionDecision } from '@/lib/builder/interactions';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useBuilderSession() {
  const [session, setSession] = useState<BuilderSessionSummary | null>(null);
  const [workspace, setWorkspace] = useState<BuilderWorkspace | null>(null);
  const [events, setEvents] = useState<BuilderSessionEvent[]>([]);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingResponse, setPendingResponse] = useState<string | null>(null);

  const mergeEvents = useCallback(
    (incoming: BuilderSessionEvent[]) => {
      if (incoming.length === 0) return;
      setEvents((current) => {
        const seen = new Set(current.map((event) => event.eventId));
        // Filter by session ID so events from other sessions don't pollute the
        // active session's feed. When there's no session yet (first load),
        // accept all events so the initial re-attach still works.
        const currentSessionId = session?.id ?? null;
        const additions = incoming.filter((event) => {
          if (seen.has(event.eventId)) return false;
          if (currentSessionId && event.sessionId !== currentSessionId) return false;
          return true;
        });
        if (additions.length === 0) return current;
        return [...current, ...additions].slice(-1000);
      });
    },
    [session],
  );

  const reattach = useCallback(async () => {
    try {
      const state = await window.electron.ipc.invoke<BuilderSessionState>(
        'builder:session-state',
      );
      setSession(state.session);
      setWorkspace(state.workspace);
      setEvents([]);
      mergeEvents(state.events);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setRestoring(false);
    }
  }, [mergeEvents]);

  useEffect(() => {
    const unsubscribeEvent = window.electron.ipc.on(
      'builder:session-event',
      (event) => {
        mergeEvents([event as BuilderSessionEvent]);
      },
    );
    // When the focused session changes (via the switcher), re-fetch the
    // session state so the hook reflects the new target.
    const unsubscribeChanged = window.electron.ipc.on(
      'builder:sessions:changed',
      () => {
        void reattach();
      },
    );
    // Re-attach to whatever the main process still has buffered.
    void reattach();
    return () => {
      unsubscribeEvent();
      unsubscribeChanged();
    };
  }, [mergeEvents, reattach]);

  const createSession = useCallback(
    async (
      directory: string,
      options?: {
        runInSandbox?: boolean;
        remoteUrl?: string;
        /** ACP agent chosen for this session. */
        agentId?: string;
      },
    ): Promise<BuilderSessionStart | null> => {
      setCreating(true);
      setError(null);
      try {
        const started = await window.electron.ipc.invoke<BuilderSessionStart>(
          'builder:session-create',
          {
            directory,
            runInSandbox: options?.runInSandbox,
            remoteUrl: options?.remoteUrl,
            agentId: options?.agentId,
          },
        );
        setSession(started.session);
        setWorkspace(started.workspace);
        setEvents([]);
        return started;
      } catch (cause) {
        setError(messageOf(cause));
        return null;
      } finally {
        setCreating(false);
      }
    },
    [],
  );

  /**
   * Open the OS directory picker, then bind a session to the chosen folder.
   *
   * `defaultPath` is a convenience only: when the caller has an active project
   * it pre-opens the picker at that project's `repo_path`, so the folder the
   * user confirms is usually the right one. It is never bound on its own — the
   * directory still has to come back from the picker and pass the git check in
   * `main/builder/workspace.ts`, which is the whole point of the confirmation.
   *
   * The argument is type-guarded rather than trusted: this callback doubles as
   * an `onClick` handler in the Builder chrome, which would otherwise hand it a
   * React synthetic event instead of a path.
   */
  const chooseWorkspace = useCallback(
    async (
      defaultPath?: string,
      options?: { runInSandbox?: boolean; agentId?: string },
    ) => {
      setError(null);
      const initialPath =
        typeof defaultPath === 'string' && defaultPath.trim()
          ? defaultPath
          : undefined;
      try {
        const payload: { title: string; defaultPath?: string } = {
          title: 'Choose a project folder',
        };
        if (initialPath) payload.defaultPath = initialPath;
        const directory = await window.electron.ipc.invoke<string | null>(
          'dialog:open-directory',
          payload,
        );
        if (!directory) return null;
        return await createSession(directory, options);
      } catch (cause) {
        setError(messageOf(cause));
        return null;
      }
    },
    [createSession],
  );

  /**
   * Disconnect: release the live session without deleting its worktree or
   * persisted context. `builder:session-state` re-attaches it on the next
   * visit, so this is the safe alternative to Discard.
   */
  const detachSession = useCallback(async (): Promise<boolean> => {
    setError(null);
    try {
      await window.electron.ipc.invoke('builder:session-detach');
      setSession(null);
      setWorkspace(null);
      setEvents([]);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    }
  }, []);

  /** Discard: stop the session and delete its isolated worktree. */
  const stopSession = useCallback(async () => {
    try {
      await window.electron.ipc.invoke('builder:session-stop');
      setSession(null);
      setWorkspace(null);
      setEvents([]);
      setError(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);

  const sendPrompt = useCallback(async (text: string): Promise<boolean> => {
    const trimmed = text.trim();
    if (!trimmed) return false;
    setSending(true);
    setError(null);
    try {
      await window.electron.ipc.invoke('builder:prompt', { text: trimmed });
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setSending(false);
    }
  }, []);

  const abort = useCallback(async () => {
    setError(null);
    try {
      await window.electron.ipc.invoke('builder:abort');
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);

  const replyPermission = useCallback(
    async (requestId: string, decision: BuilderPermissionDecision) => {
      setPendingResponse(requestId);
      setError(null);
      try {
        await window.electron.ipc.invoke('builder:permission-reply', {
          requestId,
          decision,
        });
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        setPendingResponse(null);
      }
    },
    [],
  );

  const replyForm = useCallback(async (reply: BuilderFormReply) => {
    setPendingResponse(reply.formId);
    setError(null);
    try {
      await window.electron.ipc.invoke('builder:form-reply', reply);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setPendingResponse(null);
    }
  }, []);

  // The run state is read from the authoritative status events, with `sending`
  // covering the brief window between submit and the first status arrives.
  const running = useMemo(() => {
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (event.type === 'status') {
        return (
          sending || event.status === 'running' || event.status === 'retrying'
        );
      }
    }
    return sending;
  }, [events, sending]);

  return {
    session,
    workspace,
    events,
    creating,
    restoring,
    sending,
    running,
    error,
    pendingResponse,
    chooseWorkspace,
    createSession,
    detachSession,
    stopSession,
    sendPrompt,
    abort,
    replyPermission,
    replyForm,
  };
}
