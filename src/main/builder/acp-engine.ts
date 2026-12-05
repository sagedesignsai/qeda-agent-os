/**
 * builder/acp-engine.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Builder's ACP engine: one external coding agent, driven over the Agent
 * Client Protocol in an isolated worktree.
 *
 * This is an adapter, not a second protocol implementation. `AcpBuilderSession`
 * owns an `AcpClient` (lib/acp) and translates its normalized events into the
 * `BuilderSessionEvent` contract every Builder surface already renders, so the
 * conversation, activity bar, permission cards, and plan panel work unchanged.
 *
 * WHAT ACP DOES NOT GIVE BUILDER
 * ──────────────────────────────
 * There is no server-side diff/worktree API and no form protocol. Review and
 * Keep/Discard still run through Qeda's local git services, and an agent that
 * wants input asks through its own permission options. The engine reports that
 * honestly instead of pretending the OpenCode-only surfaces exist.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { nanoid } from 'nanoid';
import {
  AcpClient,
  createStdioTransport,
  type AcpAgentProfile,
  type AcpEvent,
  type AcpPermissionRequest,
  type AcpPlanEntry,
} from '../../lib/acp/index';
import type { AgentPlan, PlanItemStatus } from '../../lib/agent-plan';
import type { BuilderPermissionDecision } from '../../lib/builder/interactions';
import type {
  BuilderSessionEvent,
  BuilderSessionSummary,
} from '../../lib/builder/session';
import type { BuilderWorkspace } from '../../lib/builder/workspace';

export interface AcpBuilderSessionOptions {
  /** Source repository metadata (directory/branch/dirty). */
  workspace: BuilderWorkspace;
  /** The isolated worktree the agent runs in. */
  worktreePath: string;
  agent: AcpAgentProfile;
  /** Agent id recorded on the session; defaults to the profile id. */
  agentId?: string;
  env: NodeJS.ProcessEnv;
  onEvent: (event: BuilderSessionEvent) => void;
  clientVersion?: string;
  /** Reuse a restored session identity so buffered events stay in one feed. */
  summary?: BuilderSessionSummary;
}

const PERMISSION_OPTION_ORDER: Record<
  BuilderPermissionDecision,
  Array<'allow_once' | 'allow_always' | 'reject_once' | 'reject_always'>
> = {
  once: ['allow_once', 'allow_always'],
  always: ['allow_always', 'allow_once'],
  reject: ['reject_once', 'reject_always'],
};

export class AcpBuilderSession {
  readonly summary: BuilderSessionSummary;
  readonly workspace: BuilderWorkspace;
  readonly agent: AcpAgentProfile;
  readonly client: AcpClient;

  running = false;

  private readonly onEvent: (event: BuilderSessionEvent) => void;
  private readonly worktreePath: string;
  private readonly pendingOptions = new Map<string, AcpPermissionRequest>();
  private seq = 0;
  private planVersion = 0;
  private failedThisTurn = false;

  constructor(options: AcpBuilderSessionOptions) {
    this.agent = options.agent;
    this.workspace = {
      ...options.workspace,
      worktreePath: options.worktreePath,
    };
    this.onEvent = options.onEvent;
    this.worktreePath = options.worktreePath;
    const summary: BuilderSessionSummary = options.summary ?? {
      id: `acp-${Date.now().toString(36)}-${nanoid(6)}`,
      title: `Builder · ${options.workspace.name} (${options.agent.label})`,
      createdAt: Date.now(),
    };
    this.summary = {
      ...summary,
      acpAgent:
        summary.acpAgent ?? options.agentId ?? options.agent.id,
    };
    this.client = new AcpClient({
      transport: createStdioTransport({
        command: options.agent.executable,
        args: options.agent.args,
        cwd: this.worktreePath,
        env: options.env,
      }),
      onEvent: (event) => this.handle(event),
      clientName: 'Qeda',
      clientVersion: options.clientVersion ?? '0.0.0',
    });
  }

  /** The agent's own session id, for diagnostics and logs. */
  get agentSessionId(): string | null {
    return this.client.sessionId;
  }

  async start(): Promise<void> {
    await this.client.start(this.worktreePath);
    this.emitStatus('idle');
  }

  async prompt(text: string): Promise<void> {
    if (this.running) {
      throw new Error('The ACP agent is already processing a prompt.');
    }
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Write a prompt before sending.');

    this.failedThisTurn = false;
    this.running = true;
    this.emit({ type: 'user-prompt', text: trimmed } as const);
    this.emitStatus('running');

    try {
      await this.client.prompt(trimmed);
      this.running = false;
      this.emitStatus('idle');
    } catch (error) {
      this.running = false;
      const message = error instanceof Error ? error.message : String(error);
      // The client already reported a protocol failure through `error` +
      // `status: failed`; do not post the same failure twice for one turn.
      if (!this.failedThisTurn) {
        this.emit({ type: 'error', message } as const);
        this.emit({ type: 'status', status: 'failed', message } as const);
      }
      throw error instanceof Error ? error : new Error(message);
    }
  }

