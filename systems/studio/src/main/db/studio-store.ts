import { getStudioHost } from '../host.js';
/**
 * db/studio-store.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * SQLite storage and domain models for Studio: Showcase Generator.
 *
 * Persists recording takes, mouse telemetry references, cuts, zoom keyframes,
 * captions, canvas effects, media overlays, styling presets, and social release
 * kits. Tied optionally to projects via project_id.
 *
 * The JSON-array fields (cuts/zooms/captions/effects/overlays) mirror the
 * existing zoom/caption convention rather than a normalized child table; the
 * timeline is a projection of these arrays, not their owner.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  resolveShowcaseStoredPath,
  toShowcaseStoredPath,
} from '../studio-project-media.js';
import type {
  StudioClip,
  StudioCut,
  StudioZoom,
  StudioCaption,
  StudioCaptionWord,
  StudioEffect,
  StudioMediaAsset,
  StudioOverlay,
  StudioScene,
  StudioSequence,
  StudioTrack,
  StudioVideoCrop,
  StudioStyling,
  StudioSocialKit,
  MouseTrackerEvent,
  StudioTake,
  StudioTakeSummary,
  StudioMediaProbe,
} from '../../lib/studio-types.js';
import { DEFAULT_STUDIO_STYLING } from '../../lib/studio-types.js';

export type {
  StudioClip,
  StudioCut,
  StudioZoom,
  StudioCaption,
  StudioCaptionWord,
  StudioEffect,
  StudioMediaAsset,
  StudioOverlay,
  StudioScene,
  StudioSequence,
  StudioTrack,
  StudioVideoCrop,
  StudioStyling,
  StudioSocialKit,
  MouseTrackerEvent,
  StudioTake,
  StudioTakeSummary,
  StudioMediaProbe,
};
export { DEFAULT_STUDIO_STYLING };

interface StudioTakeRow {
  id: string;
  project_id: string | null;
  project_name: string | null;
  title: string;
  description: string | null;
  source_type: string;
  source_name: string | null;
  duration_ms: number;
  video_path: string;
  audio_path: string | null;
  mouse_events_path: string | null;
  cuts_json: string | null;
  zooms_json: string | null;
  captions_json: string | null;
  effects_json: string | null;
  overlays_json: string | null;
  video_crop_json: string | null;
  styling_json: string | null;
  social_kit_json: string | null;
  probe_json: string | null;
  optimized_path: string | null;
  filmstrip_path: string | null;
  waveform_path: string | null;
  media_ready_at: number | null;
  created_at: number;
  updated_at: number;
  // Multi-track project fields
  media_assets_json: string | null;
  tracks_json: string | null;
  scenes_json: string | null;
  active_scene_id: string | null;
  sequence_json: string | null;
  trace_programs_json: string | null;
  motion_programs_json: string | null;
}

function parseJsonSafe<T>(json: string | null, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

/**
 * DB readers resolve project-relative paths to absolute ones, and DB writers
 * convert paths inside the project showcase back to relative.  Legacy absolute
 * paths pass through both directions unchanged.
 */
function resolveStoredPath(
  projectId: string | null | undefined,
  value: string | null,
): string | null {
  return resolveShowcaseStoredPath(projectId, value) ?? value;
}

function storePath(
  projectId: string | null | undefined,
  value: string | null | undefined,
): string | null {
  return toShowcaseStoredPath(projectId, value) ?? value ?? null;
}

function resolveMediaAsset(
  projectId: string | null | undefined,
  asset: StudioMediaAsset,
): StudioMediaAsset {
  const owner = asset.projectId ?? projectId ?? undefined;
  return {
    ...asset,
    projectId: owner,
    path: resolveStoredPath(owner, asset.path) ?? asset.path,
    webPath:
      resolveStoredPath(owner, asset.webPath ?? null) ?? asset.webPath,
  };
}

function storeMediaAsset(
  projectId: string | null | undefined,
  asset: StudioMediaAsset,
): StudioMediaAsset {
  const owner = asset.projectId ?? projectId ?? undefined;
  return {
    ...asset,
    ...(owner ? { projectId: owner } : {}),
    path: storePath(owner, asset.path) ?? asset.path,
    webPath: storePath(owner, asset.webPath ?? null) ?? asset.webPath,
  };
}

