/**
 * Electron-shaped adapters backed by the injected Motion host.
 * System code keeps the original call sites without importing Electron.
 */

import { getMotionHost } from './host.js';

export const app = {
  getPath: (name: string) => getMotionHost().getPath(name),
  getAppPath: () => getMotionHost().getAppPath(),
  get isPackaged() {
    return getMotionHost().isPackaged();
  },
};

export const ipcMain = {
  handle: (
    channel: string,
    listener: (event: any, ...args: any[]) => unknown,
  ) => getMotionHost().ipcMain.handle(channel, listener),
};

export const dialog = {
  showOpenDialog: (
    windowOrOptions: unknown,
    maybeOptions?: Record<string, unknown>,
  ) =>
    maybeOptions
      ? getMotionHost().showOpenDialog(windowOrOptions, maybeOptions)
      : getMotionHost().showOpenDialog(null, windowOrOptions as Record<string, unknown>),
  showSaveDialog: (window: unknown, options: Record<string, unknown>) =>
    getMotionHost().showSaveDialog(window, options),
  showMessageBox: (window: unknown, options: Record<string, unknown>) =>
    getMotionHost().showMessageBox(window, options),
};

export const shell = {
  showItemInFolder: (target: string) => getMotionHost().showItemInFolder(target),
  trashItem: (target: string) => getMotionHost().trashItem(target),
  openPath: (target: string) => getMotionHost().openPath(target),
};

export const nativeImage = {
  createFromPath: (target: string) =>
    getMotionHost().createNativeImageFromPath(target),
};

export type BrowserWindow = any;

export const BrowserWindow = function BrowserWindow(
  this: unknown,
  options: Record<string, unknown>,
): BrowserWindow {
  return getMotionHost().createRenderWindow(options);
} as unknown as {
  new (options: Record<string, unknown>): BrowserWindow;
};
