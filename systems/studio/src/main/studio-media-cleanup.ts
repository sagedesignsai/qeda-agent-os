import { getStudioHost } from './host.js';
/**
 * main/studio-media-cleanup.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Remove a deleted take's project-local files without deleting media another
 * take still uses.
 *
 * A take owns its recording, but media-pool files can be referenced by more
 * than one take in the same project. Cleanup therefore gathers every path the
 * deleted take referenced, removes the row first, then deletes only paths that
 * no remaining take references. External files outside the project showcase
 * are never touched.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  getShowcaseProjectDir,
  resolveShowcaseStoredPath,
} from './studio-project-media.js';
import type { StudioMediaAsset, StudioTake } from '../lib/types.js';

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

interface RawStudioTakeMediaRow {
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

interface MediaReferenceSource {
  projectId: string | null;
  videoPath?: string | null;
  audioPath?: string | null;
  mouseEventsPath?: string | null;
  optimizedPath?: string | null;
  filmstripPath?: string | null;
  waveformPath?: string | null;
  mediaAssets?: StudioMediaAsset[];
  scenes?: unknown;
  tracks?: unknown;
  overlays?: unknown;
}

function addPath(
  paths: Set<string>,
  projectId: string | null,
  storedPath: string | null | undefined,
): void {
  if (!storedPath) return;
  const resolved = resolveShowcaseStoredPath(projectId, storedPath);
  if (resolved) paths.add(path.resolve(resolved));
}

function collectJsonPaths(
  paths: Set<string>,
  projectId: string | null,
  value: unknown,
): void {
  if (Array.isArray(value)) {
    for (const entry of value) collectJsonPaths(paths, projectId, entry);
    return;
  }
  if (!value || typeof value !== 'object') return;

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (PATH_KEYS.has(key) && typeof entry === 'string') {
      addPath(paths, projectId, entry);
    } else {
      collectJsonPaths(paths, projectId, entry);
    }
  }
}

function collectReferenceSource(
  paths: Set<string>,
  source: MediaReferenceSource,
): void {
  addPath(paths, source.projectId, source.videoPath);
  addPath(paths, source.projectId, source.audioPath);
  addPath(paths, source.projectId, source.mouseEventsPath);
  addPath(paths, source.projectId, source.optimizedPath);
  addPath(paths, source.projectId, source.filmstripPath);
  addPath(paths, source.projectId, source.waveformPath);

  for (const asset of source.mediaAssets ?? []) {
    const owner = asset.projectId ?? source.projectId;
    addPath(paths, owner, asset.path);
    addPath(paths, owner, asset.webPath);
  }

  collectJsonPaths(paths, source.projectId, source.scenes);
  collectJsonPaths(paths, source.projectId, source.tracks);
  collectJsonPaths(paths, source.projectId, source.overlays);
}

function parseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function rowToReferenceSource(row: RawStudioTakeMediaRow): MediaReferenceSource {
  const assets = parseJson(row.media_assets_json);
  return {
    projectId: row.project_id,
    videoPath: row.video_path,
    audioPath: row.audio_path,
    mouseEventsPath: row.mouse_events_path,
    optimizedPath: row.optimized_path,
    filmstripPath: row.filmstrip_path,
    waveformPath: row.waveform_path,
    mediaAssets: Array.isArray(assets)
      ? (assets as StudioMediaAsset[])
      : undefined,
    scenes: parseJson(row.scenes_json),
    tracks: parseJson(row.tracks_json),
    overlays: parseJson(row.overlays_json),
  };
}

function collectReferencedPaths(): Set<string> {
  const rows = getStudioHost().getDb()
    .prepare(
      `SELECT project_id, video_path, audio_path, mouse_events_path,
              optimized_path, filmstrip_path, waveform_path,
              media_assets_json, scenes_json, tracks_json, overlays_json
         FROM studio_takes`,
    )
    .all() as RawStudioTakeMediaRow[];

  const paths = new Set<string>();
  for (const row of rows) collectReferenceSource(paths, rowToReferenceSource(row));
  return paths;
}

function takeToReferenceSource(take: StudioTake): MediaReferenceSource {
  return {
    projectId: take.projectId,
    videoPath: take.videoPath,
    audioPath: take.audioPath,
    mouseEventsPath: take.mouseEventsPath,
    optimizedPath: take.optimizedPath,
    filmstripPath: take.filmstripPath,
    waveformPath: take.waveformPath,
    mediaAssets: take.mediaAssets,
    scenes: take.scenes,
    tracks: take.tracks,
    overlays: take.overlays,
  };
}

async function pruneEmptyDirectories(projectId: string): Promise<void> {
  const root = getShowcaseProjectDir(projectId);
  for (const subdirectory of ['recordings', 'media', 'transcoded']) {
    try {
      await fs.rmdir(path.join(root, subdirectory));
    } catch {
      // Missing or non-empty.
    }
  }
  try {
    await fs.rmdir(root);
  } catch {
    // Still holds media.
  }
}

/**
 * Delete the files of a take that was just removed from the database.
 *
 * Must run AFTER the row is deleted so its own references do not keep every
 * file alive. Returns the number of files removed.
 */
export async function deleteOrphanedStudioTakeFiles(
  take: StudioTake,
): Promise<number> {
  if (!take.projectId) return 0;

  const root = path.resolve(getShowcaseProjectDir(take.projectId));
  const candidates = new Set<string>();
  collectReferenceSource(candidates, takeToReferenceSource(take));

  const referenced = collectReferencedPaths();
  let removed = 0;

  for (const candidate of candidates) {
    const relative = path.relative(root, candidate);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      // External original, or already outside this project's showcase.
      continue;
    }
    if (referenced.has(candidate)) continue;

    try {
      await fs.rm(candidate, { force: true });
      removed++;
    } catch {
      // Best effort; a locked/missing file must not fail the delete.
    }
  }

  if (removed > 0) await pruneEmptyDirectories(take.projectId);
  return removed;
}
