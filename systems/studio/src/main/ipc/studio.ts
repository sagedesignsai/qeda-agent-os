import { getStudioHost, type StudioWindowLike, type Project } from '../host.js';
/**
 * ipc/handlers/studio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handler module for Studio: Showcase Video Generator & Recorder.
 *
 * Handles:
 *   - Desktop & window source enumeration via desktopCapturer
 *   - Mouse cursor telemetry tracking during recording takes
 *   - Saving recorded video stream chunks to userData/studio/
 *   - Autonomous Magic Draft processing (silence cutting, camera zoom curves)
 *   - Project-aware AI social kit generation (changelog, tweet, release notes)
 *   - Export dialogs and OS file reveals
 *   - Broadcasting 'studio:changed' invalidation events
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { promises as fs, createWriteStream, type WriteStream } from 'node:fs';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { generateObject } from 'ai';
import { z } from 'zod';
import {
  listStudioTakes,
  getStudioTake,
  getStudioVideoPath,
  hasStudioTake,
  saveStudioTake,
  deleteStudioTake,
  updateStudioTakeMediaPrep,
  DEFAULT_STUDIO_STYLING,
  type StudioTake,
  type StudioTakeSummary,
  type StudioSocialKit,
  type MouseTrackerEvent,
} from '../db/studio-store.js';
import { detectAudioStream, transcodeStudioVideo } from '../studio-export.js';
import { processStudioDraft } from '../studio-draft.js';
import {
  getActiveStudioRecordingState,
  stopStudioRecording,
} from '../studio-recorder.js';
import {
  claimAutomaticMediaPrepAttempt,
  probeTake,
  ensureOptimizedMedia,
} from '../studio-media-prep.js';
import { compositionDurationMs } from '../../lib/timeline/ripple.js';
import {
  generateFilmstrip,
  generateWaveform,
  type FilmstripMeta,
} from '../studio-thumbs.js';
import {
  listShowcasePresets,
  applyShowcasePreset,
  type ShowcasePresetSummary,
  type ApplyShowcasePresetInput,
  type AppliedShowcasePreset,
} from '../../lib/showcase-presets.js';
import { materializeProjectTracks } from '../../lib/editing/index.js';
import {
  archiveImportedMedia,
  prepareTakeRecordingFile,
  type TakeRecordingTarget,
} from '../studio-project-media.js';
import { scheduleLegacyStudioMediaMigration } from '../studio-media-migration.js';
import { deleteOrphanedStudioTakeFiles } from '../studio-media-cleanup.js';
import { archivePresetVideoPaths } from '../studio-preset-media.js';

// ── In-memory active recording telemetry ──────────────────────────────────────

interface ActiveRecordingSession {
  takeId: string;
  startTime: number;
  timer: NodeJS.Timeout | null;
  events: MouseTrackerEvent[];
}

let activeTracker: ActiveRecordingSession | null = null;
const MAX_MOUSE_TRACKER_EVENTS = 100_000;

const activeChunkStreams = new Map<
  string,
  { stream: WriteStream; filePath: string }
>();

/**
 * Where each live capture stream is being written.
 *
 * Keyed by `takeId:stream` so repeated chunks append to one file and the
 * screen/camera captures of the same take never share a path.
 */
const activeRecordingFiles = new Map<string, TakeRecordingTarget>();

function getStudioDir(takeId?: string): string {
  const base = path.join(getStudioHost().getUserDataPath(), 'studio');
  return takeId ? path.join(base, takeId) : base;
}

