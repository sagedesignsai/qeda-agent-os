import { getStudioHost, type Project } from './host.js';
/**
 * main/studio-project-media.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Project-local storage for Showcase Studio media.
 *
 * Everything a project needs lives inside one folder:
 *
 *   userData/projects/<projectId>/showcase/
 *     ├── recordings/   screen and camera captures
 *     ├── media/        imported videos, audio, and images (copied, never moved)
 *     └── transcoded/   web-safe H.264/AAC derivatives
 *
 * The database stores paths relative to that folder (`recordings/…`,
 * `media/…`, `transcoded/…`) so a project can be moved or copied between
 * machines.  Legacy assets still carry absolute paths and keep working: a
 * relative path is only resolved when the asset has an owning project.
 *
 * Taking a recording out of the global `userData/studio` folder is what makes
 * recordings belong to the project they were captured in, and copying imports
 * is what lets Studio transcode or clean a file without touching the user's
 * original.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { constants } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  isAbsoluteMediaPath,
  isSafeRelativeMediaPath,
  normalizeMediaPath,
} from '../lib/media-paths.js';
import { transcodeStudioVideo } from './studio-export.js';

export const SHOWCASE_DIRECTORY = 'showcase';
export const RECORDINGS_DIRECTORY = 'recordings';
export const MEDIA_DIRECTORY = 'media';
export const TRANSCODED_DIRECTORY = 'transcoded';

export interface ShowcaseDirectories {
  root: string;
  recordings: string;
  media: string;
  transcoded: string;
}

/** Root of a project's Showcase storage. */
export function getShowcaseProjectDir(projectId: string): string {
  return path.join(
    getStudioHost().getUserDataPath(),
    'projects',
    projectId,
    SHOWCASE_DIRECTORY,
  );
}

/** Screen and camera captures that belong to a project. */
export function getRecordingsDir(projectId: string): string {
  return path.join(getShowcaseProjectDir(projectId), RECORDINGS_DIRECTORY);
}

/** Imported source files copied into the project. */
export function getMediaDir(projectId: string): string {
  return path.join(getShowcaseProjectDir(projectId), MEDIA_DIRECTORY);
}

/** Web-safe derivatives generated from imports. */
export function getTranscodedDir(projectId: string): string {
  return path.join(getShowcaseProjectDir(projectId), TRANSCODED_DIRECTORY);
}

/** Create the showcase folder tree the first time media is added. */
export async function ensureShowcaseDirectories(
  projectId: string,
): Promise<ShowcaseDirectories> {
  const directories: ShowcaseDirectories = {
    root: getShowcaseProjectDir(projectId),
    recordings: getRecordingsDir(projectId),
    media: getMediaDir(projectId),
    transcoded: getTranscodedDir(projectId),
  };
  await Promise.all([
    fs.mkdir(directories.root, { recursive: true }),
    fs.mkdir(directories.recordings, { recursive: true }),
    fs.mkdir(directories.media, { recursive: true }),
    fs.mkdir(directories.transcoded, { recursive: true }),
  ]);
  return directories;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve a stored path to an absolute one, refusing traversal.
 *
 * Absolute paths are returned as-is so legacy projects keep opening. A
 * relative path requires an owning project; without one there is no root to
 * resolve against, so the caller gets `null` rather than a wrong guess.
 */
export function resolveShowcaseStoredPath(
  projectId: string | null | undefined,
  storedPath: string | null | undefined,
): string | null {
  if (!storedPath) return null;
  if (isAbsoluteMediaPath(storedPath)) return storedPath;
  if (!projectId || !isSafeRelativeMediaPath(storedPath)) return null;

  const root = path.resolve(getShowcaseProjectDir(projectId));
  const resolved = path.resolve(root, ...normalizeMediaPath(storedPath).split('/'));
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  return resolved;
}

/**
 * Convert an absolute path inside the project showcase folder to a stored
 * relative path. Paths outside the folder (or non-absolute paths) are kept
 * unchanged so legacy/external assets do not silently change location.
 */
export function toShowcaseStoredPath(
  projectId: string | null | undefined,
  absolutePath: string | null | undefined,
): string | null {
  if (!absolutePath) return absolutePath ?? null;
  if (!projectId || !isAbsoluteMediaPath(absolutePath)) return absolutePath;

  const root = path.resolve(getShowcaseProjectDir(projectId));
  const resolved = path.resolve(absolutePath);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return absolutePath;
  }
  return normalizeMediaPath(relative);
}

