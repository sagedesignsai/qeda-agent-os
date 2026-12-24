/**
 * ipc/handlers/builder-live.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Renderer bridge for the Model Builder live Blender panel.
 *
 * The panel polls status/snapshot/viewport only while it is visible. Commands
 * are serialized inside the service; this handler is intentionally thin.
 */

import { ipcMain } from '../../runtime';
import { builderLiveService } from '../../blender/live/service.js';
import { launchLiveBlender } from '../../blender/live/session.js';

export function registerBuilderLiveHandlers(): void {
  ipcMain.handle('builder-live:status', async () =>
    builderLiveService.getStatus(),
  );

  ipcMain.handle('builder-live:connect', async () =>
    builderLiveService.connect(),
  );

  ipcMain.handle('builder-live:launch', async () => launchLiveBlender());

  ipcMain.handle('builder-live:disconnect', async () =>
    builderLiveService.disconnect(),
  );

  ipcMain.handle(
    'builder-live:snapshot',
    async (_event, input: { maxAgeMs?: number } | undefined) =>
      builderLiveService.snapshot({
        maxAgeMs:
          typeof input?.maxAgeMs === 'number' ? input.maxAgeMs : undefined,
      }),
  );

  ipcMain.handle(
    'builder-live:viewport',
    async (
      _event,
      input:
        | {
            sessionId?: string;
            maxSize?: number;
            fresh?: boolean;
          }
        | undefined,
    ) =>
      builderLiveService.viewport({
        sessionId:
          typeof input?.sessionId === 'string' && input.sessionId
            ? input.sessionId
            : 'default',
        maxSize: input?.maxSize,
        fresh: typeof input?.fresh === 'boolean' ? input.fresh : undefined,
      }),
  );

  ipcMain.handle(
    'builder-live:pick',
    async (_event, input: { x?: number; y?: number } | undefined) =>
      builderLiveService.pick({
        x: typeof input?.x === 'number' ? input.x : 0.5,
        y: typeof input?.y === 'number' ? input.y : 0.5,
      }),
  );

  ipcMain.handle(
    'builder-live:frame',
    async (_event, input: { frame?: number } | undefined) => {
      const frame = typeof input?.frame === 'number' ? input.frame : 1;
      return { frame: await builderLiveService.setFrame(frame) };
    },
  );

  ipcMain.handle(
    'builder-live:select',
    async (_event, input: { names?: string[] } | undefined) => {
      const names = Array.isArray(input?.names)
        ? input.names.filter((name): name is string => typeof name === 'string')
        : [];
      return { selected: await builderLiveService.selectObjects(names) };
    },
  );
}
