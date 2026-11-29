/**
 * main/blender/live/launcher.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Starts the GUI Blender that the live Architect session talks to.
 *
 * Why not the shell tool or a PTY: those are request/response and expect a
 * command to finish. Blender is a long-lived GUI process, so it is spawned
 * detached with no stdio, and the app never waits on its exit. The MCP for
 * Blender add-on starts its socket server when Blender opens; this launcher
 * only has to get the process up on the same host/port the live client uses.
 *
 * The app deliberately does not kill Blender on quit — a detached GUI process
 * belongs to the user, and closing it could discard unsaved work.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import os from 'node:os';

import { resolveBlenderPath } from '../runner';

export interface BlenderLaunchResult {
  launched: boolean;
  alreadyRunning?: boolean;
  pid?: number;
  path?: string;
  error?: string;
}

export interface BlenderLaunchOptions {
  host: string;
  port: number;
  /** Test seam; production resolves the configured Blender binary. */
  executable?: string;
}

export interface BlenderLauncherStatus {
  running: boolean;
  pid?: number;
  path?: string;
  startedAt?: number;
}

type SpawnProcess = typeof spawn;

function waitForSpawn(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      child.off('spawn', onSpawn);
      child.off('error', onError);
    };
    const onSpawn = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

export class BlenderLauncher {
  private child: ChildProcess | null = null;
  private pid: number | undefined;
  private executable: string | undefined;
  private startedAt: number | undefined;

  constructor(
    private readonly spawnProcess: SpawnProcess = spawn,
    private readonly resolveExecutable: () =>
      string | undefined = resolveBlenderPath,
  ) {}

  getStatus(): BlenderLauncherStatus {
    return {
      running: Boolean(this.child),
      pid: this.pid,
      path: this.executable,
      startedAt: this.startedAt,
    };
  }

  async launch(options: BlenderLaunchOptions): Promise<BlenderLaunchResult> {
    if (this.child) {
      return {
        launched: false,
        alreadyRunning: true,
        pid: this.pid,
        path: this.executable,
      };
    }

    const executable =
      options.executable?.trim() || this.resolveExecutable()?.trim();
    if (!executable) {
      return {
        launched: false,
        error:
          'Blender binary not found. Install Blender 5.x or set QEDA_BLENDER_PATH to the executable.',
      };
    }

    let child: ChildProcess;
    try {
      child = this.spawnProcess(executable, [], {
        cwd: os.homedir(),
        detached: true,
        // The add-on reads these when it starts its server, so the live client
        // and Blender cannot disagree about the port.
        env: {
          ...process.env,
          BLENDER_HOST: options.host,
          BLENDER_PORT: String(options.port),
        },
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch (error) {
      return {
        launched: false,
        path: executable,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    try {
      await waitForSpawn(child);
    } catch (error) {
      child.removeAllListeners();
      return {
        launched: false,
        path: executable,
        error:
          error instanceof Error
            ? `Could not start Blender at ${executable}: ${error.message}`
            : `Could not start Blender at ${executable}.`,
      };
    }

    if (!child.pid) {
      return {
        launched: false,
        path: executable,
        error: `Blender started from ${executable} but did not report a process id.`,
      };
    }

    // Detach from the Electron process group: quitting the app must not close
    // a Blender session with unsaved work in it.
    child.unref();
    this.child = child;
    this.pid = child.pid;
    this.executable = executable;
    this.startedAt = Date.now();

    const clear = () => {
      if (this.child === child) {
        this.child = null;
        this.pid = undefined;
        this.startedAt = undefined;
      }
    };
    child.once('exit', clear);
    child.once('error', clear);

    return { launched: true, pid: child.pid, path: executable };
  }
}

export const blenderLauncher = new BlenderLauncher();
