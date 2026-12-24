import { getStudioHost, type StudioWindowLike } from '../host.js';
/**
 * ipc/handlers/studio-procedural-score.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Timeline transport for procedural scores. The renderer sends the score the
 * user configured; the main process renders it, places it on the open take and
 * announces the change so the timeline refreshes.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import path from 'node:path';
import { getStudioTake, saveStudioTake } from '../db/studio-store.js';
import type {
  MusicMood,
  SfxKind,
} from '../../lib/audio/procedural/synth.js';
import { renderScoreIntoTake } from '../tools/studio-procedural-audio.js';

interface ProceduralScoreAddRequest {
  takeId: string;
  mood: MusicMood;
  durationMs: number;
  cues: { sfx: SfxKind; atMs: number; gain?: number }[];
  startMs?: number;
}

export function registerStudioProceduralScoreHandlers({
  mainWindow,
}: {
  mainWindow: StudioWindowLike;
}): void {
  const audioOutputDir = path.join(
    getStudioHost().getUserDataPath(),
    'studio',
    'procedural-audio',
  );

  getStudioHost().ipcMain.handle(
    'studio:procedural-score-add',
    (_event, request: ProceduralScoreAddRequest) => {
      const take = getStudioTake(request.takeId);
      if (!take) {
        return {
          success: false as const,
          error: 'Open a Studio project before adding a score.',
        };
      }

      const cues = Array.isArray(request.cues) ? request.cues : [];
      const result = renderScoreIntoTake(
        take,
        {
          mood: request.mood,
          durationSec: request.durationMs / 1000,
          cues: cues.map((cue) => ({
            sfx: cue.sfx,
            startSec: cue.atMs / 1000,
            gain: cue.gain,
          })),
          startMs: request.startMs,
        },
        audioOutputDir,
      );
      if (!result.ok) return { success: false as const, error: result.error };

      saveStudioTake(result.take);
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('studio:changed');
      }
      return {
        success: true as const,
        assetId: result.assetId,
        clipId: result.clipId,
        measuredLufs: Number(result.measuredLufs.toFixed(1)),
        targetReached: result.targetReached,
      };
    },
  );
}
