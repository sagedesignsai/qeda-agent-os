import { getMotionHost } from '../host';
/**
 * main/motion/render-host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Owns the hidden window that turns a Motion snapshot into encoded chunks.
 *
 * The window is deliberately not trusted: it receives only the snapshot DTO,
 * reports progress, and hands back positioned byte chunks. Every message is
 * checked against the window that owns the job, and only this module writes to
 * the final output path.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { app, BrowserWindow } from '../runtime';

import type { MotionDocument } from '../../lib/motion/types';
import {
  resolveMotionExportSettings,
  type MotionExportSettings,
} from '../../lib/motion/export/presets';
import {
  MotionExportProtocolError,
  type MotionExportChunk,
  type MotionPreviewFramePayload,
  type MotionRenderJobPayload,
  type MotionExportProgressRequest,
} from '../../lib/motion/export/protocol';
import { motionPreviewUrl } from '../../lib/motion/preview-media.js';
import { preflightMotionExport, type MotionPreflightIssue } from '../../lib/motion/export/preflight.js';
import type { MotionRenderJob, MotionRenderJobs, MotionRenderProgress } from './render-jobs.js';
import type { MotionRenderRange } from '../../lib/motion/export/render-plan.js';
import { resolveHtmlPath } from '../host';

export type MotionExportStartRequest = {
  projectId: string;
  document: MotionDocument;
  presetId: string;
  range: MotionRenderRange;
  outputPath: string;
};

export type MotionExportStartResult = {
  jobId: string;
  outputPath: string;
  frameCount: number;
  settings: MotionExportSettings;
};

export type MotionStillStartRequest = {
  projectId: string;
  document: MotionDocument;
  sceneId?: string;
  time?: number;
  width?: number;
  timeoutMs?: number;
};

const MAX_PREVIEW_PNG_BYTES = 32 * 1024 * 1024;
const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isValidPngFrame(
  data: Uint8Array,
  expectedWidth: number,
  expectedHeight: number,
): boolean {
  if (
    data.byteLength < PNG_SIGNATURE.byteLength + 25 ||
    !PNG_SIGNATURE.every((byte, index) => data[index] === byte)
  ) {
    return false;
  }

  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let offset = PNG_SIGNATURE.byteLength;
  let sawHeader = false;
  let sawImageData = false;

  while (offset + 12 <= bytes.length) {
    const chunkLength = bytes.readUInt32BE(offset);
    const chunkEnd = offset + 12 + chunkLength;
    if (chunkEnd > bytes.length) return false;
    const chunkType = bytes.toString('ascii', offset + 4, offset + 8);

    if (!sawHeader) {
      if (chunkType !== 'IHDR' || chunkLength !== 13) return false;
      if (
        bytes.readUInt32BE(offset + 8) !== expectedWidth ||
        bytes.readUInt32BE(offset + 12) !== expectedHeight
      ) {
        return false;
      }
      sawHeader = true;
    } else if (chunkType === 'IHDR') {
      return false;
    }

    if (chunkType === 'IDAT' && chunkLength > 0) sawImageData = true;
    if (chunkType === 'IEND') {
      return chunkLength === 0 && sawImageData && chunkEnd === bytes.length;
    }
    offset = chunkEnd;
  }
  return false;
}

export type MotionStillResult = {
  url: string;
  filePath: string;
  width: number;
  height: number;
  sceneId: string;
  time: number;
};

export class MotionExportHostError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly issues: MotionPreflightIssue[] = [],
  ) {
    super(message);
    this.name = 'MotionExportHostError';
  }
}

type RenderWindowFactory = (size: { width: number; height: number }) => BrowserWindow;

export type MotionRenderHostOptions = {
  jobs: MotionRenderJobs;
  /** Editor window that receives progress pushes; may be gone mid-render. */
  mainWindow: () => BrowserWindow | null;
  loadUrl?: (jobId: string) => string;
  createWindow?: RenderWindowFactory;
  /** Resolves which bundle assets actually exist on disk for preflight. */
  availableAssetIds?: (projectId: string) => Promise<ReadonlySet<string> | undefined>;
};

