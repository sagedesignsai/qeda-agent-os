/**
 * main/studio-media-rehome.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Keep project-local Studio paths valid when a take changes owner.
 *
 * Deleting a project re-homes its takes to the Inbox, another project, or a
 * detached state. The database only changes `project_id`, so project-relative
 * paths must be moved to the destination showcase folder and rewritten at the
 * same time. This module does that before the project row is removed.
 *
 * Destination rules:
 *   - another project → files move under its `showcase/` folder and paths stay
 *     project-relative;
 *   - detached → files move under `userData/studio/<takeId>/` and paths become
 *     absolute, because there is no project root to resolve against;
 *   - deleted → take rows and the project's showcase folder are removed.
 *
 * File moves are synchronous on purpose: the project deletion API is
 * synchronous and its tests depend on that. A delete is an explicit,
 * user-confirmed operation, and moving within the same userData volume is a
 * rename rather than a copy in the common case.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

import {
  getShowcaseProjectDir,
  resolveShowcaseStoredPath,
  toShowcaseStoredPath,
} from './studio-project-media.js';
import { getDb } from './db/client.js';
import { isAbsoluteMediaPath, normalizeMediaPath } from '../lib/studio/media-paths.js';
import type { StudioMediaAsset } from '../lib/studio/types.js';

const PATH_KEYS = new Set([
  'videoPath',
  'audioPath',
  'mouseEventsPath',
  'optimizedPath',
  'filmstripPath',
  'waveformPath',
  'filePath',
  'srcPath',
]);

interface RawStudioTakeRow {
  id: string;
  project_id: string | null;
  video_path: string | null;
  audio_path: string | null;
  mouse_events_path: string | null;
  optimized_path: string | null;
  filmstrip_path: string | null;
  waveform_path: string | null;
  media_assets_json: string | null;
  scenes_json: string | null;
  tracks_json: string | null;
  overlays_json: string | null;
}

export interface StudioTakeRehomeInput {
  fromProjectId: string;
  /** Destination project, or null to detach the takes from any project. */
  toProjectId?: string | null;
  /** Delete the takes and their project showcase instead of moving them. */
  deleteFiles?: boolean;
}

export interface StudioTakeRehomeResult {
  takes: number;
  files: number;
  warnings: number;
}

interface RelocationContext {
  fromProjectId: string;
  toProjectId: string | null;
  sourceRoot: string;
  destinationRoot: string;
  detach: boolean;
  result: StudioTakeRehomeResult;
  /** Files already moved for this take, so shared paths are not moved twice. */
  moves: Map<string, string>;
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Move one file, refusing to silently overwrite an existing destination. */
function moveFile(sourcePath: string, destinationPath: string): boolean {
  if (path.resolve(sourcePath) === path.resolve(destinationPath)) return true;
  if (!existsSync(sourcePath)) return false;

  mkdirSync(path.dirname(destinationPath), { recursive: true });
  try {
    renameSync(sourcePath, destinationPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    // Cross-device: copy then remove the source. The destination is already
    // unique, so a plain copy is safe here.
    copyFileSync(sourcePath, destinationPath);
    unlinkSync(sourcePath);
    return true;
  }
}

function uniqueDestination(root: string, relativePath: string): string {
  const normalized = normalizeMediaPath(relativePath);
  const base = path.join(root, ...normalized.split('/'));
  if (!existsSync(base)) return base;

  const extension = path.extname(base);
  const stem = base.slice(0, base.length - extension.length) || 'media';
  for (let index = 2; index < 1000; index++) {
    const candidate = `${stem}-${index}${extension}`;
    if (!existsSync(candidate)) return candidate;
  }
  throw new Error(`No free file name for ${relativePath}.`);
}

/**
 * Move a stored path to the destination and return the stored form for that
 * destination. Absolute paths outside the source showcase are external files
 * and are left untouched.
 */
function relocateStoredPath(
  context: RelocationContext,
  storedPath: string | null,
  mode: 'stored' | 'absolute',
): string | null {
  if (!storedPath) return storedPath;

  const resolved = resolveShowcaseStoredPath(context.fromProjectId, storedPath);
  if (!resolved) return storedPath;

  const alreadyMoved = context.moves.get(resolved);
  if (alreadyMoved) {
    if (mode === 'absolute' || context.detach) return alreadyMoved;
    return (
      toShowcaseStoredPath(context.toProjectId, alreadyMoved) ?? alreadyMoved
    );
  }

  const relativeInsideSource = !isAbsoluteMediaPath(storedPath)
    ? normalizeMediaPath(storedPath)
    : isInside(context.sourceRoot, resolved)
      ? normalizeMediaPath(path.relative(context.sourceRoot, resolved))
      : null;

  // External absolute files (legacy imports, overlays from elsewhere) stay put.
  if (!relativeInsideSource) return storedPath;

  const destination = uniqueDestination(
    context.destinationRoot,
    relativeInsideSource,
  );
  if (!moveFile(resolved, destination)) {
    // The file was already missing; keep the stored path so a broken reference
    // does not become a different broken reference.
    context.result.warnings++;
    return storedPath;
  }

  context.result.files++;
  context.moves.set(resolved, destination);

  if (mode === 'absolute' || context.detach) {
    return path.resolve(destination);
  }
  return (
    toShowcaseStoredPath(context.toProjectId, destination) ??
    path.resolve(destination)
  );
}

function rewriteJsonPaths(
  context: RelocationContext,
  value: unknown,
  mode: 'stored' | 'absolute',
): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => rewriteJsonPaths(context, entry, mode));
  }
  if (!value || typeof value !== 'object') return value;

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (PATH_KEYS.has(key) && typeof entry === 'string') {
      result[key] = relocateStoredPath(context, entry, mode) ?? entry;
    } else {
      result[key] = rewriteJsonPaths(context, entry, mode);
    }
  }
  return result;
}

