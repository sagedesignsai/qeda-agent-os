/**
 * main/ai/harness/electron-shim.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Runtime stand-in for the `electron` module when the real main-process code
 * runs under Bun/Node in the headless agent harness.
 *
 * The Bun preload plugin maps `electron` to this file. Only the symbols the
 * main-process modules import are provided. State paths read an env override
 * (`QEDA_HARNESS_USER_DATA`) on every call, so a run — or a test — can point
 * the real SQLite stores and settings at an isolated directory.
 *
 * Capabilities that need a live desktop (BrowserWindow, clipboard, dialogs,
 * OS keychain) fail honestly with a structured error or an empty result. They
 * never pretend to succeed.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import os from 'node:os';
import path from 'node:path';

function userDataDir(): string {
  return (
    process.env.QEDA_HARNESS_USER_DATA?.trim() ||
    path.join(os.tmpdir(), 'qeda-harness-userdata')
  );
}

function appRoot(): string {
  return process.env.QEDA_HARNESS_APP_ROOT?.trim() || process.cwd();
}

const noop = (): void => {};

export const app = {
  getPath(name: string): string {
    if (name === 'userData') return userDataDir();
    if (name === 'temp') return os.tmpdir();
    if (name === 'logs') return path.join(userDataDir(), 'logs');
    return path.join(userDataDir(), name);
  },
  getAppPath(): string {
    return appRoot();
  },
  isPackaged: false,
  whenReady: () => Promise.resolve(),
  on: noop,
  once: noop,
  off: noop,
  quit: noop,
  exit: noop,
  disableHardwareAcceleration: noop,
  setName: noop,
  getVersion: () => '0.0.0-harness',
  commandLine: { appendSwitch: noop },
};

export const safeStorage = {
  isEncryptionAvailable: () => false,
  encryptString: (value: string): Buffer => {
    throw new Error(
      'OS secure storage is not available in the headless harness; use environment variables for credentials.',
    );
  },
  decryptString: (_buffer: Buffer): string => {
    throw new Error(
      'OS secure storage is not available in the headless harness; stored API keys cannot be decrypted.',
    );
  },
};

export const clipboard = {
  readText: async (): Promise<string> => {
    throw new Error('Clipboard is not available in the headless harness (no desktop session).');
  },
  writeText: async (_text: string): Promise<void> => {
    throw new Error('Clipboard is not available in the headless harness (no desktop session).');
  },
  readImage: async (): Promise<never> => {
    throw new Error('Clipboard is not available in the headless harness (no desktop session).');
  },
  writeImage: async (): Promise<void> => {
    throw new Error('Clipboard is not available in the headless harness (no desktop session).');
  },
};

export class BrowserWindow {
  constructor() {
    throw new Error('BrowserWindow is not available in the headless harness.');
  }
  static getAllWindows(): BrowserWindow[] {
    return [];
  }
  static getFocusedWindow(): BrowserWindow | null {
    return null;
  }
  static fromWebContents(): BrowserWindow | null {
    return null;
  }
}

export const ipcMain = {
  handle: noop,
  handleOnce: noop,
  on: noop,
  once: noop,
  removeHandler: noop,
  removeAllListeners: noop,
};

export const ipcRenderer = {
  invoke: async (): Promise<never> => {
    throw new Error('ipcRenderer is not available in the headless harness.');
  },
  on: noop,
  send: noop,
};

export const contextBridge = { exposeInMainWorld: noop };

export const shell = {
  openExternal: async (): Promise<void> => {
    throw new Error('Opening external URLs is not available in the headless harness.');
  },
  showItemInFolder: noop,
  openPath: async (): Promise<string> => {
    throw new Error('Opening folders is not available in the headless harness.');
  },
};

export const dialog = {
  showOpenDialog: async (): Promise<{ canceled: true; filePaths: string[] }> => ({
    canceled: true,
    filePaths: [],
  }),
  showSaveDialog: async (): Promise<{ canceled: true; filePath?: string }> => ({
    canceled: true,
  }),
  showMessageBox: async (): Promise<{ response: number }> => ({ response: 0 }),
};

const unavailable = (name: string) => ({
  createFromPath: () => {
    throw new Error(`${name} is not available in the headless harness.`);
  },
  createFromBuffer: () => {
    throw new Error(`${name} is not available in the headless harness.`);
  },
  createFromDataURL: () => {
    throw new Error(`${name} is not available in the headless harness.`);
  },
  createEmpty: () => {
    throw new Error(`${name} is not available in the headless harness.`);
  },
});

export const nativeImage = unavailable('nativeImage');

export const nativeTheme = {
  shouldUseDarkColors: false,
  on: noop,
  themeSource: 'system',
};

export const screen = {
  getPrimaryDisplay: () => ({
    id: 1,
    bounds: { x: 0, y: 0, width: 1280, height: 800 },
    workArea: { x: 0, y: 0, width: 1280, height: 800 },
    scaleFactor: 1,
  }),
  getAllDisplays: () => [],
  on: noop,
};

export const protocol = {
  handle: noop,
  registerSchemesAsPrivileged: noop,
  registerFileProtocol: noop,
  registerStreamProtocol: noop,
};

export const Menu = {
  buildFromTemplate: () => ({}),
  setApplicationMenu: noop,
};

export class Tray {
  constructor() {
    throw new Error('Tray is not available in the headless harness.');
  }
}

export const globalShortcut = {
  register: () => false,
  unregisterAll: noop,
};

export const powerMonitor = { on: noop };

export const powerSaveBlocker = {
  start: () => 0,
  stop: noop,
  isStarted: () => false,
};

export class Notification {
  constructor() {
    throw new Error('Notifications are not available in the headless harness.');
  }
  static isSupported(): boolean {
    return false;
  }
  show(): void {}
}
