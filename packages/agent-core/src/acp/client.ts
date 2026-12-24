/**
 * lib/acp/client.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * A small, transport-agnostic ACP client.
 *
 * Lifecycle: `start(cwd)` performs `initialize` + `session/new`, then every
 * `prompt(text)` is one turn. Updates stream through `onEvent` while the turn
 * promise resolves at the agent's stop reason, so callers can await a turn or
 * render it live.
 *
 * Permissions are never auto-approved: each `session/request_permission` is
 * surfaced as an `AcpEvent` and the JSON-RPC request stays open until
 * `respondToPermission` is called.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { randomUUID } from 'node:crypto';
import * as acp from '@agentclientprotocol/sdk';
import { normalizeSessionUpdate } from './normalize';
import type { AcpEvent, AcpClientStatus, AcpPermissionRequest } from '@qeda/ipc-contracts';
import type { AcpTransport, AcpTransportConnection } from './transport';

interface PendingPermission {
  options: acp.PermissionOption[];
  resolve: (response: acp.RequestPermissionResponse) => void;
}

export interface AcpClientOptions {
  transport: AcpTransport;
  onEvent: (event: AcpEvent) => void;
  clientName?: string;
  clientVersion?: string;
  /** How long `initialize` + `session/new` may take before failing. */
  startupTimeoutMs?: number;
}

export class AcpClient {
  status: AcpClientStatus = 'idle';
  sessionId: string | null = null;

  private readonly transport: AcpTransport;
  private readonly onEvent: (event: AcpEvent) => void;
  private readonly clientName: string;
  private readonly clientVersion: string;
  private readonly startupTimeoutMs: number;

  private connection: acp.ClientConnection | null = null;
  private transportConnection: AcpTransportConnection | null = null;
  private activeSession: acp.ActiveSession | null = null;
  private readonly pendingPermissions = new Map<string, PendingPermission>();
  private turnRunning = false;
  private stopRequested = false;

  constructor(options: AcpClientOptions) {
    this.transport = options.transport;
    this.onEvent = options.onEvent;
    this.clientName = options.clientName ?? 'Qeda';
    this.clientVersion = options.clientVersion ?? '0.0.0';
    this.startupTimeoutMs = options.startupTimeoutMs ?? 30_000;
  }

  /** The launch command this client was given, for diagnostics. */
  get transportLabel(): string {
    return this.transport.label;
  }