function rowToTake(row: StudioTakeRow): StudioTake {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name,
    title: row.title,
    description: row.description,
    sourceType: (row.source_type as 'screen' | 'window') || 'screen',
    sourceName: row.source_name,
    durationMs: row.duration_ms,
    videoPath: resolveStoredPath(row.project_id, row.video_path) ?? '',
    audioPath: resolveStoredPath(row.project_id, row.audio_path),
    mouseEventsPath: resolveStoredPath(row.project_id, row.mouse_events_path),
    cuts: parseJsonSafe<StudioCut[]>(row.cuts_json, []),
    zooms: parseJsonSafe<StudioZoom[]>(row.zooms_json, []),
    captions: parseJsonSafe<StudioCaption[]>(row.captions_json, []),
    effects: parseJsonSafe<StudioEffect[]>(row.effects_json, []),
    overlays: parseJsonSafe<StudioOverlay[]>(row.overlays_json, []),
    videoCrop: parseJsonSafe<StudioVideoCrop | undefined>(
      row.video_crop_json,
      undefined,
    ),
    styling: parseJsonSafe<StudioStyling>(
      row.styling_json,
      DEFAULT_STUDIO_STYLING,
    ),
    socialKit: parseJsonSafe<StudioSocialKit | null>(row.social_kit_json, null),
    probeJson: row.probe_json,
    probe: parseJsonSafe<StudioMediaProbe | null>(row.probe_json, null),
    optimizedPath: resolveStoredPath(row.project_id, row.optimized_path),
    filmstripPath: resolveStoredPath(row.project_id, row.filmstrip_path),
    waveformPath: resolveStoredPath(row.project_id, row.waveform_path),
    mediaReadyAt: row.media_ready_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mediaAssets: parseJsonSafe<StudioMediaAsset[] | undefined>(
      row.media_assets_json,
      undefined,
    )?.map((asset) => resolveMediaAsset(row.project_id, asset)),
    tracks: parseJsonSafe<StudioTrack[] | undefined>(
      row.tracks_json,
      undefined,
    ),
    scenes: parseJsonSafe<StudioScene[] | undefined>(
      row.scenes_json,
      undefined,
    ),
    activeSceneId: row.active_scene_id ?? undefined,
    sequence: parseJsonSafe<StudioSequence | undefined>(
      row.sequence_json,
      undefined,
    ),
    tracePrograms: parseJsonSafe<StudioTake['tracePrograms']>(
      row.trace_programs_json,
      undefined,
    ),
    motionPrograms: parseJsonSafe<StudioTake['motionPrograms']>(
      row.motion_programs_json,
      undefined,
    ),
  };
}

