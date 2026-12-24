/**
 * lib/builder/session.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Renderer-safe Builder session summaries and normalized live activity events.
 * OpenCode client payloads are translated into these shapes in the main process.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type {
  BuilderFormRequest,
  BuilderPermissionRequest,
} from './interactions';
import type { BuilderWorkspace } from './workspace';
import type { AgentPlan, PlanItemStatus } from '../agent-plan.js';

export interface BuilderSessionSummary {
  id: string;
  title: string;
  createdAt: number;
  /** ACP agent profile id this session runs, when it is ACP-backed. */
  acpAgent?: string | null;
}

/** A created session together with the workspace it is bound to. */
export interface BuilderSessionStart {
  session: BuilderSessionSummary;
  workspace: BuilderWorkspace;
}

/**
 * Snapshot the renderer needs to re-attach after a route change or reload.
 * `events` is the main process's buffered feed for the active session, so the
 * activity surfaces can be rebuilt without replaying the OpenCode turn.
 */
export interface BuilderSessionState {
  session: BuilderSessionSummary | null;
  workspace: BuilderWorkspace | null;
  events: BuilderSessionEvent[];
}

interface BuilderSessionEventBase {
  sessionId: string;
  eventId: string;
  createdAt: number;
}

export type BuilderSessionEvent =
  /**
   * The user's own prompt, echoed into the feed so a re-attached renderer can
   * rebuild the conversation from the buffered events alone (OpenCode's event
   * stream only carries assistant output and tool activity).
   */
  | (BuilderSessionEventBase & {
      type: 'user-prompt';
      text: string;
    })
  | (BuilderSessionEventBase & {
      type: 'text-delta';
      messageId: string;
      delta: string;
    })
  | (BuilderSessionEventBase & {
      type: 'tool-started';
      callId: string;
      name: string;
      input: unknown;
    })
  | (BuilderSessionEventBase & {
      type: 'tool-input';
      callId: string;
      input: unknown;
    })
  | (BuilderSessionEventBase & {
      type: 'tool-progress';
      callId: string;
      metadata: Record<string, unknown>;
    })
  | (BuilderSessionEventBase & {
      type: 'tool-completed';
      callId: string;
      output: string;
    })
  | (BuilderSessionEventBase & {
      type: 'tool-failed';
      callId: string;
      error: string;
    })
  /**
   * A chunk of live shell output, already coalesced by the engine. `callId`
   * groups chunks under the tool call (and therefore the command) that produced
   * them, so the console can show a block per command while it is still running.
   */
  | (BuilderSessionEventBase & {
      type: 'console-output';
      callId: string;
      stream: 'stdout' | 'stderr';
      text: string;
    })
  | (BuilderSessionEventBase & {
      type: 'permission';
      request: BuilderPermissionRequest;
    })
  | (BuilderSessionEventBase & {
      type: 'form';
      form: BuilderFormRequest;
    })
  | (BuilderSessionEventBase & {
      type: 'interaction-resolved';
      interactionId: string;
      interactionType: 'form' | 'permission';
    })
  | (BuilderSessionEventBase & {
      type: 'status';
      status: 'running' | 'idle' | 'interrupted' | 'retrying' | 'failed';
      message?: string;
    })
  | (BuilderSessionEventBase & {
      type: 'file-changed';
      path: string;
    })
  | (BuilderSessionEventBase & {
      type: 'error';
      message: string;
    })
  /** The agent committed to a plan. Replaces any prior plan (version increments). */
  | (BuilderSessionEventBase & {
      type: 'plan-created';
      plan: AgentPlan;
    })
  /** The agent updated the status of a single plan item. */
  | (BuilderSessionEventBase & {
      type: 'plan-item-updated';
      itemId: string;
      status: PlanItemStatus;
    });

export interface BuilderFormReply {
  formId: string;
  answer?: Record<string, string | number | boolean | string[]>;
  cancel?: boolean;
}

/** A row from the session history table, returned by `builder:sessions:list`. */
export interface BuilderSessionHistoryEntry {
  id: string;
  opencode_session_id: string;
  title: string;
  repo_directory: string;
  worktree_path: string | null;
  workspace_name: string;
  branch: string | null;
  engine: 'local' | 'opencode' | 'opencode-sandbox' | 'acp';
  status: 'active' | 'detached' | 'discarded' | 'orphaned';
  created_at: number;
  ended_at: number | null;
}

/** An entry from the worktree scan, returned by `builder:worktrees:list`. */
export interface BuilderWorktreeEntry {
  path: string;
  sessionId: string | null;
  repoDirectory: string | null;
  sizeBytes: number;
  ageMs: number;
  orphaned: boolean;
}

/** Summary of an active session, returned by `builder:sessions:active-list`. */
export interface BuilderActiveSessionSummary {
  id: string;
  title: string;
  repoDirectory: string;
  branch: string | null;
  running: boolean;
  isFocused: boolean;
}