/** Turn any display name into a file name that is safe on every platform. */
export function sanitizeMediaFileName(name: string): string {
  const base = path.basename(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim();
  return base && base !== '.' && base !== '..' ? base : 'media';
}

async function uniqueFilePath(dir: string, fileName: string): Promise<string> {
  const extension = path.extname(fileName);
  const stem = fileName.slice(0, fileName.length - extension.length) || 'media';
  let candidate = path.join(dir, fileName);
  for (let index = 2; await fileExists(candidate); index++) {
    candidate = path.join(dir, `${stem}-${index}${extension}`);
  }
  return candidate;
}

/** Copy a file without ever overwriting an existing project file. */
async function copyIntoProject(dir: string, sourcePath: string, fileName: string): Promise<string> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const target =
      attempt === 0
        ? path.join(dir, fileName)
        : await uniqueFilePath(dir, fileName);
    try {
      await fs.copyFile(sourcePath, target, constants.COPYFILE_EXCL);
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`Could not find a free file name for ${fileName}.`);
}

export interface ArchiveImportedMediaInput {
  projectId?: string | null;
  /** Absolute path selected, dropped, or downloaded by the user. */
  sourcePath: string;
  /** Used for the copy's name; defaults to the source file's name. */
  fileName?: string;
  /** Only videos get a web-safe derivative; audio/images are already usable. */
  kind?: 'video' | 'audio' | 'image';
}

export interface ArchivedImportedMedia {
  /** Relative when the project owns the file, otherwise absolute. */
  path: string;
  absolutePath: string;
  projectId?: string;
  /** Relative/absolute web-safe derivative, queued after the copy. */
  webPath?: string;
  /** False when the file was already part of the project showcase. */
  copied: boolean;
  sizeBytes: number;
}

async function fileSize(filePath: string): Promise<number> {
  try {
    return (await fs.stat(filePath)).size;
  } catch {
    return 0;
  }
}

/** Web-safe derivative path for a source in the project media folder. */
function webDerivativeTarget(
  projectId: string,
  sourceAbsolutePath: string,
  kind: 'video' | 'audio' | 'image' | undefined,
): { absolutePath: string; storedPath: string } | null {
  if (kind && kind !== 'video') return null;
  if (path.extname(sourceAbsolutePath).toLowerCase() === '.mp4') return null;
  const extension = path.extname(sourceAbsolutePath);
  const stem = path
    .basename(sourceAbsolutePath, extension)
    .replace(/[^a-zA-Z0-9._-]+/g, '-');
  const absolutePath = path.join(
    getTranscodedDir(projectId),
    `${stem || 'media'}-web.mp4`,
  );
  const storedPath = toShowcaseStoredPath(projectId, absolutePath);
  return storedPath ? { absolutePath, storedPath } : null;
}

const webTranscodes = new Map<string, Promise<void>>();

/**
 * Start an H.264/AAC derivative in the background.
 *
 * The asset stores `webPath` immediately, but the protocol handler checks the
 * file's existence before using it and falls back to the original. That keeps
 * preview responsive while ffmpeg works, and a failed transcode only leaves
 * the original to serve.
 */
