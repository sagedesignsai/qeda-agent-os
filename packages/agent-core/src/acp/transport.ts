/**
 * lib/acp/transport.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Transport seam for ACP connections.
 *
 * ACP's supported deployment today is a local agent subprocess speaking
 * newline-delimited JSON-RPC over stdio, which is what `createStdioTransport`
 * provides. The interface exists so a remote HTTP/WebSocket transport can be
 * added once the protocol specifies one — the client never spawns directly.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Readable, Writable } from 'node:stream';

export interface AcpTransportExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface AcpTransportConnection {
  /** Bytes this client writes to the agent. */
  readonly input: WritableStream<Uint8Array>;
  /** Bytes the agent writes back. */
  readonly output: ReadableStream<Uint8Array>;
  /** Resolves once the underlying connection has ended. */
  readonly exited: Promise<AcpTransportExit>;
  /** Ask the transport to end. Idempotent. */
  close(): void;
}

export interface AcpTransport {
  /** Human-readable description used in logs and errors. */
  readonly label: string;
  open(): Promise<AcpTransportConnection>;
}

export interface StdioTransportOptions {
  command: string;
  args?: readonly string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** How long to wait for SIGTERM before escalating to SIGKILL. */
  killGraceMs?: number;
}

/**
 * Spawn the agent with piped stdio and expose it as ACP byte streams.
 *
 * stderr is left to the caller (the client forwards it as `log` events); stdout
 * carries protocol traffic only, which is what the transport specification
 * requires.
 */
export function createStdioTransport(
  options: StdioTransportOptions,
): AcpTransport {
  const { command, args = [], cwd, env = process.env } = options;
  const killGraceMs = options.killGraceMs ?? 2_500;

  return {
    label: [command, ...args].join(' '),
    async open() {
      const child: ChildProcessWithoutNullStreams = spawn(command, [...args], {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });

      const spawnError = new Promise<never>((_resolve, reject) => {
        child.once('error', reject);
      });

      const exited = new Promise<AcpTransportExit>((resolve) => {
        child.once('exit', (code, signal) => {
          resolve({ code, signal });
        });
      });

      // Fail fast when the executable cannot be spawned at all, instead of
      // leaving the ACP handshake to time out.
      await Promise.race([
        spawnError,
        new Promise<void>((resolve) => {
          child.once('spawn', () => resolve());
        }),
      ]);

      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        if (child.exitCode === null && !child.killed) {
          child.kill('SIGTERM');
          const timer = setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL');
          }, killGraceMs);
          timer.unref?.();
        }
      };

      return {
        input: Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
        output: Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        exited,
        close,
      };
    },
  };
}
