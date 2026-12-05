/**
 * lib/acp/types.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Public shapes for Qeda's Agent Client Protocol client.
 *
 * This module is deliberately free of Electron, settings, and database
 * imports so the client can be published or reused outside Qeda. The client
 * speaks ACP to an agent process and reports a small, normalized event
 * vocabulary; callers (the Terminal tab, the Builder engine adapter) translate
 * those events into their own UI contracts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { PermissionOption } from '@agentclientprotocol/sdk';

/** Stable ids for the agents that ship a launch profile. */
export type BuiltInAcpAgentId = 'opencode' | 'cline' | 'kiro' | 'gemini';

/** Id of the user-supplied executable profile. */
export const CUSTOM_ACP_AGENT_ID = 'custom';

/**
 * Everything needed to launch one coding agent.
 *
 * `executable` is a name resolved against PATH or an absolute path. `args`
 * are passed through untouched so a vendor can change its ACP flag without a
 * Qeda release.
 */
export interface AcpAgentProfile {
  id: string;
  label: string;
  executable: string;
  args: string[];
  /** Documentation for the agent's ACP mode, surfaced in Settings. */
  docsUrl?: string;
}

/** A profile plus the result of resolving its executable on this machine. */
export interface AcpAgentAvailability extends AcpAgentProfile {
  resolvedPath: string | null;
}

export type AcpClientStatus =
  'idle' | 'starting' | 'ready' | 'running' | 'error' | 'stopped';

export interface AcpPlanEntry {
  id: string;
  title: string;
  status: 'pending' | 'in-progress' | 'done';
  priority: 'high' | 'medium' | 'low';
}

/** A permission request forwarded from the agent, already de-duplicated. */
export interface AcpPermissionRequest {
  id: string;
  title: string;
  toolCallId: string | null;
  kind: string | null;
  /** Absolute paths the tool intends to touch, when the agent says so. */
  locations: string[];
  options: PermissionOption[];
}

/**
 * The normalized ACP event feed.
 *
 * `tool-*` events mirror the Builder activity contract on purpose: both
 * consumers already know how to render a tool call, so the protocol's
 * `tool_call` / `tool_call_update` pair is collapsed here rather than twice.
 */
export type AcpEvent =
  | { type: 'status'; status: AcpClientStatus; message?: string }
  | { type: 'text-delta'; messageId: string; delta: string }
  | { type: 'thought-delta'; delta: string }
  | {
      type: 'tool-started';
      callId: string;
      name: string;
      title: string;
      kind: string | null;
      input: unknown;
    }
  | { type: 'tool-input'; callId: string; input: unknown }
  | { type: 'tool-progress'; callId: string; title?: string }
  | { type: 'tool-completed'; callId: string; output: string }
  | { type: 'tool-failed'; callId: string; error: string }
  | { type: 'file-changed'; path: string }
  | { type: 'plan'; entries: AcpPlanEntry[] }
  | { type: 'permission'; request: AcpPermissionRequest }
  | {
      type: 'permission-resolved';
      requestId: string;
      decision: 'selected' | 'cancelled';
    }
  | { type: 'log'; text: string }
  | { type: 'error'; message: string };
