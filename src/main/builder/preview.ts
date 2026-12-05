/**
 * main/builder/preview.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Qeda's half of the preview: one managed dev-server process for the active
 * Builder session.
 *
 * THE ONE RULE THAT MATTERS
 * ─────────────────────────
 * A dev server forks. Vite spawns esbuild, Next spawns workers, and a plain
 * `child.kill()` leaves those grandchildren holding the port — so the next start
 * fails with EADDRINUSE and a process nobody can reach keeps running. Every
 * spawn here is therefore `detached: true`, which puts the child in its own
 * process group, and every teardown signals the *group* (`-pid`), not the child.
 * That is the whole reason this is a class and not a bag of helpers.
 *
 * READINESS IS REPORTED, NOT GUESSED
 * ──────────────────────────────────
 * We do not probe ports and we do not hardcode 3000. A dev server announces its
 * address when it is ready — `Local: http://localhost:5173` — and we scan its
 * output for exactly that, reusing the same `extractLocalhostUrls` the Terminal
 * uses for its "running service" pill. If nothing is announced we stay honest:
 * `starting` with the log visible, never a fake ready.
 *
 * OWNERSHIP
 * ─────────
 * This class only ever manages a process it spawned. A preview the agent started
 * inside a turn is detected by the renderer via `latestLocalUrl` and is never
 * routed through `stop()` here.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  EMPTY_PREVIEW_STATUS,
  MAX_PREVIEW_LOG_LINES,
  announcedLocalUrls,
  choosePreviewScript,
  detectPackageManager,
  previewArgv,
  type BuilderPreviewStatus,
} from '../../lib/builder/preview.js';
import {
  getTerminalService,
  type TerminalProcessHandle,
} from '../terminal/service.js';

/** How long a live process may stay silent before we say so. Never fatal. */
const READY_HINT_MS = 30_000;
/** How long `stop()` waits for a graceful exit before escalating. */
const STOP_GRACE_MS = 2_000;

export type PreviewStatusListener = (status: BuilderPreviewStatus) => void;

interface PackageJson {
  scripts?: Record<string, string>;
}

export class BuilderPreview {
  private process: TerminalProcessHandle | null = null;
  private status: BuilderPreviewStatus = { ...EMPTY_PREVIEW_STATUS };
  private readonly listeners = new Set<PreviewStatusListener>();
  private readyHint: NodeJS.Timeout | null = null;

  getStatus(): BuilderPreviewStatus {
    return this.status;
  }