export function queueWebTranscode(
  sourceAbsolutePath: string,
  targetAbsolutePath: string,
): void {
  if (webTranscodes.has(targetAbsolutePath)) return;

  const work = (async () => {
    // Re-adding an asset must not re-encode an existing derivative.
    if (await fileExists(targetAbsolutePath)) return;

    const tempPath = `${targetAbsolutePath}.tmp.mp4`;
    try {
      await fs.mkdir(path.dirname(targetAbsolutePath), { recursive: true });
      await transcodeStudioVideo({
        inputPath: sourceAbsolutePath,
        outputPath: tempPath,
        format: 'mp4',
        quality: 'medium',
      });
      await fs.rename(tempPath, targetAbsolutePath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      console.warn(
        '[studio] Could not create web-safe media:',
        targetAbsolutePath,
        error instanceof Error ? error.message : error,
      );
    } finally {
      webTranscodes.delete(targetAbsolutePath);
    }
  })();

  webTranscodes.set(targetAbsolutePath, work);
}

/** Wait for queued derivatives; used by migration and tests. */
export async function waitForWebTranscodes(): Promise<void> {
  await Promise.all(webTranscodes.values());
}

/**
 * Copy an imported file into the project's media folder.
 *
 * The original is left untouched. A file already inside the showcase folder
 * is not copied again, which keeps "add from project files" from duplicating
 * studio media. Assets without a project keep their absolute path so they
 * continue to work.
 */
export async function archiveImportedMedia(
  input: ArchiveImportedMediaInput,
): Promise<ArchivedImportedMedia> {
  const { sourcePath, projectId, kind } = input;

  if (!projectId) {
    return {
      path: sourcePath,
      absolutePath: sourcePath,
      copied: false,
      sizeBytes: await fileSize(sourcePath),
    };
  }

  await ensureShowcaseDirectories(projectId);

  const existingRelative = toShowcaseStoredPath(projectId, sourcePath);
  if (existingRelative && !isAbsoluteMediaPath(existingRelative)) {
    const absolutePath =
      resolveShowcaseStoredPath(projectId, existingRelative) ?? sourcePath;
    const webTarget = existingRelative.startsWith(`${MEDIA_DIRECTORY}/`)
      ? webDerivativeTarget(projectId, absolutePath, kind)
      : null;
    if (webTarget) queueWebTranscode(absolutePath, webTarget.absolutePath);
    return {
      path: existingRelative,
      absolutePath,
      projectId,
      webPath: webTarget?.storedPath,
      copied: false,
      sizeBytes: await fileSize(absolutePath),
    };
  }

  const fileName = sanitizeMediaFileName(
    input.fileName || path.basename(sourcePath),
  );
  const absolutePath = await copyIntoProject(
    getMediaDir(projectId),
    sourcePath,
    fileName,
  );
  const storedPath = toShowcaseStoredPath(projectId, absolutePath) ?? absolutePath;
  const webTarget = webDerivativeTarget(projectId, absolutePath, kind);
  if (webTarget) queueWebTranscode(absolutePath, webTarget.absolutePath);

  return {
    path: storedPath,
    absolutePath,
    projectId,
    webPath: webTarget?.storedPath,
    copied: true,
    sizeBytes: await fileSize(absolutePath),
  };
}

export interface PrepareTakeRecordingInput {
  takeId: string;
  projectId?: string | null;
  stream?: 'screen' | 'camera';
  now?: () => number;
}

export interface TakeRecordingTarget {
  absolutePath: string;
  /** Relative when the take belongs to a project, otherwise absolute. */
  storedPath: string;
  projectId?: string | null;
}

/**
 * Choose where a live capture chunk is written.
 *
 * A project take records into `showcase/recordings/recording-<timestamp>.webm`
 * so the capture belongs to the project being viewed. Takes without a project
 * keep the legacy global folder and absolute path.
 */
export async function prepareTakeRecordingFile(
  input: PrepareTakeRecordingInput,
): Promise<TakeRecordingTarget> {
  const stream = input.stream ?? 'screen';
  const now = input.now ?? Date.now;

  if (input.projectId) {
    await ensureShowcaseDirectories(input.projectId);
    const fileName =
      stream === 'camera'
        ? `camera-recording-${now()}.webm`
        : `recording-${now()}.webm`;
    const absolutePath = await uniqueFilePath(
      getRecordingsDir(input.projectId),
      fileName,
    );
    return {
      absolutePath,
      storedPath:
        toShowcaseStoredPath(input.projectId, absolutePath) ?? absolutePath,
      projectId: input.projectId,
    };
  }

  const dir = path.join(getStudioHost().getUserDataPath(), 'studio', input.takeId);
  await fs.mkdir(dir, { recursive: true });
  const absolutePath = path.join(
    dir,
    stream === 'camera' ? 'camera.webm' : 'recording.webm',
  );
  return { absolutePath, storedPath: absolutePath, projectId: null };
}

/**
 * Pick the file the media protocol should serve for an asset.
 *
 * Prefers a completed web-safe derivative, then the original. `null` means
 * neither path could be resolved, so the handler answers 404 rather than
 * serving an arbitrary file.
 */
export async function resolveMediaAssetServingPath(asset: {
  path: string;
  projectId?: string | null;
  webPath?: string;
}): Promise<string | null> {
  const original = resolveShowcaseStoredPath(asset.projectId, asset.path);
  if (!original) return null;

  const web = resolveShowcaseStoredPath(asset.projectId, asset.webPath);
  if (web && web !== original && (await fileExists(web))) return web;
  return original;
}