  async abort(): Promise<void> {
    await this.client.cancel();
    this.running = false;
    this.emitStatus('interrupted');
  }

  /**
   * Map Builder's three decisions onto the agent's advertised options.
   *
   * A rejection with no reject option is sent as a cancellation: that is the
   * ACP-level "the user declined" signal.
   */
  respondToPermission(
    requestId: string,
    decision: BuilderPermissionDecision,
  ): void {
    const request = this.pendingOptions.get(requestId);
    if (!request) {
      throw new Error('This ACP permission request is no longer active.');
    }
    this.pendingOptions.delete(requestId);

    const optionId = PERMISSION_OPTION_ORDER[decision]
      .map((kind) => request.options.find((option) => option.kind === kind))
      .find(Boolean)?.optionId;

    this.client.respondToPermission(requestId, optionId);
  }

  async stop(): Promise<void> {
    this.pendingOptions.clear();
    await this.client.stop();
  }

  private handle(event: AcpEvent): void {
    switch (event.type) {
      case 'text-delta':
        this.emit({
          type: 'text-delta',
          messageId: event.messageId,
          delta: event.delta,
        } as const);
        break;
      case 'tool-started':
        this.emit({
          type: 'tool-started',
          callId: event.callId,
          name: event.name,
          input: event.input,
        } as const);
        break;
      case 'tool-input':
        this.emit({
          type: 'tool-input',
          callId: event.callId,
          input: event.input,
        } as const);
        break;
      case 'tool-progress':
        this.emit({
          type: 'tool-progress',
          callId: event.callId,
          metadata: event.title ? { title: event.title } : {},
        } as const);
        break;
      case 'tool-completed':
        this.emit({
          type: 'tool-completed',
          callId: event.callId,
          output: event.output,
        } as const);
        break;
      case 'tool-failed':
        this.emit({
          type: 'tool-failed',
          callId: event.callId,
          error: event.error,
        } as const);
        break;
      case 'file-changed':
        this.emit({ type: 'file-changed', path: event.path } as const);
        break;
      case 'plan':
        this.planVersion += 1;
        this.emit({
          type: 'plan-created',
          plan: this.toAgentPlan(event.entries),
        } as const);
        break;
      case 'permission':
        this.pendingOptions.set(event.request.id, event.request);
        this.emit({
          type: 'permission',
          request: {
            id: event.request.id,
            sessionID: this.summary.id,
            action: event.request.title,
            resources: event.request.locations,
            message: event.request.kind
              ? `ACP ${event.request.kind} request`
              : undefined,
          },
        } as const);
        break;
      case 'permission-resolved':
        this.pendingOptions.delete(event.requestId);
        this.emit({
          type: 'interaction-resolved',
          interactionId: event.requestId,
          interactionType: 'permission',
        } as const);
        break;
      case 'error':
        this.failedThisTurn = true;
        this.emit({ type: 'error', message: event.message } as const);
        this.emit({
          type: 'status',
          status: 'failed',
          message: event.message,
        } as const);
        break;
      case 'thought-delta':
      case 'status':
      case 'log':
        // Reasoning is not part of the Builder feed; the client owns its own
        // status transitions and the adapter reports turn state explicitly.
        break;
      default:
        break;
    }
  }

  private toAgentPlan(entries: AcpPlanEntry[]): AgentPlan {
    return {
      items: entries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        status: (entry.status === 'done'
          ? 'done'
          : entry.status === 'in-progress'
            ? 'in-progress'
            : 'pending') as PlanItemStatus,
      })),
      createdAt: Date.now(),
      version: this.planVersion,
    };
  }

  private emitStatus(
    status: 'idle' | 'running' | 'interrupted' | 'failed',
    message?: string,
  ): void {
    this.emit({ type: 'status', status, message } as const);
  }

  private emit(
    event:
      | { type: 'user-prompt'; text: string }
      | { type: 'text-delta'; messageId: string; delta: string }
      | { type: 'tool-started'; callId: string; name: string; input: unknown }
      | { type: 'tool-input'; callId: string; input: unknown }
      | {
          type: 'tool-progress';
          callId: string;
          metadata: Record<string, unknown>;
        }
      | { type: 'tool-completed'; callId: string; output: string }
      | { type: 'tool-failed'; callId: string; error: string }
      | { type: 'file-changed'; path: string }
      | { type: 'plan-created'; plan: AgentPlan }
      | {
          type: 'permission';
          request: {
            id: string;
            sessionID: string;
            action: string;
            resources: string[];
            message?: string;
          };
        }
      | {
          type: 'interaction-resolved';
          interactionId: string;
          interactionType: 'permission';
        }
      | {
          type: 'status';
          status: 'idle' | 'running' | 'interrupted' | 'failed';
          message?: string;
        }
      | { type: 'error'; message: string },
  ): void {
    this.onEvent({
      sessionId: this.summary.id,
      eventId: `acp-${Date.now()}-${++this.seq}`,
      createdAt: Date.now(),
      ...event,
    } as BuilderSessionEvent);
  }
}
