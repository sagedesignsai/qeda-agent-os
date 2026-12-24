/**
 * hooks/use-model-builder.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * React hook binding the Model Builder Agent to IPC streaming channels.
 *
 * Runs turns over `model-builder:*` channels with the ephemeral document
 * context. The DOCUMENT is still ephemeral (the dialog owns it and decides
 * whether to import it into the project), but the CONVERSATION is persisted:
 * a stable per-project + mode session id means reopening the dialog — or
 * restarting the app — resumes the same thread.
 *
 * `sessions:save-messages` inserts rows that reference `sessions(id)`, so the
 * session row must exist before the first turn persists; `sessions:ensure` is
 * idempotent and cheap.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useMemo } from 'react';

import {
  useAgentChat,
  type AgentTransport,
  type UseAgentChatReturn,
} from '@qeda/copilot-ui';
import { useIpcPlan } from '@qeda/copilot-ui';
import type { AgentPlan } from '@qeda/ipc-contracts';
import type { MotionDocument } from '../../lib/motion/types';
import type { BuilderReference } from '@qeda/ipc-contracts';
import {
  DEFAULT_BUILDER_MODE,
  getBuilderMode,
  modelBuilderSessionId,
  type BuilderModeId,
} from '@qeda/ipc-contracts';

const MODEL_BUILDER_TRANSPORT: AgentTransport = {
  invokeChannel: 'model-builder:chat',
  chunkChannel: 'model-builder:stream-chunk',
  doneChannel: 'model-builder:stream-done',
  errorChannel: 'model-builder:stream-error',
  fallbackChannel: 'model-builder:stream-fallback',
};

export interface UseModelBuilderOptions {
  /** The ephemeral Motion document for the agent to operate on. */
  document: MotionDocument;
  /** Real project the dialog was opened from, for GLB asset staging. */
  projectId?: string;
  /** Workflow mode; defaults to hard-surface for legacy callers. */
  mode?: BuilderModeId;
  /** Architect reference images attached in this session. */
  references?: BuilderReference[];
}

export interface UseModelBuilderReturn extends UseAgentChatReturn {
  plan: AgentPlan | null;
  clearPlan: () => void;
  /** Persisted session the transcript lives in. */
  sessionId: string;
  /** Stable id Motion uses to update the imported package in place. */
  builderPackageId: string;
}

export { modelBuilderSessionId } from '@qeda/ipc-contracts';

/** One persisted thread per project + mode; hard-surface keeps the legacy id. */
export function builderPackageIdForSession(
  projectId: string | undefined,
  mode: BuilderModeId,
): string {
  return `builder-package:${projectId ?? 'scratch'}:${mode}`;
}

export function useModelBuilder({
  document,
  projectId,
  mode = DEFAULT_BUILDER_MODE,
  references,
}: UseModelBuilderOptions): UseModelBuilderReturn {
  const sessionId = modelBuilderSessionId(projectId, mode);
  const definition = getBuilderMode(mode);
  const builderPackageId = useMemo(
    () => builderPackageIdForSession(projectId, mode),
    [projectId, mode],
  );

  useEffect(() => {
    // Idempotent: a persisted session's row already exists, and the message
    // table's foreign key makes the row mandatory for the first save.
    window.electron?.ipc
      ?.invoke('sessions:ensure', {
        id: sessionId,
        title: `Model Builder · ${definition.label}`,
        projectId: projectId ?? null,
      })
      ?.catch(() => {
        // Persistence is best-effort — never block the dialog on it.
      });
  }, [sessionId, projectId, definition.label]);

  const agent = useAgentChat({
    sessionId,
    transport: MODEL_BUILDER_TRANSPORT,
    context: {
      document,
      projectId,
      mode,
      builderPackageId,
      references,
    },
    persist: true,
    hydrate: true,
  });

  const { plan, clearPlan } = useIpcPlan(
    'model-builder:plan-event',
    agent.messages,
  );

  return { ...agent, plan, clearPlan, sessionId, builderPackageId };
}