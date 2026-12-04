/**
 * ipc/handlers/studio-primitive-packs.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pack browser transport. The main process owns installation; renderers pull
 * the validated pack set and re-sync their registry when it changes.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import path from 'node:path';
import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import {
  getLoadedPrimitivePacks,
  installPrimitivePackFromFolder,
  listPrimitivePackSummaries,
  loadInstalledPrimitivePacks,
  setPrimitivePackEnabled,
  uninstallPrimitivePack,
} from '../../studio-primitive-packs.js';
import type { PrimitivePackInstallOutcome } from '../../../lib/studio/primitives/packs.js';

export function registerStudioPrimitivePackHandlers({
  mainWindow,
}: {
  mainWindow: BrowserWindow;
}): void {
  const packsRoot = path.join(app.getPath('userData'), 'studio', 'packs');

  // Loaded lazily: the database may not be open yet at registration time.
  let loaded = false;
  const ensureLoaded = () => {
    if (loaded) return;
    loadInstalledPrimitivePacks(packsRoot);
    loaded = true;
  };

  const broadcastChanged = () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('studio:primitive-packs-changed');
    }
  };

  ipcMain.handle('studio:primitive-pack-list', () => {
    ensureLoaded();
    return listPrimitivePackSummaries();
  });

  ipcMain.handle('studio:primitive-pack-installed', () => {
    ensureLoaded();
    return getLoadedPrimitivePacks();
  });

  ipcMain.handle(
    'studio:primitive-pack-install',
    async (): Promise<PrimitivePackInstallOutcome> => {
      const selection = await dialog.showOpenDialog(mainWindow, {
        title: 'Install primitive pack',
        buttonLabel: 'Install pack',
        properties: ['openDirectory'],
      });
      const [folder] = selection.filePaths;
      if (selection.canceled || !folder) return { status: 'cancelled' };

      ensureLoaded();
      try {
        const outcome = installPrimitivePackFromFolder(folder, packsRoot);
        broadcastChanged();
        return outcome;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { status: 'rejected', errors: [message], warnings: [] };
      }
    },
  );

  ipcMain.handle(
    'studio:primitive-pack-set-enabled',
    (
      _event,
      {
        packId,
        version,
        enabled,
      }: { packId: string; version: string; enabled: boolean },
    ) => {
      ensureLoaded();
      const summaries = setPrimitivePackEnabled(
        packId,
        version,
        enabled,
        packsRoot,
      );
      broadcastChanged();
      return summaries;
    },
  );

  ipcMain.handle(
    'studio:primitive-pack-uninstall',
    (_event, { packId, version }: { packId: string; version: string }) => {
      ensureLoaded();
      const summaries = uninstallPrimitivePack(packId, version, packsRoot);
      broadcastChanged();
      return summaries;
    },
  );
}