  /** Subscribe to status changes. Returns an unsubscribe function. */
  subscribe(listener: PreviewStatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private publish(patch: Partial<BuilderPreviewStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener(this.status);
  }

  private clearReadyHint(): void {
    if (this.readyHint) {
      clearTimeout(this.readyHint);
      this.readyHint = null;
    }
  }

  private appendLog(chunk: string): void {
    const lines = chunk
      .split(/\r?\n/)
      // ANSI SGR codes start with ESC. Building the pattern at runtime keeps a
      // control-character literal out of this file (eslint no-control-regex).
      .map((line) =>
        line
          .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
          .trimEnd(),
      )
      .filter((line) => line.trim() !== '');
    if (lines.length === 0) return;
    this.publish({
      log: [...this.status.log, ...lines].slice(-MAX_PREVIEW_LOG_LINES),
    });
  }

  /**
   * Start a preview for `directory`, replacing any preview already running.
   *
   * Two invocation modes:
   *   • package script (default) — the script name is resolved from the
   *     workspace's own `package.json` and run as `<manager> run <script>`, so
   *     a script name can never turn into a second command.
   *   • custom `command` — a shell string the *user* typed in the preview
   *     panel. This is what makes a Python, Go, Rust, or static project
   *     previewable without pretending it is a Node package. It is only ever
   *     reachable from the renderer's explicit control, never from agent tool
   *     output.
   */
  async start({
    directory,
    script,
    command: customCommand,
  }: {
    directory: string;
    script?: string;
    command?: string;
  }): Promise<BuilderPreviewStatus> {
    await this.stop();

    const custom = customCommand?.trim();
    if (customCommand !== undefined && !custom) {
      this.publish({
        ...EMPTY_PREVIEW_STATUS,
        state: 'error',
        owner: 'qeda',
        directory,
        message: 'Type a command to run, for example `python -m http.server`.',
      });
      return this.status;
    }

    let invocation: { command: string; args: string[]; display: string };
    if (custom) {
      if (custom.length > 2_000) {
        this.publish({
          ...EMPTY_PREVIEW_STATUS,
          state: 'error',
          owner: 'qeda',
          directory,
          message: 'The preview command is too long.',
        });
        return this.status;
      }
      const isWindows = process.platform === 'win32';
      invocation = {
        command: isWindows ? 'cmd.exe' : '/bin/sh',
        args: [isWindows ? '/c' : '-c', custom],
        display: custom,
      };
    } else {
      let pkg: PackageJson;
      try {
        pkg = JSON.parse(
          await fs.readFile(path.join(directory, 'package.json'), 'utf8'),
        ) as PackageJson;
      } catch {
        this.publish({
          ...EMPTY_PREVIEW_STATUS,
          state: 'error',
          owner: 'qeda',
          directory,
          message: `No readable package.json in ${directory}. Start a custom command instead for a non-Node project.`,
        });
        return this.status;
      }

      const chosen = script ?? choosePreviewScript(pkg.scripts);
      if (!chosen || !pkg.scripts?.[chosen]) {
        this.publish({
          ...EMPTY_PREVIEW_STATUS,
          state: 'error',
          owner: 'qeda',
          directory,
          message:
            'No preview script found. Add a "dev", "serve", "develop" or "start" script to package.json, or run a custom command.',
        });
        return this.status;
      }

      const entries = await fs.readdir(directory).catch(() => [] as string[]);
      const manager = detectPackageManager(entries);
      const argv = previewArgv(manager, chosen);
      invocation = {
        ...argv,
        display: `${argv.command} ${argv.args.join(' ')}`,
      };
    }

    const { command, args, display } = invocation;

    let announced = false;
    const scan = (chunk: string) => {
      this.appendLog(chunk);
      if (announced) return;
      // The log still shows the echo; only readiness ignores it, because npm
      // prints the script body — URL included — before the server has started.
      const urls = announcedLocalUrls(chunk);
      if (urls.length === 0) return;
      announced = true;
      this.clearReadyHint();
      this.publish({ state: 'ready', url: urls[0], message: null });
    };

    let handle: TerminalProcessHandle;
    try {
      // The Terminal's process primitive: detached process group, streamed
      // output, and a teardown that reaches the grandchildren.
      handle = getTerminalService().startProcess(command, {
        args,
        cwd: directory,
        // A dev server never reads stdin; ignoring it means a closed pipe can
        // never take the server down.
        stdin: 'ignore',
        env: {
          // Keep the log regex-friendly and stop scaffolds from hijacking the
          // user's browser — the canvas is the preview surface.
          FORCE_COLOR: '0',
          NO_COLOR: '1',
          BROWSER: 'none',
        },
        onData: scan,
        onError: (error) => {
          this.clearReadyHint();
          this.publish({
            state: 'error',
            message: `Could not start ${display}: ${error.message}`,
          });
        },
        onExit: (code, signal) => {
          this.clearReadyHint();
          // A stop()/restart supersedes this process; it already published.
          if (this.process !== handle) return;
          this.process = null;
          const how = code ?? signal ?? 'unknown';
          this.publish({
            state: 'exited',
            url: announced ? this.status.url : null,
            exitCode: code,
            message: announced
              ? `Preview process exited (${how}).`
              : `Preview process exited before reporting a local URL (${how}).`,
          });
        },
      });
    } catch (error) {
      this.publish({
        ...EMPTY_PREVIEW_STATUS,
        state: 'error',
        owner: 'qeda',
        directory,
        command: display,
        message: `Could not start ${display}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
      return this.status;
    }

    this.process = handle;
    this.publish({
      state: 'starting',
      owner: 'qeda',
      url: null,
      command: display,
      directory,
      log: [],
      exitCode: null,
      message: null,
    });

    this.readyHint = setTimeout(() => {
      if (this.process === handle && this.status.state === 'starting') {
        this.publish({
          message:
            'Still running, but no local URL has been reported yet. Check the log, or open the address yourself.',
        });
      }
    }, READY_HINT_MS);
    this.readyHint.unref?.();

    return this.status;
  }

  /** Stop the Qeda-owned preview, waiting briefly for a graceful exit. */
  async stop(): Promise<BuilderPreviewStatus> {
    this.clearReadyHint();
    const handle = this.process;
    const log = this.status.log.slice(-40);
    // Detach first: the exit handler must not also publish a state for a
    // process we are deliberately killing.
    this.process = null;

    if (!handle || handle.pid === undefined) {
      this.publish({ ...EMPTY_PREVIEW_STATUS, log });
      return this.status;
    }

    handle.kill();
    await Promise.race([
      handle.waitForExit(),
      new Promise((resolve) => setTimeout(resolve, STOP_GRACE_MS)),
    ]);

    this.publish({ ...EMPTY_PREVIEW_STATUS, log, message: 'Preview stopped.' });
    return this.status;
  }

  /** Fire-and-forget teardown for app quit, where nothing can be awaited. */
  dispose(): void {
    this.clearReadyHint();
    this.listeners.clear();
    const handle = this.process;
    this.process = null;
    handle?.kill();
  }
}