export function registerStudioHandlers({
  mainWindow,
}: {
  mainWindow: StudioWindowLike;
}): void {
  // Copy legacy absolute media assets into project storage once per launch.
  scheduleLegacyStudioMediaMigration();

  const broadcastChanged = () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('studio:changed');
    }
  };

  const broadcastProgress = (
    takeId: string,
    stage:
      'probing' | 'optimizing' | 'filmstrip' | 'waveform' | 'ready' | 'error',
    progress: number,
    error?: string,
  ) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('studio:media-progress', {
        takeId,
        stage,
        progress,
        error,
      });
    }
  };

  const mediaPrepInFlight = new Map<string, Promise<void>>();
  const autoMediaPrepAttemptedPath = new Map<string, string>();
  const prepMediaPipeline = (
    take: StudioTake,
    force = false,
  ): Promise<void> => {
    if (!force && take.mediaReadyAt) return Promise.resolve();
    const pending = mediaPrepInFlight.get(take.id);
    if (pending) return pending;

    const work = (async () => {
      try {
        broadcastProgress(take.id, 'probing', 0.1);
        const probe = await probeTake(take.videoPath);
        updateStudioTakeMediaPrep(take.id, { probeJson: JSON.stringify(probe) });

        broadcastProgress(take.id, 'optimizing', 0.3);
        await ensureOptimizedMedia(take, { force });

        const currentTake = getStudioTake(take.id) || take;
        broadcastProgress(take.id, 'filmstrip', 0.6);
        await generateFilmstrip(currentTake);

        broadcastProgress(take.id, 'waveform', 0.8);
        await generateWaveform(currentTake);

        updateStudioTakeMediaPrep(take.id, { mediaReadyAt: Date.now() });
        broadcastProgress(take.id, 'ready', 1.0);
      } catch (err: any) {
        broadcastProgress(take.id, 'error', 0, err?.message || String(err));
        throw err;
      } finally {
        mediaPrepInFlight.delete(take.id);
      }
    })();
    mediaPrepInFlight.set(take.id, work);
    return work;
  };

  // ── Source Enumeration ────────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:list-sources',
    async (
      _e,
      req?: { types?: ('screen' | 'window')[] },
    ): Promise<
      Array<{
        id: string;
        name: string;
        thumbnailDataUrl: string;
        displayId?: string;
        appIcon?: string;
      }>
    > => {
      const types = req?.types ?? ['screen', 'window'];
      const sources = await getStudioHost().getDesktopSources({
        types,
        thumbnailSize: { width: 160, height: 90 },
        fetchWindowIcons: false,
      });

      return sources.map((s) => ({
        id: s.id,
        name: s.name,
        thumbnailDataUrl: s.thumbnail.toDataURL(),
        displayId: s.display_id,
        appIcon: s.appIcon ? s.appIcon.toDataURL() : undefined,
      }));
    },
  );

  // ── CRUD Takes ────────────────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:list-takes',
    (
      _e,
      req?: { projectId?: string | null; limit?: number; offset?: number },
    ): StudioTakeSummary[] => {
      return listStudioTakes(req?.projectId ?? null, req?.limit, req?.offset);
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:get-take',
    (_e, { id }: { id: string }): StudioTake | null => {
      const take = getStudioTake(id);
      if (take && claimAutomaticMediaPrepAttempt(take, autoMediaPrepAttemptedPath)) {
        // Editor saves reload the take; only retry automatic prep for a new source.
        // Trigger lazy backfill prep in the background without blocking the return
        void (async () => {
          try {
            await prepMediaPipeline(take);
          } catch (err) {
            console.warn(
              `[studio:media-prep] Lazy backfill failed for ${id}:`,
              err,
            );
          }
        })();
      }
      return take;
    },
  );

  // ── Agent-Driven Recording ────────────────────────────────────────────────
  // The recorder lives in main and outlives the tool call that started it, so
  // the renderer needs a way to observe and stop it independently of the agent.

  getStudioHost().ipcMain.handle('studio:get-active-recording', () => ({
    active: getActiveStudioRecordingState(),
  }));

  getStudioHost().ipcMain.handle(
    'studio:stop-agent-recording',
    async (_e, req?: { sessionId?: string }) => {
      const active = getActiveStudioRecordingState();
      const sessionId = req?.sessionId ?? active?.sessionId;
      if (!sessionId) {
        return { stopped: false, error: 'No agent recording is running.' };
      }
      try {
        const result = await stopStudioRecording(sessionId);
        // The recorder broadcasts studio:changed with the new take id, so the
        // Studio page selects it without the caller navigating.
        return {
          stopped: true,
          sessionId,
          takeId: result.take.id,
          durationMs: result.durationMs,
          highlightCount: result.highlightCount,
          captionCount: result.captionCount,
          zoomCount: result.zoomCount,
        };
      } catch (err) {
        return {
          stopped: false,
          sessionId,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:prep-media',
    async (_e, { takeId, force }: { takeId: string; force?: boolean }) => {
      const take = getStudioTake(takeId);
      if (!take) {
        return { ok: false, error: 'Take not found' };
      }
      try {
        await prepMediaPipeline(take, force);
        const updated = getStudioTake(takeId);
        return {
          ok: true,
          probe: updated?.probe,
          optimizedPath: updated?.optimizedPath,
          filmstripPath: updated?.filmstripPath,
          waveformPath: updated?.waveformPath,
        };
      } catch (err: any) {
        return { ok: false, error: err?.message || String(err) };
      }
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:get-media-sidecars',
    async (_e, { takeId }: { takeId: string }) => {
      const take = getStudioTake(takeId);
      if (!take) {
        return {
          probe: null,
          peaks: null,
          filmstripUrl: null,
          filmstripMeta: null,
        };
      }

      let peaks: number[] | null = null;
      if (take.waveformPath) {
        try {
          const buf = await fs.readFile(take.waveformPath);
          const f32 = new Float32Array(
            buf.buffer,
            buf.byteOffset,
            buf.byteLength / 4,
          );
          peaks = Array.from(f32);
        } catch {
          // Ignore read error
        }
      }

      let filmstripMeta: FilmstripMeta | null = null;
      let filmstripUrl: string | null = null;
      if (take.filmstripPath) {
        try {
          const metaPath = path.join(
            path.dirname(take.filmstripPath),
            'filmstrip.json',
          );
          const metaStr = await fs.readFile(metaPath, 'utf-8');
          filmstripMeta = JSON.parse(metaStr);
          filmstripUrl = `qeda-media://studio/${encodeURIComponent(take.id)}?variant=filmstrip`;
        } catch {
          // Ignore read error
        }
      }

      return {
        probe: take.probe ?? null,
        peaks,
        filmstripUrl,
        filmstripMeta,
      };
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:save-take',
    (_e, take: Parameters<typeof saveStudioTake>[0]): StudioTake => {
      const saved = saveStudioTake(take);
      broadcastChanged();
      return saved;
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:delete-take',
    async (_e, { id }: { id: string }): Promise<boolean> => {
      const take = getStudioTake(id);
      const ok = deleteStudioTake(id);
      if (ok && take) {
        try {
          const dir = getStudioDir(id);
          await fs.rm(dir, { recursive: true, force: true });
        } catch {
          // Best effort cleanup
        }
        // Project-local files are removed only when no other take references
        // them; shared media-pool files survive.
        await deleteOrphanedStudioTakeFiles(take);
        broadcastChanged();
      }
      return ok;
    },
  );

  // ── Mouse Telemetry Tracker ───────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:start-mouse-tracker',
    (_e, req?: { takeId?: string }): { ok: boolean } => {
      const takeId = req?.takeId || nanoid();
      if (activeTracker?.timer) {
        clearInterval(activeTracker.timer);
      }

      const startTime = Date.now();
      const events: MouseTrackerEvent[] = [];

      let lastX = -1;
      let lastY = -1;

      // Sample cursor at ~50Hz (20ms interval)
      const timer = setInterval(() => {
        try {
          const point = getStudioHost().getCursorScreenPoint();
          if (point.x !== lastX || point.y !== lastY) {
            lastX = point.x;
            lastY = point.y;
            if (events.length < MAX_MOUSE_TRACKER_EVENTS) {
              events.push({
                t: Date.now() - startTime,
                x: point.x,
                y: point.y,
                type: 'move',
              });
            }
          }
        } catch {
          // Screen query safe guard
        }
      }, 20);

      activeTracker = {
        takeId,
        startTime,
        timer,
        events,
      };

      return { ok: true };
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:stop-mouse-tracker',
    async (
      _e,
      { takeId }: { takeId: string },
    ): Promise<{ ok: boolean; count: number; filePath: string }> => {
      if (activeTracker?.timer) {
        clearInterval(activeTracker.timer);
        activeTracker.timer = null;
      }

      const events =
        activeTracker?.takeId === takeId ? activeTracker.events : [];
      activeTracker = null;

      const takeDir = getStudioDir(takeId);
      await fs.mkdir(takeDir, { recursive: true });

      const filePath = path.join(takeDir, 'mouse_events.json');
      await fs.writeFile(filePath, JSON.stringify(events), 'utf-8');

      // Check existence with a narrow query so this partial save cannot create
      // a phantom take or load/serialize its other large fields.
      if (hasStudioTake(takeId)) {
        saveStudioTake({ id: takeId, mouseEventsPath: filePath });
      }

      return { ok: true, count: events.length, filePath };
    },
  );

  // ── Recording Chunk Persistence ───────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:save-recording-chunk',
    async (
      _e,
      {
        takeId,
        chunkBase64,
        stream = 'screen',
        isFirst,
        isLast,
        durationMs,
      }: {
        takeId: string;
        chunkBase64: string;
        stream?: 'screen' | 'camera';
        isFirst?: boolean;
        isLast: boolean;
        mimeType?: string;
        durationMs?: number;
      },
    ): Promise<{
      ok: boolean;
      videoPath: string;
      relativePath?: string;
      projectId?: string;
      durationMs: number;
    }> => {
      const key = `${takeId}:${stream}`;
      let target = activeRecordingFiles.get(key);
      if (!target) {
        const take = getStudioTake(takeId);
        target = await prepareTakeRecordingFile({
          takeId,
          projectId: take?.projectId ?? null,
          stream,
        });
        activeRecordingFiles.set(key, target);
      }

      const buffer = Buffer.from(chunkBase64, 'base64');
      let hasFile = false;
      // A recorder can deliver only the final (empty) chunk for a very short
      // capture; write in that case instead of appending to a missing file.
      if (!isFirst) {
        try {
          await fs.access(target.absolutePath);
          hasFile = true;
        } catch {
          hasFile = false;
        }
      }
      if (isFirst || !hasFile) {
        await fs.writeFile(target.absolutePath, buffer);
      } else {
        await fs.appendFile(target.absolutePath, buffer);
      }

      if (isLast && stream === 'screen') {
        // The DB stores the project-relative path; readers resolve it back to
        // an absolute path, so every consumer keeps working unchanged.
        saveStudioTake({
          id: takeId,
          videoPath: target.storedPath,
          durationMs: durationMs || 5000,
        });
        const take = getStudioTake(takeId);
        if (take) {
          const mediaAssets = take.mediaAssets ?? [];
          if (!mediaAssets.some((asset) => asset.path === target.storedPath)) {
            saveStudioTake({
              id: takeId,
              mediaAssets: [
                ...mediaAssets,
                {
                  id: `asset-${takeId}`,
                  name: take.sourceName || 'Recording',
                  path: target.storedPath,
                  projectId: target.projectId ?? undefined,
                  kind: 'video',
                  durationMs: durationMs ?? take.durationMs,
                  addedAt: Date.now(),
                },
              ],
            });
          }
        }
        broadcastChanged();
      }

      if (isLast) activeRecordingFiles.delete(key);

      return {
        ok: true,
        videoPath: target.absolutePath,
        relativePath: target.storedPath,
        projectId: target.projectId ?? undefined,
        durationMs: durationMs ?? 0,
      };
    },
  );

  // ── Retrieve Mouse Events ─────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:get-mouse-events',
    async (
      _e,
      { takeId }: { takeId: string },
    ): Promise<MouseTrackerEvent[]> => {
      try {
        const take = getStudioTake(takeId);
        const eventsPath =
          take?.mouseEventsPath ||
          path.join(getStudioDir(takeId), 'mouse_events.json');
        const content = await fs.readFile(eventsPath, 'utf-8');
        return JSON.parse(content) as MouseTrackerEvent[];
      } catch {
        return [];
      }
    },
  );

  // ── Probe Media File ──────────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:probe-file',
    async (
      _e,
      { filePath }: { filePath: string },
    ): Promise<{ durationMs: number } | null> => {
      try {
        const probe = await probeTake(filePath);
        return { durationMs: probe.durationMs };
      } catch (err) {
        console.error('Failed to probe file:', filePath, err);
        return null;
      }
    },
  );

  // ── Autonomous Magic Draft Processing ─────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:process-draft',
    async (_e, { takeId }: { takeId: string }): Promise<StudioTake> => {
      const updated = await processStudioDraft(takeId);
      broadcastChanged();
      return updated;
    },
  );

  // ── AI Social Release Kit ─────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:generate-social-kit',
    async (_e, { takeId }: { takeId: string }): Promise<StudioSocialKit> => {
      const take = getStudioTake(takeId);
      if (!take) throw new Error(`Take ${takeId} not found`);

      const settings = getStudioHost().getSettings();
      const model = getStudioHost().resolveModel(settings.activeProvider, settings.activeModel);

      let projectPrompt = `Showcase Title: ${take.title}`;
      if (take.projectId) {
        const p = getStudioHost().getProject(take.projectId);
        if (p) {
          projectPrompt += `\nProject: ${p.name}\nProject Description: ${p.description || 'N/A'}`;
        }
      }

      const schema = z.object({
        title: z
          .string()
          .describe('Punchy, engaging headline for the showcase video'),
        summary: z
          .string()
          .describe(
            '2-3 sentence overview of what is demonstrated in the clip',
          ),
        tweet: z
          .string()
          .describe(
            'Compelling X/Twitter post with hook, 2-3 bullet highlights, and hashtags',
          ),
        changelog: z
          .string()
          .describe(
            'Clean GitHub release / changelog markdown entry with bold feature notes',
          ),
        linkedIn: z
          .string()
          .describe(
            'Engaging LinkedIn professional update about this milestone',
          ),
      });

      const result = await generateObject({
        model,
        schema,
        prompt: `You are an expert developer advocate and product marketer creating a release kit for a screen recording showcase video.\n\nContext:\n${projectPrompt}\nDuration: ${(take.durationMs / 1000).toFixed(1)}s\n\nWrite a high-converting, polished social release kit.`,
      });

      const socialKit = result.object;
      saveStudioTake({
        id: take.id,
        socialKit,
      });

      broadcastChanged();
      return socialKit;
    },
  );

  // ── Export Video & Dialogs ────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:prompt-save-dialog',
    async (
      _e,
      {
        takeId,
        format,
        defaultTitle,
      }: {
        takeId: string;
        format: 'mp4' | 'gif' | 'webm';
        defaultTitle?: string;
      },
    ): Promise<{ canceled: boolean; filePath?: string }> => {
      const take = getStudioTake(takeId);
      const title = defaultTitle || take?.title || 'showcase';
      const defaultName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${format}`;
      const { canceled, filePath } = await getStudioHost().showSaveDialog(mainWindow, {
        title: `Export Showcase (${format.toUpperCase()})`,
        defaultPath: path.join(getStudioHost().getDownloadsPath(), defaultName),
        filters: [
          { name: format.toUpperCase(), extensions: [format] },
          { name: 'All Files', extensions: ['*'] },
        ],
      });

      if (canceled || !filePath) {
        return { canceled: true };
      }
      return { canceled: false, filePath };
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:save-rendered-chunk',
    async (
      _e,
      {
        takeId,
        chunkBase64,
        chunk,
        isFirst,
        isLast,
      }: {
        takeId: string;
        chunkBase64?: string;
        chunk?: ArrayBuffer | Uint8Array;
        isFirst?: boolean;
        isLast?: boolean;
      },
    ): Promise<{ ok: boolean; filePath: string }> => {
      const takeDir = getStudioDir(takeId);
      await fs.mkdir(takeDir, { recursive: true });

      const renderedPath = path.join(takeDir, 'rendered.webm');
      let entry = activeChunkStreams.get(takeId);

      if (isFirst || !entry) {
        if (entry) {
          try {
            entry.stream.end();
          } catch {
            // Ignore stream close error
          }
        }
        const stream = createWriteStream(renderedPath, { flags: 'w' });
        entry = { stream, filePath: renderedPath };
        activeChunkStreams.set(takeId, entry);
      }

      let buffer: Buffer | null = null;
      if (chunk) {
        buffer = Buffer.isBuffer(chunk)
          ? chunk
          : chunk instanceof Uint8Array
            ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            : Buffer.from(chunk);
      } else if (chunkBase64) {
        buffer = Buffer.from(chunkBase64, 'base64');
      }

      if (buffer && buffer.length > 0) {
        const stream = entry.stream;
        await new Promise<void>((resolve, reject) => {
          const flushed = stream.write(buffer, (err) => {
            if (err) reject(err);
            else resolve();
          });
          if (!flushed) {
            stream.once('drain', resolve);
          }
        });
      }

      if (isLast) {
        const stream = entry.stream;
        await new Promise<void>((resolve) => {
          stream.end(() => resolve());
        });
        activeChunkStreams.delete(takeId);
      }

      return { ok: true, filePath: renderedPath };
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:export-video',
    async (
      _e,
      {
        takeId,
        format,
        quality,
        targetPath,
        renderedVideoPath,
      }: {
        takeId: string;
        format: 'mp4' | 'gif' | 'webm';
        quality?: 'high' | 'medium';
        targetPath?: string;
        renderedVideoPath?: string;
      },
    ): Promise<{ ok: boolean; filePath?: string; error?: string }> => {
      const take = getStudioTake(takeId);
      if (!take) return { ok: false, error: 'Take not found' };

      const takeDir = getStudioDir(takeId);
      const defaultRenderedPath = path.join(takeDir, 'rendered.webm');
      let effectiveInputPath = renderedVideoPath || '';

      if (!effectiveInputPath) {
        try {
          await fs.access(defaultRenderedPath);
          effectiveInputPath = defaultRenderedPath;
        } catch {
          effectiveInputPath = take.videoPath;
        }
      }

      if (!effectiveInputPath) {
        return {
          ok: false,
          error: 'No video asset has been added to this showcase project yet.',
        };
      }

      try {
        await fs.access(effectiveInputPath);
      } catch {
        return {
          ok: false,
          error: `Source video file was not found on disk at: ${effectiveInputPath}`,
        };
      }

      let finalOutputPath = targetPath;
      if (!finalOutputPath) {
        const defaultName = `${take.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${format}`;
        const { canceled, filePath } = await getStudioHost().showSaveDialog(mainWindow, {
          title: `Export Showcase (${format.toUpperCase()})`,
          defaultPath: path.join(getStudioHost().getDownloadsPath(), defaultName),
          filters: [
            { name: format.toUpperCase(), extensions: [format] },
            { name: 'All Files', extensions: ['*'] },
          ],
        });

        if (canceled || !filePath) {
          return { ok: false };
        }
        finalOutputPath = filePath;
      }

      let blockerId: number | null = null;
      try {
        blockerId = getStudioHost().startPowerSaveBlocker();
        mainWindow.setProgressBar(0.5);

        // When the renderer has produced a composed rendered.webm, the source
        // video path carries the original audio track. Pass it as audioInputPath
        // so ffmpeg merges the audio with the composed video in one pass.
        // If effectiveInputPath IS the original (no composed render), audio is
        // already embedded so no separate merge is needed.
        // If the composed render already contains audio (multitrack mix), skip
        // the merge — the rendered audio IS the final mix.
        const hasComposedRender =
          effectiveInputPath === defaultRenderedPath ||
          effectiveInputPath === (renderedVideoPath || '');
        const renderedHasAudio = hasComposedRender
          ? await detectAudioStream(effectiveInputPath)
          : false;
        // Multi-scene stories have their own per-scene timing; merging the
        // project recording with the active scene's cuts would desync audio.
        // The renderer mixes scene audio into the WebM, so a missing stream
        // means the story is silent rather than wrong.
        const isMultiScene = (take.scenes?.length ?? 0) > 1;
        const audioInputPath =
          hasComposedRender &&
          !renderedHasAudio &&
          !isMultiScene &&
          take.videoPath &&
          take.videoPath !== effectiveInputPath
            ? take.videoPath
            : undefined;

        // Transcode the composed video (or raw fallback) to the requested format
        await transcodeStudioVideo({
          inputPath: effectiveInputPath,
          outputPath: finalOutputPath,
          format,
          quality,
          audioInputPath,
          // The composed render is already cut, so its audio must lose the same
          // ranges. A raw fallback keeps its own length, cuts and all.
          // If the rendered WebM already has audio (multitrack mix), no cuts
          // are needed — the audio is already mixed at the right length.
          cuts: hasComposedRender && !renderedHasAudio && !isMultiScene ? take.cuts : undefined,
          durationMs: hasComposedRender && !isMultiScene
            ? compositionDurationMs(take.durationMs, take.cuts ?? [])
            : undefined,
        });

        // Clean up temporary rendered composition WebM
        try {
          await fs.rm(defaultRenderedPath, { force: true });
        } catch {
          // Best effort cleanup
        }

        getStudioHost().showItemInFolder(finalOutputPath);
        return { ok: true, filePath: finalOutputPath };
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      } finally {
        if (blockerId !== null && getStudioHost().isPowerSaveBlockerStarted(blockerId)) {
          getStudioHost().stopPowerSaveBlocker(blockerId);
        }
        mainWindow.setProgressBar(-1);
      }
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:read-video-data',
    async (_e, req: { takeId?: string }): Promise<string | null> => {
      if (!req.takeId || !getStudioVideoPath(req.takeId)) return null;
      return `qeda-media://studio/${encodeURIComponent(req.takeId)}`;
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:create-blank-take',
    async (
      _e,
      req?: { projectId?: string | null; title?: string },
    ): Promise<StudioTake> => {
      const id = nanoid();
      const takeDir = getStudioDir(id);
      await fs.mkdir(takeDir, { recursive: true });

      const dateStr = new Date().toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      const saved = saveStudioTake({
        id,
        projectId: req?.projectId ?? null,
        title: req?.title || `Blank Project (${dateStr})`,
        sourceType: 'screen',
        sourceName: 'Blank Canvas',
        durationMs: 10000,
        videoPath: '',
        styling: DEFAULT_STUDIO_STYLING,
        cuts: [],
        zooms: [],
        captions: [],
        tracks: [],
      });

      broadcastChanged();
      return saved;
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:import-media',
    async (
      _e,
      req?: {
        projectId?: string | null;
        types?: ('video' | 'audio' | 'image')[];
      },
    ): Promise<{
      canceled: boolean;
      files: Array<{
        name: string;
        path: string;
        absolutePath: string;
        sizeBytes: number;
        type: 'video' | 'audio' | 'image';
        projectId?: string;
        webPath?: string;
      }>;
    }> => {
      const types = req?.types ?? ['video', 'audio', 'image'];
      const projectId = req?.projectId ?? null;
      const extensions: string[] = [];
      if (types.includes('video')) extensions.push('mp4', 'webm', 'mov', 'mkv');
      if (types.includes('audio'))
        extensions.push('mp3', 'wav', 'aac', 'ogg', 'm4a');
      if (types.includes('image'))
        extensions.push('png', 'jpg', 'jpeg', 'webp', 'gif', 'svg');

      const result = await getStudioHost().showOpenDialog(mainWindow, {
        title: 'Import Media Assets',
        buttonLabel: 'Import Assets',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Media Files', extensions }],
      });

      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, files: [] };
      }

      const files = await Promise.all(
        result.filePaths.map(async (filePath) => {
          const stats = await fs.stat(filePath);
          const ext = path.extname(filePath).toLowerCase().replace('.', '');
          let mediaType: 'video' | 'audio' | 'image' = 'video';
          if (['mp3', 'wav', 'aac', 'ogg', 'm4a'].includes(ext)) {
            mediaType = 'audio';
          } else if (
            ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)
          ) {
            mediaType = 'image';
          }

          // Imported files are copied into the project so transcoding and
          // cleanup never touch the user's original.
          const archived = await archiveImportedMedia({
            projectId,
            sourcePath: filePath,
            kind: mediaType,
          });
          return {
            name: path.basename(filePath),
            path: archived.path,
            absolutePath: archived.absolutePath,
            sizeBytes: archived.sizeBytes || stats.size,
            type: mediaType,
            projectId: archived.projectId,
            webPath: archived.webPath,
          };
        }),
      );

      return { canceled: false, files };
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:archive-media',
    async (
      _e,
      req: {
        projectId?: string | null;
        sourcePath: string;
        fileName?: string;
        kind?: 'video' | 'audio' | 'image';
      },
    ) => archiveImportedMedia(req),
  );

  getStudioHost().ipcMain.handle(
    'studio:import-tts-asset',
    async (
      _e,
      req: { assetId: string; projectId?: string | null },
    ) => {
      const ttsAsset = getStudioHost().getTtsAsset(req.assetId);
      const sourcePath = getStudioHost().getTtsAssetPath(req.assetId);
      if (!ttsAsset || !sourcePath) {
        throw new Error('This generated voiceover is no longer available.');
      }

      const archived = await archiveImportedMedia({
        projectId: req.projectId,
        sourcePath,
        fileName: `${ttsAsset.label || 'Voiceover'}${path.extname(sourcePath)}`,
        kind: 'audio',
      });

      return {
        id: `tts-${ttsAsset.id}`,
        name: ttsAsset.label || 'Voiceover',
        path: archived.path,
        ...(archived.projectId ? { projectId: archived.projectId } : {}),
        kind: 'audio' as const,
        durationMs: ttsAsset.durationMs ?? 0,
        addedAt: ttsAsset.createdAt,
      };
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:open-path',
    async (_e, { path: targetPath }: { path: string }): Promise<boolean> => {
      try {
        getStudioHost().showItemInFolder(targetPath);
        return true;
      } catch {
        return false;
      }
    },
  );

  // ── Showcase Presets ──────────────────────────────────────────────────────

  getStudioHost().ipcMain.handle(
    'studio:list-showcase-presets',
    (): { success: boolean; presets: ShowcasePresetSummary[] } => {
      try {
        const presets = listShowcasePresets();
        return { success: true, presets };
      } catch (err) {
        console.error('[studio:list-showcase-presets] Error:', err);
        return { success: false, presets: [] };
      }
    },
  );

  getStudioHost().ipcMain.handle(
    'studio:apply-showcase-preset',
    async (
      _e,
      {
        takeId,
        input,
      }: {
        takeId: string;
        input: ApplyShowcasePresetInput;
      },
    ): Promise<{
      success: boolean;
      takeId?: string;
      applied?: AppliedShowcasePreset;
      error?: string;
    }> => {
      try {
        const take = getStudioTake(takeId);
        if (!take) {
          return { success: false, error: `Take ${takeId} not found` };
        }

        // Materialize project tracks if multi-track
        const materializedTake = materializeProjectTracks(take);
        // Path-based preset videos are copied into project storage first, so
        // presets do not reintroduce absolute external media paths.
        const prepared = await archivePresetVideoPaths(materializedTake, input);
        if (prepared.error) {
          return { success: false, error: prepared.error };
        }
        const result = applyShowcasePreset(prepared.take, prepared.input);

        if (result.error) {
          return { success: false, error: result.error };
        }

        // Save the updated take
        const saved = saveStudioTake({
          id: take.id,
          durationMs: result.take.durationMs,
          tracks: result.take.tracks,
          cuts: result.take.cuts,
          zooms: result.take.zooms,
          captions: result.take.captions,
          effects: result.take.effects,
          overlays: result.take.overlays,
          mediaAssets: result.take.mediaAssets,
          styling: result.take.styling,
        });

        broadcastChanged();

        return {
          success: true,
          takeId: saved.id,
          applied: result.applied,
        };
      } catch (err) {
        console.error('[studio:apply-showcase-preset] Error:', err);
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to apply preset',
        };
      }
    },
  );
}
