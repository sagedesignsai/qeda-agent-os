/**
 * main/preload.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Exposes a typed IPC bridge to the renderer process via contextBridge.
 *
 * The renderer never imports Node.js or Electron directly – it only calls
 * window.electron.ipc.*. This keeps the renderer fully sandboxed.
 * Channel names are checked against the `@qeda/ipc-contracts` allowlist.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/* eslint no-unused-vars: off */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { isAllowedIpcChannel } from '@qeda/ipc-contracts';

function assertAllowedChannel(channel: string): void {
  if (!isAllowedIpcChannel(channel)) {
    throw new Error(`Blocked IPC channel: ${channel}`);
  }
}

// ─── Generic IPC helpers ──────────────────────────────────────────────────────

const ipc = {
  /** Two-way request/response (invoke/handle). */
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
    assertAllowedChannel(channel);
    return ipcRenderer.invoke(channel, payload) as Promise<T>;
  },

  /** Subscribe to events pushed from main → renderer. */
  on(channel: string, listener: (...args: unknown[]) => void) {
    assertAllowedChannel(channel);
    const wrapper = (_event: IpcRendererEvent, ...args: unknown[]) =>
      listener(...args);
    ipcRenderer.on(channel, wrapper);
    // Return cleanup function.
    return () => {
      ipcRenderer.removeListener(channel, wrapper);
    };
  },

  /** Subscribe to a one-time event. */
  once(channel: string, listener: (...args: unknown[]) => void) {
    assertAllowedChannel(channel);
    ipcRenderer.once(channel, (_event, ...args) => listener(...args));
  },
};

const electronHandler = {
  ipc,
};

contextBridge.exposeInMainWorld('electron', electronHandler);

export type ElectronHandler = typeof electronHandler;

/** Test helper: same allowlist gate used by the preload bridge. */
export function isPreloadChannelAllowed(channel: string): boolean {
  return isAllowedIpcChannel(channel);
}
