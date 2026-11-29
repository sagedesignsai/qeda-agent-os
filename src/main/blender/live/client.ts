/**
 * main/blender/live/client.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Minimal TCP client for the MCP-for-Blender addon.
 *
 * The addon speaks unframed JSON over a local socket: one command in, one JSON
 * response out. Commands execute on Blender's main thread, so requests are
 * strictly serialized. This is the same protocol the Python MCP server wraps;
 * talking to it directly removes a second process from the interactive path.
 */

import net from 'node:net';

export interface AddonSuccess<T> {
  status: 'success';
  result: T;
}

export interface AddonError {
  status: 'error';
  message: string;
  result?: unknown;
}

export type AddonResponse<T> = AddonSuccess<T> | AddonError;

export interface BlenderLiveClientOptions {
  host?: string;
  port?: number;
  /** Per-command timeout. Long exports override this per call. */
  timeoutMs?: number;
}

export class BlenderLiveClient {
  private socket: net.Socket | null = null;
  private buffer = '';
  private pending:
    | {
        resolve: (value: unknown) => void;
        reject: (error: Error) => void;
        timer: NodeJS.Timeout;
        label: string;
      }
    | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private connecting: Promise<void> | null = null;
  private host: string;
  private port: number;
  private timeoutMs: number;

  constructor(options: BlenderLiveClientOptions = {}) {
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 9876;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  get target(): { host: string; port: number } {
    return { host: this.host, port: this.port };
  }

  isConnected(): boolean {
    return Boolean(this.socket && !this.socket.destroyed && this.socket.readyState === 'open');
  }

  async connect(): Promise<void> {
    if (this.isConnected()) return;
    if (this.connecting) return this.connecting;
    this.connecting = new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({
        host: this.host,
        port: this.port,
      });
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 10_000);

      const onError = (error: Error) => {
        cleanup();
        socket.destroy();
        this.socket = null;
        reject(
          new Error(
            `Cannot reach Blender at ${this.host}:${this.port}. Start Blender with the MCP for Blender add-on running. (${error.message})`,
          ),
        );
      };
      const onConnect = () => {
        cleanup();
        this.socket = socket;
        this.buffer = '';
        resolve();
      };
      const onClose = () => {
        if (this.socket === socket) this.socket = null;
      };
      const onData = (chunk: Buffer) => this.onData(chunk);
      const cleanup = () => {
        socket.off('error', onError);
        socket.off('connect', onConnect);
      };

      socket.once('error', onError);
      socket.once('connect', onConnect);
      socket.on('close', onClose);
      socket.on('data', onData);
    }).finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private onData(chunk: Buffer): void {
    if (!this.pending) {
      // A response without a request means the socket was reused by another
      // client or the addon emitted unsolicited output. Drop it rather than
      // feeding it to the next command.
      this.buffer = '';
      return;
    }
    this.buffer += chunk.toString('utf8');
    if (this.buffer.length > 16 * 1024 * 1024) {
      this.failPending(new Error('Blender response exceeded 16 MB.'));
      return;
    }
    try {
      const parsed = JSON.parse(this.buffer) as AddonResponse<unknown>;
      this.buffer = '';
      const pending = this.pending;
      this.pending = null;
      if (!pending) return;
      clearTimeout(pending.timer);
      if (parsed.status === 'error') {
        pending.reject(new Error(parsed.message || `Blender command ${pending.label} failed.`));
        return;
      }
      pending.resolve(parsed.result);
    } catch {
      // Incomplete JSON; wait for the next chunk.
    }
  }

  private failPending(error: Error): void {
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
  }

  private async performRequest<T>(
    type: string,
    params: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<T> {
    await this.connect();
    if (!this.socket) throw new Error('Blender is not connected.');

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.failPending(
          new Error(
            `Blender command "${type}" timed out after ${Math.round(timeoutMs / 1000)}s.`,
          ),
        );
        // A timed-out command may still be running on Blender's main thread.
        // Drop the socket so the next request cannot read its stale response.
        this.socket?.destroy();
        this.socket = null;
      }, timeoutMs);

      this.pending = {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
        label: type,
      };

      try {
        this.socket!.write(JSON.stringify({ type, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending = null;
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** Send one command, waiting for the previous one to finish. */
  request<T>(
    type: string,
    params: Record<string, unknown> = {},
    timeoutMs = this.timeoutMs,
  ): Promise<T> {
    const run = this.tail.then(
      () => this.performRequest<T>(type, params, timeoutMs),
      () => this.performRequest<T>(type, params, timeoutMs),
    );
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async ping(): Promise<void> {
    await this.request<{ pong: boolean }>('ping', {}, 5_000);
  }

  close(): void {
    this.failPending(new Error('Blender connection closed.'));
    this.socket?.destroy();
    this.socket = null;
    this.buffer = '';
  }
}