function rewriteMediaAssets(
  context: RelocationContext,
  assets: StudioMediaAsset[],
): StudioMediaAsset[] {
  return assets.map((asset) => {
    const relocated: StudioMediaAsset = {
      ...asset,
      path:
        relocateStoredPath(context, asset.path, 'stored') ?? asset.path,
      webPath:
        relocateStoredPath(context, asset.webPath ?? null, 'stored') ??
        asset.webPath,
    };
    if (context.toProjectId) {
      relocated.projectId = context.toProjectId;
    } else {
      delete relocated.projectId;
    }
    return relocated;
  });
}

function parseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function rehomeTake(
  row: RawStudioTakeRow,
  context: RelocationContext,
): void {
  const videoPath = relocateStoredPath(context, row.video_path, 'stored');
  const audioPath = relocateStoredPath(context, row.audio_path, 'stored');
  const mouseEventsPath = relocateStoredPath(
    context,
    row.mouse_events_path,
    'stored',
  );
  const optimizedPath = relocateStoredPath(
    context,
    row.optimized_path,
    'stored',
  );
  const filmstripPath = relocateStoredPath(
    context,
    row.filmstrip_path,
    'stored',
  );
  const waveformPath = relocateStoredPath(
    context,
    row.waveform_path,
    'stored',
  );

  const assets = parseJson(row.media_assets_json);
  const mediaAssets = Array.isArray(assets)
    ? rewriteMediaAssets(context, assets as StudioMediaAsset[])
    : null;

  const scenes = parseJson(row.scenes_json);
  const tracks = parseJson(row.tracks_json);
  const overlays = parseJson(row.overlays_json);

  getDb()
    .prepare(
      `UPDATE studio_takes
          SET project_id = ?,
              video_path = ?,
              audio_path = ?,
              mouse_events_path = ?,
              optimized_path = ?,
              filmstrip_path = ?,
              waveform_path = ?,
              media_assets_json = ?,
              scenes_json = ?,
              tracks_json = ?,
              overlays_json = ?,
              updated_at = unixepoch()
        WHERE id = ?`,
    )
    .run(
      context.toProjectId,
      videoPath,
      audioPath,
      mouseEventsPath,
      optimizedPath,
      filmstripPath,
      waveformPath,
      mediaAssets ? JSON.stringify(mediaAssets) : row.media_assets_json,
      scenes ? JSON.stringify(rewriteJsonPaths(context, scenes, 'absolute')) : row.scenes_json,
      tracks ? JSON.stringify(rewriteJsonPaths(context, tracks, 'absolute')) : row.tracks_json,
      overlays
        ? JSON.stringify(rewriteJsonPaths(context, overlays, 'absolute'))
        : row.overlays_json,
      row.id,
    );
  context.result.takes++;
}

/** Remove a project's now-empty showcase after its takes moved away. */
function pruneEmptyShowcase(projectId: string): void {
  const root = getShowcaseProjectDir(projectId);
  for (const subdirectory of ['recordings', 'media', 'transcoded']) {
    const directory = path.join(root, subdirectory);
    if (!existsSync(directory)) continue;
    try {
      rmSync(directory, { recursive: false });
    } catch {
      // Not empty; another take still uses it.
    }
  }
  try {
    rmSync(root, { recursive: false });
  } catch {
    // Still populated.
  }
}

/**
 * Move every take in a project to its new owner before disposal.
 *
 * Throws when an unexpected filesystem error prevents a move, so project
 * deletion can be aborted instead of leaving relative paths pointing at files
 * the app can no longer find.
 */
export function rehomeStudioTakesForProjectDisposal(
  input: StudioTakeRehomeInput,
): StudioTakeRehomeResult {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, project_id, video_path, audio_path, mouse_events_path,
              optimized_path, filmstrip_path, waveform_path,
              media_assets_json, scenes_json, tracks_json, overlays_json
         FROM studio_takes
        WHERE project_id = ?`,
    )
    .all(input.fromProjectId) as RawStudioTakeRow[];

  const result: StudioTakeRehomeResult = {
    takes: 0,
    files: 0,
    warnings: 0,
  };

  if (rows.length === 0) return result;

  if (input.deleteFiles) {
    db.prepare('DELETE FROM studio_takes WHERE project_id = ?').run(
      input.fromProjectId,
    );
    rmSync(getShowcaseProjectDir(input.fromProjectId), {
      recursive: true,
      force: true,
    });
    result.takes = rows.length;
    return result;
  }

  const toProjectId = input.toProjectId ?? null;
  const sourceRoot = path.resolve(getShowcaseProjectDir(input.fromProjectId));
  const destinationRoot = toProjectId
    ? path.resolve(getShowcaseProjectDir(toProjectId))
    : path.join(app.getPath('userData'), 'studio');

  mkdirSync(destinationRoot, { recursive: true });

  for (const row of rows) {
    const takeRoot = toProjectId
      ? destinationRoot
      : path.join(destinationRoot, row.id);
    rehomeTake(row, {
      fromProjectId: input.fromProjectId,
      toProjectId,
      sourceRoot,
      destinationRoot: takeRoot,
      detach: !toProjectId,
      result,
      moves: new Map(),
    });
  }

  pruneEmptyShowcase(input.fromProjectId);
  return result;
}
