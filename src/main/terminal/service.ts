/**
 * main/terminal/service.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Headless terminal primitives, shared by the Terminal feature and the Builder.
 *
 * The Terminal owns two kinds of process work: a one-shot command runner (login
 * environment, project `.env`, cwd probing, timeouts, cancellation) and
 * long-running children (dev servers, watchers). Both used to be private to the
 * Terminal — `ai/terminal-agent.ts` and `builder/preview.ts` each grew their own
 * spawn and process-group teardown. This service is that seam: one place that
 * knows how a command is launched, how output is collected, and how a process
 * *group* is signalled so grandchildren (esbuild, Next workers) do not keep the
 * port.
 *
 * Deliberately free of Electron, the renderer, IPC, and the DB: Terminal's UI
 * concerns (blocks, approval gates, sessions) stay in `terminal-agent.ts`, and
 * the Builder decides how to present results. Only process mechanics live here.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { buildExecutionEnv, getExecutionShell } from '../ai/shell-env.js';

/** How long a killed process group gets before SIGKILL. */
const SIGKILL_AFTER_MS = 3_000;
/** How long SIGINT gets before the group is force-killed. */
const SIGINT_ESCALATION_MS = 2_500;

export interface TerminalCommandResult {
  /** stdout and stderr interleaved in arrival order, as a terminal shows it. */
  output: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  durationMs: number;
  /** Working directory after the command, when the shell could report it. */
  finalCwd?: string;
}

export interface TerminalCommandOptions {
  cwd?: string;
  /**
   * 0 (default) means "no timeout" — long-running commands are then stopped
   * through `stop()`, which is how the Terminal runs user-typed commands.
   */
  timeoutMs?: number;
  /** Stable id for `stop()`. Generated when omitted. */
  id?: string;
  /**
   * Extra environment layered over the login environment and project `.env`.
   * Terminal sessions pass their session id so `export KEY=val` carries over.
   */
  envSessionId?: string;
  env?: Record<string, string>;
  onChunk?: (chunk: string, stream: 'stdout' | 'stderr') => void;
}

export interface TerminalSpawnOptions {
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  envSessionId?: string;
  /** 'pipe' lets the caller feed stdin; 'ignore' is right for dev servers. */
  stdin?: 'pipe' | 'ignore';
  onData?: (chunk: string) => void;
  onExit?: (code: number | null, signal: NodeJS.Signals | null) => void;
  onError?: (error: Error) => void;
}

export interface TerminalExitInfo {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface TerminalProcessHandle {
  readonly id: string;
  readonly pid: number | undefined;
  readonly exited: boolean;
  write(data: string): boolean;
  /** Ctrl+C to the whole group. */
  interrupt(): void;
  /** SIGTERM the group, escalating to SIGKILL after a grace period. */
  kill(): void;
  waitForExit(timeoutMs?: number): Promise<TerminalExitInfo | null>;
}

interface CommandEntry {
  child: ChildProcess;
  envSessionId?: string;
  settled: boolean;
}

interface ProcessEntry extends CommandEntry {
  exitInfo: TerminalExitInfo | null;
  exitPromise: Promise<TerminalExitInfo>;
  resolveExit: (info: TerminalExitInfo) => void;
}

/**
 * Signal a whole process group.
 *
 * Children are spawned `detached` on Unix so `-pid` reaches everything they
 * spawned. Windows has no group signals, so SIGKILL maps to `taskkill /T`.
 */
function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (pid === undefined) {
    try {
      child.kill(signal);
    } catch {
      // Already gone.
    }
    return;
  }

  if (process.platform === 'win32') {
    if (signal === 'SIGKILL') {
      try {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          stdio: 'ignore',
        }).on('error', () => {});
      } catch {
        // taskkill missing; the child may still be gone.
      }
      return;
    }
    try {
      child.kill(signal);
    } catch {
      // Already gone.
    }
    return;
  }

  try {
    process.kill(-pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Already gone.
    }
  }
}

function scheduleForceKill(
  isGone: () => boolean,
  child: ChildProcess,
): NodeJS.Timeout {
  const timer = setTimeout(() => {
    if (!isGone()) signalGroup(child, 'SIGKILL');
  }, SIGKILL_AFTER_MS);
  timer.unref?.();
  return timer;
}

export class TerminalService {
  private readonly commands = new Map<string, CommandEntry>();
  private readonly processes = new Map<string, ProcessEntry>();
  private readonly commandsByScope = new Map<string, Set<string>>();
  private readonly processesByScope = new Map<string, Set<string>>();