  async start(cwd: string): Promise<string> {
    if (this.connection) {
      throw new Error('This ACP client is already connected to an agent.');
    }
    this.status = 'starting';
    this.emit({ type: 'status', status: 'starting' });

    let connection: AcpTransportConnection;
    try {
      connection = await this.transport.open();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.fail(new Error(`Could not start the ACP agent: ${message}`));
      throw new Error(`Could not start the ACP agent: ${message}`, {
        cause: error,
      });
    }
    this.transportConnection = connection;

    // A process that dies mid-session is an error, but a process we asked to
    // stop (or that exits after a clean shutdown) is not.
    void connection.exited.then(({ code, signal }) => {
      if (this.stopRequested) return;
      this.fail(
        new Error(
          `The ACP agent exited ${
            signal ? `with signal ${signal}` : `with code ${code ?? 'unknown'}`
          }.`,
        ),
      );
      return undefined;
    });

    const stream = acp.ndJsonStream(connection.input, connection.output);
    const app = acp
      .client({ name: this.clientName })
      .onNotification(acp.methods.client.session.update, ({ params }) => {
        if (this.sessionId && params.sessionId !== this.sessionId) return;
        for (const event of normalizeSessionUpdate(params.update)) {
          this.emit(event);
        }
      })
      .onRequest(
        acp.methods.client.session.requestPermission,
        ({ params, requestId }) => this.handlePermission(params, requestId),
      );

    const connectionHandle = app.connect(stream);
    this.connection = connectionHandle;

    void connectionHandle.closed.then(() => {
      if (!this.stopRequested && this.status !== 'error') {
        this.fail(new Error('The ACP agent closed the connection.'));
      }
      return undefined;
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const started = await Promise.race([
        (async () => {
          await connectionHandle.agent.request(acp.methods.agent.initialize, {
            protocolVersion: acp.PROTOCOL_VERSION,
            clientInfo: {
              name: this.clientName,
              version: this.clientVersion,
            },
            clientCapabilities: { plan: {} },
          });
          return connectionHandle.agent.buildSession(cwd).start();
        })(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error('The ACP agent did not finish startup in time.'));
          }, this.startupTimeoutMs);
          timer.unref?.();
        }),
      ]);

      this.activeSession = started;
      this.sessionId = started.sessionId;
      this.status = 'ready';
      this.emit({ type: 'status', status: 'ready' });
      void this.drain(started);
      return started.sessionId;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      connectionHandle.close();
      connection.close();
      this.fail(new Error(message));
      throw error instanceof Error ? error : new Error(message);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Send one prompt and resolve when the agent stops the turn. */
  async prompt(text: string): Promise<acp.PromptResponse> {
    const active = this.activeSession;
    if (!active || !this.connection) {
      throw new Error('Start the ACP agent before sending a prompt.');
    }
    const value = text.trim();
    if (!value) throw new Error('Write a prompt before sending.');
    if (this.turnRunning) {
      throw new Error('The ACP agent is already processing a prompt.');
    }

    this.turnRunning = true;
    this.status = 'running';
    this.emit({ type: 'status', status: 'running' });
    try {
      const result = await Promise.race([
        active.prompt(value).then(
          (response) => ({ kind: 'response' as const, response }),
          (error: unknown) => ({ kind: 'failure' as const, error }),
        ),
        this.connection.closed.then(() => ({ kind: 'closed' as const })),
      ]);

      if (result.kind === 'failure') throw result.error;
      if (result.kind === 'closed') {
        throw new Error('The ACP agent closed its connection during the turn.');
      }

      this.status = 'ready';
      this.emit({
        type: 'status',
        status: 'ready',
        message: `Turn finished: ${result.response.stopReason}.`,
      });
      return result.response;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.fail(new Error(message));
      throw error instanceof Error ? error : new Error(message);
    } finally {
      this.turnRunning = false;
      this.cancelPendingPermissions();
    }
  }

  /** Ask the agent to cancel the in-flight turn. */
  async cancel(): Promise<void> {
    if (!this.connection) return;
    this.cancelPendingPermissions();
    if (this.sessionId) {
      await this.connection.agent.notify(acp.methods.agent.session.cancel, {
        sessionId: this.sessionId,
      });
    }
  }

  /**
   * Resolve one held permission request.
   *
   * Without an `optionId` the request is cancelled, which is what the agent
   * treats as "the user declined" for a rejected action.
   */
  respondToPermission(requestId: string, optionId?: string): void {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) {
      throw new Error('This ACP permission request is no longer active.');
    }

    if (!optionId) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
      this.pendingPermissions.delete(requestId);
      this.emit({
        type: 'permission-resolved',
        requestId,
        decision: 'cancelled',
      });
      return;
    }

    if (!pending.options.some((option) => option.optionId === optionId)) {
      throw new Error('The selected permission option is invalid.');
    }

    pending.resolve({ outcome: { outcome: 'selected', optionId } });
    this.pendingPermissions.delete(requestId);
    this.emit({
      type: 'permission-resolved',
      requestId,
      decision: 'selected',
    });
  }

  async stop(): Promise<void> {
    this.stopRequested = true;
    this.cancelPendingPermissions();
    try {
      this.activeSession?.dispose();
    } catch {
      // Disposal only detaches update routing; a failure here is not fatal.
    }
    this.activeSession = null;
    try {
      this.connection?.close();
    } catch {
      // Already closed.
    }
    this.connection = null;
    this.transportConnection?.close();
    this.transportConnection = null;
    this.status = 'stopped';
    this.emit({ type: 'status', status: 'stopped' });
  }

  private handlePermission(
    params: acp.RequestPermissionRequest,
    requestId: string | number | null,
  ): Promise<acp.RequestPermissionResponse> {
    return new Promise<acp.RequestPermissionResponse>((resolve) => {
      const id = String(requestId ?? randomUUID());
      this.pendingPermissions.set(id, { options: params.options, resolve });
      const request: AcpPermissionRequest = {
        id,
        title: params.toolCall.title ?? 'Agent action',
        toolCallId: params.toolCall.toolCallId ?? null,
        kind: params.toolCall.kind ?? null,
        locations: (params.toolCall.locations ?? []).map(
          (location) => location.path,
        ),
        options: params.options,
      };
      this.emit({ type: 'permission', request });
    });
  }

  private cancelPendingPermissions(): void {
    for (const [requestId, pending] of this.pendingPermissions) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
      this.emit({
        type: 'permission-resolved',
        requestId,
        decision: 'cancelled',
      });
    }
    this.pendingPermissions.clear();
  }

  private async drain(active: acp.ActiveSession): Promise<void> {
    try {
      while (!this.stopRequested && this.activeSession === active) {
        const message = await active.nextUpdate();
        // `stop` is also resolved by `prompt()`, so it carries nothing new.
        if (message.kind === 'stop') continue;
        for (const event of normalizeSessionUpdate(message.update)) {
          this.emit(event);
        }
      }
    } catch (error) {
      if (this.stopRequested || this.status === 'error') return;
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private fail(error: Error): void {
    if (this.status === 'error' || this.status === 'stopped') return;
    this.status = 'error';
    this.cancelPendingPermissions();
    this.emit({ type: 'error', message: error.message });
    this.emit({ type: 'status', status: 'error', message: error.message });
    try {
      this.connection?.close(error);
    } catch {
      // The connection may already be closed by the transport.
    }
    this.transportConnection?.close();
  }

  private emit(event: AcpEvent): void {
    this.onEvent(event);
  }
}