const DEFAULT_PRELOAD = getMotionHost().getPreloadPath();

function defaultLoadUrl(jobId: string): string {
  const base = resolveHtmlPath('motion-render.html');
  return `${base}${base.includes('?') ? '&' : '?'}job=${encodeURIComponent(jobId)}`;
}

/** The render window is sandboxed and never gets Node or the editor shell. */
function defaultCreateWindow({ width, height }: { width: number; height: number }): BrowserWindow {
  return new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    frame: false,
    backgroundColor: '#000000',
    webPreferences: {
      preload: DEFAULT_PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
}

type StillJobEntry = {
  projectId: string;
  sceneId: string;
  time: number;
  width: number;
  height: number;
  document: MotionDocument;
  resolve: (result: MotionStillResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  completing: boolean;
};

export class MotionRenderHost {
  private readonly windows = new Map<string, BrowserWindow>();
  private readonly stillJobs = new Map<string, StillJobEntry>();
  private readonly options: Required<Pick<MotionRenderHostOptions, 'jobs' | 'mainWindow'>> &
    Omit<MotionRenderHostOptions, 'jobs' | 'mainWindow'>;
  private loadUrl: (jobId: string) => string;
  private createWindow: RenderWindowFactory;

  constructor(options: MotionRenderHostOptions) {
    this.options = options;
    this.loadUrl = options.loadUrl ?? defaultLoadUrl;
    this.createWindow = options.createWindow ?? defaultCreateWindow;
  }

  get activeJobId(): string | null {
    for (const jobId of this.windows.keys()) return jobId;
    return null;
  }

  async start(request: MotionExportStartRequest): Promise<MotionExportStartResult> {
    const settings = resolveMotionExportSettings(request.presetId, request.document.meta.output);
    if (path.extname(request.outputPath).toLowerCase() !== settings.extension) {
      throw new MotionExportHostError(
        `This preset writes a ${settings.extension} file.`,
        'MOTION_EXPORT_EXTENSION_MISMATCH',
      );
    }
    const availableAssetIds = await this.options.availableAssetIds?.(request.projectId);
    const issues = preflightMotionExport(request.document, {
      range: request.range,
      container: settings.container,
      ...(availableAssetIds ? { availableAssetIds } : {}),
    });
    const blocking = issues.filter((issue) => issue.severity === 'blocking');
    if (blocking.length > 0) {
      throw new MotionExportHostError(blocking[0].message, blocking[0].code, issues);
    }

    const job = await this.options.jobs.begin({
      projectId: request.projectId,
      document: request.document,
      outputPath: request.outputPath,
      range: request.range,
      fps: settings.fps,
      presetId: settings.presetId,
    });

    let window: BrowserWindow | undefined;
    try {
      window = this.createWindow({ width: settings.width, height: settings.height });
      this.windows.set(job.id, window);
      this.attachWindow(job.id, window);
      await window.loadURL(this.loadUrl(job.id));
    } catch (error) {
      await this.options.jobs.fail(job.id, error).catch(() => undefined);
      window?.destroy();
      this.windows.delete(job.id);
      throw new MotionExportHostError(
        `Could not start the export renderer: ${error instanceof Error ? error.message : String(error)}`,
        'MOTION_EXPORT_WINDOW_FAILED',
        issues,
      );
    }

    this.publish(this.options.jobs.progress(job.id, 'prepare', 0));
    return { jobId: job.id, outputPath: job.outputPath, frameCount: job.frameCount, settings };
  }

  async startStill(request: MotionStillStartRequest): Promise<MotionStillResult> {
    const targetSceneId = request.sceneId ?? request.document.activeSceneId;
    const scene = request.document.scenes.find((s) => s.id === targetSceneId);
    if (!scene) {
      throw new MotionExportHostError(
        `Scene "${targetSceneId}" is not present in this project.`,
        'MOTION_PREVIEW_SCENE_MISSING',
      );
    }

    const duration = Math.max(0, scene.timeline.duration);
    const time = Math.min(Math.max(0, request.time ?? 0), duration);
    const outW = Math.max(2, request.document.meta.output.width || 1920);
    const outH = Math.max(2, request.document.meta.output.height || 1080);
    const targetWidth = Math.min(1920, Math.max(160, Math.round(request.width ?? 960)));
    const scale = Math.min(targetWidth / outW, 1920 / outH);
    const width = Math.max(2, Math.round((outW * scale) / 2) * 2);
    const height = Math.max(2, Math.round((outH * scale) / 2) * 2);

    const jobId = `rnd_${randomBytes(12).toString('hex')}`;
    const snapshotDoc: MotionDocument = {
      ...request.document,
      activeSceneId: scene.id,
    };

    const timeoutMs = request.timeoutMs ?? 20_000;
    return new Promise<MotionStillResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        const entry = this.stillJobs.get(jobId);
        if (!entry) return;
        this.stillJobs.delete(jobId);
        this.destroyWindow(jobId);
        entry.reject(
          new MotionExportHostError(
            `Still preview render timed out after ${timeoutMs}ms.`,
            'MOTION_PREVIEW_TIMEOUT',
          ),
        );
      }, timeoutMs);

      this.stillJobs.set(jobId, {
        projectId: request.projectId,
        sceneId: scene.id,
        time,
        width,
        height,
        document: snapshotDoc,
        resolve,
        reject,
        timer,
        completing: false,
      });

      let win: BrowserWindow | undefined;
      try {
        win = this.createWindow({ width, height });
        this.windows.set(jobId, win);
        this.attachStillWindow(jobId, win);
        void win.loadURL(this.loadUrl(jobId)).catch((err: unknown) => {
          void this.failStill(
            jobId,
            `Could not load preview renderer: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      } catch (error) {
        clearTimeout(timer);
        this.stillJobs.delete(jobId);
        win?.destroy();
        this.windows.delete(jobId);
        reject(
          new MotionExportHostError(
            `Could not start the preview renderer: ${error instanceof Error ? error.message : String(error)}`,
            'MOTION_PREVIEW_WINDOW_FAILED',
          ),
        );
      }
    });
  }

  async completeStill(frame: MotionPreviewFramePayload, senderId: number): Promise<void> {
    const entry = this.stillJobs.get(frame.jobId);
    if (!entry) {
      throw new MotionExportHostError('The preview job no longer exists.', 'MOTION_EXPORT_JOB_NOT_FOUND');
    }
    const win = this.windows.get(frame.jobId);
    if (!win || win.isDestroyed() || win.webContents.id !== senderId) {
      throw new MotionExportHostError('This window does not own the preview job.', 'MOTION_EXPORT_SENDER_REJECTED');
    }
    if (entry.completing) {
      throw new MotionExportHostError('The preview frame is already being saved.', 'MOTION_PREVIEW_FRAME_DUPLICATE');
    }
    if (
      frame.data.byteLength > MAX_PREVIEW_PNG_BYTES ||
      frame.width !== entry.width ||
      frame.height !== entry.height ||
      !isValidPngFrame(frame.data, frame.width, frame.height)
    ) {
      const error = new MotionExportHostError(
        'The preview frame was not a valid PNG with the expected dimensions, or exceeded the 32 MB limit.',
        'MOTION_PREVIEW_FRAME_INVALID',
      );
      this.failStill(frame.jobId, error.message, error.code);
      throw error;
    }
    entry.completing = true;

    const safeProjectId = entry.projectId.replace(/[^A-Za-z0-9_-]/g, '_') || 'untitled';
    const fileName = `${frame.jobId}.png`;
    const dir = path.join(app.getPath('userData'), 'motion-previews', safeProjectId);
    const filePath = path.join(dir, fileName);
    const temporaryPath = `${filePath}.tmp`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(temporaryPath, frame.data);
      await rename(temporaryPath, filePath);
    } catch (cause) {
      await rm(temporaryPath, { force: true }).catch(() => undefined);
      const message = cause instanceof Error ? cause.message : String(cause);
      this.failStill(
        frame.jobId,
        `Could not save the preview PNG: ${message}`,
        'MOTION_PREVIEW_WRITE_FAILED',
      );
      throw new MotionExportHostError(
        `Could not save the preview PNG: ${message}`,
        'MOTION_PREVIEW_WRITE_FAILED',
      );
    }

    if (this.stillJobs.get(frame.jobId) !== entry) {
      await rm(filePath, { force: true }).catch(() => undefined);
      throw new MotionExportHostError(
        'The preview job ended before the PNG finished saving.',
        'MOTION_EXPORT_JOB_NOT_FOUND',
      );
    }
    clearTimeout(entry.timer);
    this.stillJobs.delete(frame.jobId);
    this.destroyWindow(frame.jobId);

    entry.resolve({
      url: motionPreviewUrl(safeProjectId, fileName),
      filePath,
      width: frame.width,
      height: frame.height,
      sceneId: entry.sceneId,
      time: entry.time,
    });
  }

  async payload(jobId: string, senderId: number): Promise<MotionRenderJobPayload> {
    const still = this.stillJobs.get(jobId);
    if (still) {
      const win = this.windows.get(jobId);
      if (!win || win.isDestroyed() || win.webContents.id !== senderId) {
        throw new MotionExportHostError('This window does not own the preview job.', 'MOTION_EXPORT_SENDER_REJECTED');
      }
      return {
        jobId,
        mode: 'still',
        stillTime: still.time,
        document: still.document,
        settings: {
          width: still.width,
          height: still.height,
          fps: still.document.meta.output.fps || 30,
          bitrate: 0,
          extension: '.mp4',
          container: 'mp4',
          codecs: [],
        },
        range: {
          start: 0,
          end: Math.max(0.04, still.document.scenes.find((s) => s.id === still.sceneId)?.timeline.duration ?? 1),
          sequence: false,
        },
        frameCount: 1,
      };
    }

    const job = this.requireSender(jobId, senderId);
    const snapshot = JSON.parse(await this.options.jobs.getSnapshot(jobId)) as MotionDocument;
    const settings = resolveMotionExportSettings(job.presetId ?? 'launch-1080p', snapshot.meta.output);
    return {
      jobId,
      document: snapshot,
      settings: {
        width: settings.width,
        height: settings.height,
        fps: settings.fps,
        bitrate: settings.bitrate,
        extension: settings.extension,
        container: settings.container,
        codecs: settings.codecs,
      },
      range: job.range,
      frameCount: job.frameCount,
    };
  }

  async writeChunk(chunk: MotionExportChunk, senderId: number): Promise<void> {
    this.requireSender(chunk.jobId, senderId);
    await this.options.jobs.writeChunk(chunk.jobId, chunk.data, chunk.position);
  }

  reportProgress(request: MotionExportProgressRequest, senderId: number): MotionRenderProgress {
    this.requireSender(request.jobId, senderId);
    const progress = this.options.jobs.progress(request.jobId, request.phase, request.frame ?? 0);
    this.publish(progress);
    return progress;
  }

  async complete(jobId: string, senderId: number): Promise<MotionRenderJob> {
    const job = this.requireSender(jobId, senderId);
    const completed = await this.options.jobs.complete(jobId);
    this.destroyWindow(jobId);
    this.publish({ jobId, phase: 'done', frame: job.frameCount, frameCount: job.frameCount, fraction: 1 });
    return completed;
  }

  async fail(jobId: string, message: string, senderId?: number): Promise<MotionRenderJob | undefined> {
    if (this.stillJobs.has(jobId)) {
      if (senderId !== undefined) {
        const win = this.windows.get(jobId);
        if (!win || win.isDestroyed() || win.webContents.id !== senderId) {
          throw new MotionExportHostError('This window does not own the preview job.', 'MOTION_EXPORT_SENDER_REJECTED');
        }
      }
      this.failStill(jobId, message);
      return undefined;
    }
    if (senderId !== undefined) this.requireSender(jobId, senderId);
    const failed = await this.options.jobs.fail(jobId, new Error(message)).catch(() => undefined);
    this.destroyWindow(jobId);
    if (failed) {
      this.publish({ jobId, phase: 'failed', frame: failed.frame, frameCount: failed.frameCount, fraction: failed.frameCount ? failed.frame / failed.frameCount : 0, error: failed.error });
    }
    return failed;
  }

  /** Editor-initiated cancel; the renderer sees the flag and exits on its own. */
  async cancel(jobId: string): Promise<MotionRenderJob | undefined> {
    const job = this.options.jobs.get(jobId);
    if (!job || ['done', 'failed', 'cancelled'].includes(job.phase)) return undefined;
    this.windows.get(jobId)?.webContents.send('motion:export-cancel-requested', { jobId });
    const cancelled = await this.options.jobs.cancel(jobId).catch(() => undefined);
    this.destroyWindow(jobId);
    if (cancelled) {
      this.publish({ jobId, phase: 'cancelled', frame: cancelled.frame, frameCount: cancelled.frameCount, fraction: cancelled.frameCount ? cancelled.frame / cancelled.frameCount : 0 });
    }
    return cancelled;
  }

  /** App shutdown: close windows without leaving a job appearing to run. */
  async dispose(): Promise<void> {
    const jobIds = [...this.windows.keys()];
    for (const jobId of jobIds) {
      if (this.stillJobs.has(jobId)) {
        this.failStill(jobId, 'Motion preview renderer closed during app shutdown.');
      } else {
        await this.cancel(jobId);
      }
    }
    for (const window of this.windows.values()) window.destroy();
    this.windows.clear();
  }

  private failStill(
    jobId: string,
    message: string,
    code = 'MOTION_PREVIEW_FAILED',
  ): void {
    const entry = this.stillJobs.get(jobId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.stillJobs.delete(jobId);
    this.destroyWindow(jobId);
    entry.reject(new MotionExportHostError(message, code));
  }

  private attachStillWindow(jobId: string, window: BrowserWindow): void {
    window.on('closed', () => {
      this.windows.delete(jobId);
      if (this.stillJobs.has(jobId)) {
        this.failStill(jobId, 'The preview window closed before the frame completed.');
      }
    });
    window.webContents.on('render-process-gone', (_event: unknown, details: { reason: string }) => {
      this.failStill(jobId, `The preview renderer stopped (${details.reason}).`);
    });
  }

  private attachWindow(jobId: string, window: BrowserWindow): void {
    window.on('closed', () => {
      this.windows.delete(jobId);
      const job = this.options.jobs.get(jobId);
      if (job && !['done', 'failed', 'cancelled'].includes(job.phase)) {
        void this.options.jobs.fail(jobId, new Error('The export window closed before the render completed.')).then((failed) => {
          this.publish({ jobId, phase: 'failed', frame: failed.frame, frameCount: failed.frameCount, fraction: 0, ...(failed.error ? { error: failed.error } : {}) });
        });
      }
    });
    window.webContents.on('render-process-gone', (_event: unknown, details: { reason: string }) => {
      void this.fail(jobId, `The export renderer stopped (${details.reason}).`).catch(() => undefined);
    });
  }

  private requireSender(jobId: string, senderId: number): MotionRenderJob {
    const job = this.options.jobs.get(jobId);
    if (!job) {
      throw new MotionExportHostError('The export job no longer exists.', 'MOTION_EXPORT_JOB_NOT_FOUND');
    }
    const window = this.windows.get(jobId);
    if (!window || window.isDestroyed() || window.webContents.id !== senderId) {
      throw new MotionExportHostError('This window does not own the export job.', 'MOTION_EXPORT_SENDER_REJECTED');
    }
    return job;
  }

  private destroyWindow(jobId: string): void {
    const window = this.windows.get(jobId);
    this.windows.delete(jobId);
    if (window && !window.isDestroyed()) window.destroy();
  }

  private publish(progress: MotionRenderProgress): void {
    const target = this.options.mainWindow();
    if (target && !target.isDestroyed()) target.webContents.send('motion:export-progress', progress);
  }
}

export function toMotionExportError(error: unknown): { code: string; message: string; issues?: MotionPreflightIssue[] } {
  if (error instanceof MotionExportHostError) {
    return { code: error.code, message: error.message, ...(error.issues.length ? { issues: error.issues } : {}) };
  }
  if (error instanceof MotionExportProtocolError) return { code: error.code, message: error.message };
  return { code: 'MOTION_EXPORT_FAILED', message: error instanceof Error ? error.message : String(error) };
}