export function listStudioTakes(
  projectId?: string | null,
  limit = 50,
  offset = 0,
): StudioTakeSummary[] {
  const db = getStudioHost().getDb();
  const pageSize = Number.isFinite(limit)
    ? Math.max(1, Math.min(100, Math.floor(limit)))
    : 50;
  const pageOffset = Number.isFinite(offset)
    ? Math.max(0, Math.floor(offset))
    : 0;
  const projection = `SELECT t.id, t.project_id, p.name AS project_name,
       t.title, t.description, t.source_type, t.source_name, t.duration_ms,
       t.video_path,
       CASE WHEN json_valid(t.cuts_json) THEN json_array_length(t.cuts_json)
            ELSE 0 END AS cut_count,
       CASE WHEN json_valid(t.zooms_json) THEN json_array_length(t.zooms_json)
            ELSE 0 END AS zoom_count,
       CASE WHEN json_valid(t.effects_json) THEN json_array_length(t.effects_json)
            ELSE 0 END AS effect_count,
       CASE WHEN json_valid(t.overlays_json) THEN json_array_length(t.overlays_json)
            ELSE 0 END AS overlay_count,
       -- FIX: Check if tracks_json is NOT NULL (explicitly saved) rather than just valid JSON
       -- Legacy takes have tracks_json = NULL; new multitrack has tracks_json = '[]' or more
       CASE WHEN t.tracks_json IS NOT NULL THEN 1 ELSE 0 END AS is_multi_track,
       CASE WHEN json_valid(t.scenes_json)
            THEN CASE WHEN json_array_length(t.scenes_json) > 0
                      THEN json_array_length(t.scenes_json) ELSE 1 END
            ELSE 1 END AS scene_count,
       CASE WHEN json_valid(t.scenes_json)
            THEN CASE WHEN json_array_length(t.scenes_json) > 0
                      THEN COALESCE((
                        SELECT SUM(MAX(1000, COALESCE(CAST(json_extract(s.value, '$.durationMs') AS INTEGER), 1000)))
                          FROM json_each(t.scenes_json) AS s
                      ), t.duration_ms)
                      ELSE t.duration_ms END
            ELSE t.duration_ms END AS story_duration_ms,
       t.created_at, t.updated_at
       FROM studio_takes t LEFT JOIN projects p ON p.id = t.project_id`;
  let rows: Array<{
    id: string;
    project_id: string | null;
    project_name: string | null;
    title: string;
    description: string | null;
    source_type: string;
    source_name: string | null;
    duration_ms: number;
    video_path: string | null;
    cut_count: number;
    zoom_count: number;
    effect_count: number;
    overlay_count: number;
    is_multi_track: number;
    scene_count: number;
    story_duration_ms: number;
    created_at: number;
    updated_at: number;
  }>;

  if (projectId) {
    rows = db
      .prepare(
        `${projection} WHERE t.project_id = ? ORDER BY t.created_at DESC, t.rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(projectId, pageSize, pageOffset) as typeof rows;
  } else {
    rows = db
      .prepare(
        `${projection} ORDER BY t.created_at DESC, t.rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(pageSize, pageOffset) as typeof rows;
  }

  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    title: r.title,
    description: r.description,
    sourceType: (r.source_type as 'screen' | 'window') || 'screen',
    sourceName: r.source_name,
    durationMs: r.story_duration_ms ?? r.duration_ms,
    videoPath:
      resolveStoredPath(r.project_id, r.video_path) ?? undefined,
    cutCount: r.cut_count,
    zoomCount: r.zoom_count,
    effectCount: r.effect_count,
    overlayCount: r.overlay_count,
    isMultiTrack: r.is_multi_track === 1,
    sceneCount: r.scene_count ?? 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function getStudioTake(id: string): StudioTake | null {
  const db = getStudioHost().getDb();
  const row = db
    .prepare(
      `SELECT t.*, p.name AS project_name
         FROM studio_takes t
    LEFT JOIN projects p ON p.id = t.project_id
        WHERE t.id = ?`,
    )
    .get(id) as StudioTakeRow | undefined;

  return row ? rowToTake(row) : null;
}

export function hasStudioTake(id: string): boolean {
  return Boolean(
    getStudioHost().getDb().prepare('SELECT 1 FROM studio_takes WHERE id = ?').get(id),
  );
}

export function getStudioVideoPath(
  id: string,
  variant: 'source' | 'optimized' | 'filmstrip' = 'source',
): string | null {
  const row = getStudioHost().getDb()
    .prepare(
      `SELECT video_path, optimized_path, filmstrip_path, project_id
         FROM studio_takes WHERE id = ?`,
    )
    .get(id) as
    | {
        video_path: string;
        optimized_path: string | null;
        filmstrip_path: string | null;
        project_id: string | null;
      }
    | undefined;
  if (!row) return null;
  if (variant === 'optimized' && row.optimized_path) {
    return resolveStoredPath(row.project_id, row.optimized_path);
  }
  if (variant === 'filmstrip' && row.filmstrip_path) {
    return resolveStoredPath(row.project_id, row.filmstrip_path);
  }
  return resolveStoredPath(row.project_id, row.video_path);
}

export function updateStudioTakeMediaPrep(
  id: string,
  updates: {
    probeJson?: string | null;
    optimizedPath?: string | null;
    filmstripPath?: string | null;
    waveformPath?: string | null;
    mediaReadyAt?: number | null;
  },
): void {
  const ownerRow = getStudioHost().getDb()
    .prepare('SELECT project_id FROM studio_takes WHERE id = ?')
    .get(id) as { project_id: string | null } | undefined;
  const projectId = ownerRow?.project_id ?? null;
  const sets: string[] = ['updated_at = unixepoch()'];
  const values: unknown[] = [];
  if (updates.probeJson !== undefined) {
    sets.push('probe_json = ?');
    values.push(updates.probeJson);
  }
  if (updates.optimizedPath !== undefined) {
    sets.push('optimized_path = ?');
    values.push(storePath(projectId, updates.optimizedPath));
  }
  if (updates.filmstripPath !== undefined) {
    sets.push('filmstrip_path = ?');
    values.push(storePath(projectId, updates.filmstripPath));
  }
  if (updates.waveformPath !== undefined) {
    sets.push('waveform_path = ?');
    values.push(storePath(projectId, updates.waveformPath));
  }
  if (updates.mediaReadyAt !== undefined) {
    sets.push('media_ready_at = ?');
    values.push(updates.mediaReadyAt);
  }
  values.push(id);
  getStudioHost().getDb()
    .prepare(`UPDATE studio_takes SET ${sets.join(', ')} WHERE id = ?`)
    .run(...values);
}

/**
 * Resolve a media overlay's on-disk source by its id.
 *
 * Overlays live inside each take's `overlays_json`, so this scans the (small)
 * set of takes that have any. The `qeda-media://overlay/<id>` scheme uses this to
 * serve bytes without exposing arbitrary filesystem reads.
 */
export function getStudioOverlaySource(overlayId: string): string | null {
  const db = getStudioHost().getDb();
  const rows = db
    .prepare(
      `SELECT overlays_json FROM studio_takes
        WHERE json_valid(overlays_json) = 1`,
    )
    .all() as Array<{ overlays_json: string | null }>;

  for (const row of rows) {
    const overlays = parseJsonSafe<StudioOverlay[]>(row.overlays_json, []);
    const match = overlays.find((overlay) => overlay.id === overlayId);
    if (match?.srcPath) return match.srcPath;
  }
  return null;
}

/** Resolve a media-pool asset id to its persisted source path. */
export function getStudioMediaAssetPath(assetId: string): string | null {
  const row = getStudioHost().getDb()
    .prepare(
      `SELECT json_extract(asset.value, '$.path') AS path,
              COALESCE(
                json_extract(asset.value, '$.projectId'),
                take.project_id
              ) AS project_id
         FROM studio_takes AS take, json_each(take.media_assets_json) AS asset
        WHERE json_valid(take.media_assets_json) = 1
          AND json_extract(asset.value, '$.id') = ?
        LIMIT 1`,
    )
    .get(assetId) as
    | { path?: string; project_id?: string | null }
    | undefined;
  if (typeof row?.path !== 'string') return null;
  return (
    resolveShowcaseStoredPath(row.project_id ?? null, row.path) ?? row.path
  );
}

/**
 * Resolve a media-pool asset to both its source and web-safe derivative.
 *
 * The media protocol uses this to prefer a finished derivative while still
 * serving the original during (or after a failed) transcode.
 */
export function getStudioMediaAssetSources(assetId: string): {
  path: string;
  webPath?: string;
  projectId?: string | null;
} | null {
  const row = getStudioHost().getDb()
    .prepare(
      `SELECT json_extract(asset.value, '$.path') AS path,
              json_extract(asset.value, '$.webPath') AS web_path,
              COALESCE(
                json_extract(asset.value, '$.projectId'),
                take.project_id
              ) AS project_id
         FROM studio_takes AS take, json_each(take.media_assets_json) AS asset
        WHERE json_valid(take.media_assets_json) = 1
          AND json_extract(asset.value, '$.id') = ?
        LIMIT 1`,
    )
    .get(assetId) as
    | { path?: string; web_path?: string | null; project_id?: string | null }
    | undefined;
  if (typeof row?.path !== 'string') return null;
  return {
    path: row.path,
    webPath: row.web_path ?? undefined,
    projectId: row.project_id ?? null,
  };
}

/** Raw media-pool records, including assets stored with absolute paths. */
export interface StudioMediaAssetTakeRecord {
  takeId: string;
  projectId: string | null;
  assets: StudioMediaAsset[];
}

export function listStudioMediaAssetTakeRecords(): StudioMediaAssetTakeRecord[] {
  const rows = getStudioHost().getDb()
    .prepare(
      `SELECT id, project_id, media_assets_json FROM studio_takes
        WHERE json_valid(media_assets_json) = 1`,
    )
    .all() as Array<{
    id: string;
    project_id: string | null;
    media_assets_json: string | null;
  }>;

  return rows.flatMap((row) => {
    const assets = parseJsonSafe<StudioMediaAsset[]>(
      row.media_assets_json,
      [],
    );
    return assets.length > 0
      ? [{ takeId: row.id, projectId: row.project_id, assets }]
      : [];
  });
}

/** Write a take's media pool without resolving paths through the read layer. */
export function updateStudioTakeMediaAssets(
  takeId: string,
  assets: StudioMediaAsset[],
): void {
  getStudioHost().getDb()
    .prepare(
      'UPDATE studio_takes SET media_assets_json = ?, updated_at = unixepoch() WHERE id = ?',
    )
    .run(JSON.stringify(assets), takeId);
}

export function saveStudioTake(take: {
  id: string;
  projectId?: string | null;
  title?: string;
  description?: string | null;
  sourceType?: 'screen' | 'window';
  sourceName?: string | null;
  durationMs?: number;
  videoPath?: string;
  audioPath?: string | null;
  mouseEventsPath?: string | null;
  cuts?: StudioCut[];
  zooms?: StudioZoom[];
  captions?: StudioCaption[];
  effects?: StudioEffect[];
  overlays?: StudioOverlay[];
  videoCrop?: StudioVideoCrop;
  styling?: StudioStyling;
  socialKit?: StudioSocialKit | null;
  mediaAssets?: StudioMediaAsset[];
  tracks?: StudioTrack[];
  scenes?: StudioScene[];
  activeSceneId?: string;
  sequence?: StudioSequence;
  tracePrograms?: StudioTake['tracePrograms'];
  motionPrograms?: StudioTake['motionPrograms'];
}): StudioTake {
  const db = getStudioHost().getDb();
  const now = Math.floor(Date.now() / 1000);

  const existingRow = db
    .prepare(
      'SELECT created_at, video_path, project_id FROM studio_takes WHERE id = ?',
    )
    .get(take.id) as
    | { created_at: number; video_path: string; project_id: string | null }
    | undefined;

  // A partial patch may not carry projectId, so the owner comes from the
  // existing row. New takes take their owner from the request.
  const projectOwner = take.projectId ?? existingRow?.project_id ?? null;

  if (existingRow) {
    const columns: Partial<Record<keyof typeof take, string>> = {
      projectId: 'project_id',
      title: 'title',
      description: 'description',
      sourceType: 'source_type',
      sourceName: 'source_name',
      durationMs: 'duration_ms',
      videoPath: 'video_path',
      audioPath: 'audio_path',
      mouseEventsPath: 'mouse_events_path',
      cuts: 'cuts_json',
      zooms: 'zooms_json',
      captions: 'captions_json',
      effects: 'effects_json',
      overlays: 'overlays_json',
      videoCrop: 'video_crop_json',
      styling: 'styling_json',
      socialKit: 'social_kit_json',
      mediaAssets: 'media_assets_json',
      tracks: 'tracks_json',
      scenes: 'scenes_json',
      activeSceneId: 'active_scene_id',
      sequence: 'sequence_json',
      tracePrograms: 'trace_programs_json',
      motionPrograms: 'motion_programs_json',
    };
    const jsonFields = new Set([
      'cuts',
      'zooms',
      'captions',
      'effects',
      'overlays',
      'videoCrop',
      'styling',
      'socialKit',
      'mediaAssets',
      'tracks',
      'scenes',
      'sequence',
      'tracePrograms',
      'motionPrograms',
    ]);
    const pathFields = new Set([
      'videoPath',
      'audioPath',
      'mouseEventsPath',
    ]);
    const updates = Object.entries(columns).filter(
      ([key]) =>
        Object.prototype.hasOwnProperty.call(take, key) &&
        take[key as keyof typeof take] !== undefined,
    );
    const storedVideoPath =
      take.videoPath !== undefined
        ? storePath(projectOwner, take.videoPath)
        : undefined;
    const videoPathChanged =
      storedVideoPath !== undefined && storedVideoPath !== existingRow.video_path;

    if (updates.length > 0) {
      const setClauses = updates.map(([, column]) => `${column} = ?`);
      if (videoPathChanged) {
        setClauses.push(
          'probe_json = NULL',
          'optimized_path = NULL',
          'filmstrip_path = NULL',
          'waveform_path = NULL',
          'media_ready_at = NULL',
        );
      }
      const values = updates.map(([key]) => {
        const value = take[key as keyof typeof take];
        if (pathFields.has(key)) {
          return storePath(projectOwner, value as string | null);
        }
        if (key === 'mediaAssets') {
          return JSON.stringify(
            ((value as StudioMediaAsset[] | undefined) ?? []).map((asset) =>
              storeMediaAsset(projectOwner, asset),
            ),
          );
        }
        if (!jsonFields.has(key)) return value;
        return value == null && (key === 'socialKit' || key === 'videoCrop')
          ? null
          : JSON.stringify(value);
      });
      db.prepare(
        `UPDATE studio_takes SET ${setClauses.join(', ')}, updated_at = ? WHERE id = ?`,
      ).run(...values, now, take.id);
    }
    return getStudioTake(take.id)!;
  }

  const merged = {
    projectId: take.projectId ?? null,
    title: take.title || 'Untitled Showcase Take',
    description: take.description ?? null,
    sourceType: take.sourceType || 'screen',
    sourceName: take.sourceName ?? null,
    durationMs: take.durationMs ?? 0,
    videoPath: storePath(take.projectId, take.videoPath) ?? '',
    audioPath: storePath(take.projectId, take.audioPath),
    mouseEventsPath: storePath(take.projectId, take.mouseEventsPath),
    cuts: take.cuts ?? [],
    zooms: take.zooms ?? [],
    captions: take.captions ?? [],
    effects: take.effects ?? [],
    overlays: take.overlays ?? [],
    videoCrop: take.videoCrop ?? null,
    styling: take.styling ?? DEFAULT_STUDIO_STYLING,
    socialKit: take.socialKit ?? null,
    mediaAssets: (take.mediaAssets ?? []).map((asset) =>
      storeMediaAsset(take.projectId, asset),
    ),
    tracks: take.tracks ?? [],
    scenes: take.scenes,
    activeSceneId: take.activeSceneId,
    sequence: take.sequence,
    tracePrograms: take.tracePrograms ?? [],
    motionPrograms: take.motionPrograms ?? [],
  };

  db.prepare(
    `INSERT INTO studio_takes (
       id, project_id, title, description, source_type, source_name,
       duration_ms, video_path, audio_path, mouse_events_path,
        cuts_json, zooms_json, captions_json, effects_json, overlays_json,
        video_crop_json,
        styling_json, social_kit_json,
        media_assets_json, tracks_json,
        scenes_json, active_scene_id, sequence_json,
        trace_programs_json, motion_programs_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        project_id        = excluded.project_id,
        title             = excluded.title,
        description       = excluded.description,
        source_type       = excluded.source_type,
        source_name       = excluded.source_name,
        duration_ms       = excluded.duration_ms,
        video_path        = excluded.video_path,
        audio_path        = excluded.audio_path,
        mouse_events_path = excluded.mouse_events_path,
        cuts_json         = excluded.cuts_json,
        zooms_json        = excluded.zooms_json,
        captions_json     = excluded.captions_json,
        effects_json      = excluded.effects_json,
        overlays_json     = excluded.overlays_json,
        video_crop_json   = excluded.video_crop_json,
        styling_json      = excluded.styling_json,
        social_kit_json   = excluded.social_kit_json,
        media_assets_json = excluded.media_assets_json,
        tracks_json       = excluded.tracks_json,
        scenes_json       = excluded.scenes_json,
        active_scene_id   = excluded.active_scene_id,
        sequence_json     = excluded.sequence_json,
        trace_programs_json = excluded.trace_programs_json,
        motion_programs_json = excluded.motion_programs_json,
        updated_at        = excluded.updated_at`,
  ).run(
    take.id,
    merged.projectId,
    merged.title,
    merged.description,
    merged.sourceType,
    merged.sourceName,
    merged.durationMs,
    merged.videoPath,
    merged.audioPath,
    merged.mouseEventsPath,
    JSON.stringify(merged.cuts),
    JSON.stringify(merged.zooms),
    JSON.stringify(merged.captions),
    JSON.stringify(merged.effects),
    JSON.stringify(merged.overlays),
    merged.videoCrop ? JSON.stringify(merged.videoCrop) : null,
    JSON.stringify(merged.styling),
    merged.socialKit ? JSON.stringify(merged.socialKit) : null,
    JSON.stringify(merged.mediaAssets),
    JSON.stringify(merged.tracks),
    merged.scenes ? JSON.stringify(merged.scenes) : null,
    merged.activeSceneId ?? null,
    merged.sequence ? JSON.stringify(merged.sequence) : null,
    JSON.stringify(merged.tracePrograms),
    JSON.stringify(merged.motionPrograms),
    now,
    now,
  );

  return getStudioTake(take.id)!;
}

export function deleteStudioTake(id: string): boolean {
  const db = getStudioHost().getDb();
  const info = db.prepare('DELETE FROM studio_takes WHERE id = ?').run(id);
  return info.changes > 0;
}