  /**
   * Run a command to completion, streaming output as it arrives.
   *
   * Mirrors the Terminal's semantics exactly: the execution shell (not the
   * login shell), the login environment plus project `.env`, a transparent
   * fd-3 probe for the final cwd, and a process-group kill on timeout.
   */
  runCommand(
    command: string,
    options: TerminalCommandOptions = {},
  ): Promise<TerminalCommandResult> {
    const {
      cwd,
      timeoutMs = 0,
      id = `cmd-${randomUUID()}`,
      envSessionId,
      env,
      onChunk,
    } = options;

    return new Promise<TerminalCommandResult>((resolve) => {
      const startedAt = Date.now();
      const isUnix = process.platform !== 'win32';
      const shellBin = getExecutionShell();
      const fullEnv = { ...buildExecutionEnv(envSessionId, cwd), ...env };

      // The braces let a `cd` inside the command affect the probe without
      // swallowing the exit status. fd 3 is a private channel: stdout stays
      // exactly what the command printed.
      const wrappedCommand = isUnix
        ? `__c=0\n{\n${command}\n}\n__c=$?\npwd >&3 2>/dev/null\nexit $__c`
        : command;

      const stdio: Array<'ignore' | 'pipe'> = isUnix
        ? ['ignore', 'pipe', 'pipe', 'pipe']
        : ['ignore', 'pipe', 'pipe'];

      let child: ChildProcess;
      try {
        child = spawn(shellBin, ['-c', wrappedCommand], {
          cwd,
          env: fullEnv,
          stdio,
          detached: isUnix,
        });
      } catch (err) {
        resolve({
          output: err instanceof Error ? err.message : String(err),
          stdout: '',
          stderr: err instanceof Error ? err.message : String(err),
          exitCode: null,
          signal: null,
          timedOut: false,
          durationMs: Date.now() - startedAt,
          finalCwd: cwd,
        });
        return;
      }

      const entry: CommandEntry = { child, envSessionId, settled: false };
      this.commands.set(id, entry);
      if (envSessionId) {
        let ids = this.commandsByScope.get(envSessionId);
        if (!ids) {
          ids = new Set();
          this.commandsByScope.set(envSessionId, ids);
        }
        ids.add(id);
      }

      const outputChunks: string[] = [];
      const stdoutChunks: string[] = [];
      const stderrChunks: string[] = [];
      let reportedCwd: string | undefined;
      let timedOut = false;

      const handleChunk = (chunk: string, stream: 'stdout' | 'stderr') => {
        outputChunks.push(chunk);
        (stream === 'stdout' ? stdoutChunks : stderrChunks).push(chunk);
        onChunk?.(chunk, stream);
      };

      child.stdout?.on('data', (d: Buffer) =>
        handleChunk(d.toString(), 'stdout'),
      );
      child.stderr?.on('data', (d: Buffer) =>
        handleChunk(d.toString(), 'stderr'),
      );

      if (isUnix && child.stdio[3]) {
        const cwdChunks: string[] = [];
        const probe = child.stdio[3];
        probe.on('data', (d: Buffer) => cwdChunks.push(d.toString()));
        probe.on('end', () => {
          const full = cwdChunks.join('').trim();
          if (full) {
            const lines = full.split('\n');
            reportedCwd = lines[lines.length - 1]?.trim();
          }
        });
        // Without this, a broken probe pipe crashes the main process.
        probe.on('error', () => {
          // Cwd tracking unavailable; reportedCwd stays undefined.
        });
      }

      let timer: NodeJS.Timeout | null = null;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          signalGroup(child, 'SIGTERM');
        }, timeoutMs);
      }

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        entry.settled = true;
        this.commands.delete(id);
        if (envSessionId) {
          const ids = this.commandsByScope.get(envSessionId);
          ids?.delete(id);
          if (ids && ids.size === 0) this.commandsByScope.delete(envSessionId);
        }
      };

      child.on('close', (code, signal) => {
        cleanup();
        resolve({
          output: outputChunks.join(''),
          stdout: stdoutChunks.join(''),
          stderr: stderrChunks.join(''),
          exitCode: code !== null ? code : signal === 'SIGINT' ? 130 : null,
          signal: signal ?? null,
          timedOut,
          durationMs: Date.now() - startedAt,
          finalCwd: reportedCwd || cwd,
        });
      });

      child.on('error', (err) => {
        cleanup();
        resolve({
          output: err.message,
          stdout: stdoutChunks.join(''),
          stderr: err.message,
          exitCode: null,
          signal: null,
          timedOut: false,
          durationMs: Date.now() - startedAt,
          finalCwd: cwd,
        });
      });
    });
  }

  /**
   * Start a long-running child (a dev server, watcher, or interactive CLI) and
   * return a handle for stdin, signal, and exit. Output is streamed, not
   * buffered — the caller owns how much history to keep.
   */
  startProcess(
    command: string,
    options: TerminalSpawnOptions = {},
  ): TerminalProcessHandle {
    const {
      args = [],
      cwd,
      env,
      envSessionId,
      stdin = 'pipe',
      onData,
      onExit,
      onError,
    } = options;

    const isUnix = process.platform !== 'win32';
    const fullEnv = { ...buildExecutionEnv(envSessionId, cwd), ...env };

    const child = spawn(command, args, {
      cwd,
      env: fullEnv,
      stdio: [stdin, 'pipe', 'pipe'],
      detached: isUnix,
    });

    const id = `proc-${randomUUID()}`;
    let resolveExit!: (info: TerminalExitInfo) => void;
    const exitPromise = new Promise<TerminalExitInfo>((resolve) => {
      resolveExit = resolve;
    });
    const entry: ProcessEntry = {
      child,
      envSessionId,
      settled: false,
      exitInfo: null,
      exitPromise,
      resolveExit,
    };
    this.processes.set(id, entry);
    if (envSessionId) {
      let ids = this.processesByScope.get(envSessionId);
      if (!ids) {
        ids = new Set();
        this.processesByScope.set(envSessionId, ids);
      }
      ids.add(id);
    }

    const forceKillTimer: { timer: NodeJS.Timeout | null } = { timer: null };

    const cleanup = () => {
      entry.settled = true;
      this.processes.delete(id);
      if (envSessionId) {
        const ids = this.processesByScope.get(envSessionId);
        ids?.delete(id);
        if (ids && ids.size === 0) this.processesByScope.delete(envSessionId);
      }
      if (forceKillTimer.timer) {
        clearTimeout(forceKillTimer.timer);
        forceKillTimer.timer = null;
      }
    };

    child.stdout?.on('data', (d: Buffer) => onData?.(d.toString()));
    child.stderr?.on('data', (d: Buffer) => onData?.(d.toString()));

    child.on('error', (err) => {
      onError?.(err);
      // `spawn` failures emit no 'exit'; settle so waiters do not hang.
      if (!entry.settled) {
        cleanup();
        entry.exitInfo = { code: null, signal: null };
        resolveExit(entry.exitInfo);
      }
    });

    child.on('exit', (code, signal) => {
      const info = { code, signal: signal ?? null };
      entry.exitInfo = info;
      cleanup();
      onExit?.(info.code, info.signal);
      resolveExit(info);
    });

    const handle: TerminalProcessHandle = {
      id,
      get pid() {
        return child.pid;
      },
      get exited() {
        return entry.exitInfo !== null;
      },
      write(data: string) {
        if (entry.exitInfo || !child.stdin || child.stdin.destroyed) {
          return false;
        }
        return child.stdin.write(data);
      },
      interrupt() {
        if (!entry.exitInfo) signalGroup(child, 'SIGINT');
      },
      kill() {
        if (entry.exitInfo) return;
        signalGroup(child, 'SIGTERM');
        if (!forceKillTimer.timer) {
          forceKillTimer.timer = scheduleForceKill(
            () => entry.exitInfo !== null,
            child,
          );
        }
      },
      waitForExit(timeoutMs?: number) {
        if (entry.exitInfo) return Promise.resolve(entry.exitInfo);
        if (timeoutMs === undefined) return exitPromise;
        return Promise.race([
          exitPromise,
          new Promise<null>((resolve) => {
            const timer = setTimeout(() => resolve(null), timeoutMs);
            timer.unref?.();
            void exitPromise.then(() => clearTimeout(timer));
          }),
        ]);
      },
    };

    return handle;
  }

  /**
   * Interrupt a running command (SIGINT, then SIGKILL if it refuses).
   * Returns false when no command is running under that id.
   */
  stop(id: string): boolean {
    const entry = this.commands.get(id);
    if (!entry || entry.settled || !entry.child.pid) return false;

    signalGroup(entry.child, 'SIGINT');
    const timer = setTimeout(() => {
      if (!entry.settled) signalGroup(entry.child, 'SIGKILL');
    }, SIGINT_ESCALATION_MS);
    timer.unref?.();
    return true;
  }

  /** Stop every command and process launched for a session. */
  stopScope(envSessionId: string): void {
    for (const id of Array.from(this.commandsByScope.get(envSessionId) ?? [])) {
      this.stop(id);
    }
    for (const id of Array.from(
      this.processesByScope.get(envSessionId) ?? [],
    )) {
      const entry = this.processes.get(id);
      if (entry && entry.child.pid !== undefined) {
        signalGroup(entry.child, 'SIGTERM');
      }
    }
  }

  /** Whether anything (command or process) is still running. */
  hasRunning(): boolean {
    return this.commands.size > 0 || this.processes.size > 0;
  }
}

/** One service per main process: registries are process-wide. */
const service = new TerminalService();

export function getTerminalService(): TerminalService {
  return service;
}
