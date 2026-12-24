/** @qeda/db-core schema slice: studio */

export const CREATE_STUDIO_TAKES = `
CREATE TABLE IF NOT EXISTS studio_takes (
  id                TEXT PRIMARY KEY,
  project_id        TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title             TEXT NOT NULL,
  description       TEXT,
  source_type       TEXT NOT NULL DEFAULT 'screen',
  source_name       TEXT,
  duration_ms       INTEGER NOT NULL DEFAULT 0,
  video_path        TEXT NOT NULL,
  audio_path        TEXT,
  mouse_events_path TEXT,
  cuts_json         TEXT,
  zooms_json        TEXT,
  captions_json     TEXT,
  effects_json      TEXT,
  overlays_json     TEXT,
  video_crop_json   TEXT,
  styling_json      TEXT,
  social_kit_json   TEXT,
  probe_json        TEXT,
  optimized_path    TEXT,
  filmstrip_path    TEXT,
  waveform_path     TEXT,
  media_ready_at    INTEGER,
  media_assets_json TEXT,
  tracks_json       TEXT,
  scenes_json       TEXT,
  active_scene_id   TEXT,
  sequence_json     TEXT,
  trace_programs_json TEXT,
  motion_programs_json TEXT,
  created_at        INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at        INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_studio_takes_project ON studio_takes(project_id);
CREATE INDEX IF NOT EXISTS idx_studio_takes_created ON studio_takes(created_at DESC);
`;

export const CREATE_STUDIO_COMPOSITIONS = `
CREATE TABLE IF NOT EXISTS studio_compositions (
  id          TEXT PRIMARY KEY,
  project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  data_json   TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_studio_compositions_project
  ON studio_compositions(project_id, updated_at DESC);
`;

export const CREATE_STUDIO_COMPOSITION_ASSETS = `
CREATE TABLE IF NOT EXISTS studio_composition_assets (
  id             TEXT PRIMARY KEY,
  composition_id TEXT NOT NULL REFERENCES studio_compositions(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  path           TEXT NOT NULL,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_studio_composition_assets_composition
  ON studio_composition_assets(composition_id);
`;

export const CREATE_STUDIO_COMPOSITION_TEMPLATES = `
CREATE TABLE IF NOT EXISTS studio_composition_templates (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  data_json   TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_studio_composition_templates_updated
  ON studio_composition_templates(updated_at DESC);
`;

export const CREATE_SOUNDLAB_SESSIONS = `
CREATE TABLE IF NOT EXISTS soundlab_sessions (
  id              TEXT PRIMARY KEY,
  project_id      TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title           TEXT NOT NULL DEFAULT 'Untitled Session',
  bpm             INTEGER NOT NULL DEFAULT 120,
  key_signature   TEXT NOT NULL DEFAULT 'C',
  target_band     TEXT NOT NULL DEFAULT 'alpha',
  duration_beats  INTEGER NOT NULL DEFAULT 64,
  loop_enabled    INTEGER NOT NULL DEFAULT 0,
  loop_start_beat REAL NOT NULL DEFAULT 0,
  loop_end_beat   REAL NOT NULL DEFAULT 32,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_soundlab_sessions_project ON soundlab_sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_soundlab_sessions_updated ON soundlab_sessions(updated_at DESC);
`;

export const CREATE_SOUNDLAB_TRACKS = `
CREATE TABLE IF NOT EXISTS soundlab_tracks (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES soundlab_sessions(id) ON DELETE CASCADE,
  type            TEXT NOT NULL CHECK(type IN ('instrument','entrainment','noise','drums')),
  name            TEXT NOT NULL,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  muted           INTEGER NOT NULL DEFAULT 0,
  solo            INTEGER NOT NULL DEFAULT 0,
  volume          REAL NOT NULL DEFAULT 0.8,
  pan             REAL NOT NULL DEFAULT 0.0,
  color           TEXT NOT NULL DEFAULT '#6366f1',
  config_json     TEXT NOT NULL DEFAULT '{}',
  patterns_json   TEXT NOT NULL DEFAULT '[]',
  clips_json      TEXT NOT NULL DEFAULT '[]',
  automation_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_soundlab_tracks_session ON soundlab_tracks(session_id, sort_order ASC);
`;

/**
 * tts_assets – every generated speech clip, plus audition previews.
 *
 * The file on disk is the payload; this row is the metadata that makes it
 * addressable. `path` and `cache_key` never leave the main process — the
 * renderer receives `qeda-media://tts/<id>` instead.
 *
 * Deletion is soft: the row disappears from listings immediately while the
 * file remains until a future purge pass, so a Studio timeline referencing the
 * clip does not break mid-session.
 */
export const CREATE_TTS_ASSETS = `
CREATE TABLE IF NOT EXISTS tts_assets (
  id                   TEXT PRIMARY KEY,
  kind                 TEXT NOT NULL DEFAULT 'speech',
  provider             TEXT NOT NULL,
  model                TEXT NOT NULL,
  voice_id             TEXT NOT NULL,
  voice_name           TEXT,
  text                 TEXT NOT NULL DEFAULT '',
  char_count           INTEGER NOT NULL DEFAULT 0,
  format               TEXT NOT NULL,
  mime_type            TEXT NOT NULL,
  path                 TEXT NOT NULL,
  bytes                INTEGER NOT NULL,
  duration_ms          INTEGER,
  sample_rate          INTEGER,
  bitrate              INTEGER,
  speed                REAL,
  pronunciations_json  TEXT,
  warnings_json        TEXT,
  request_id           TEXT,
  cache_key            TEXT NOT NULL,
  label                TEXT,
  project_id           TEXT REFERENCES projects(id) ON DELETE SET NULL,
  origin               TEXT NOT NULL DEFAULT 'library',
  origin_id            TEXT,
  created_at           INTEGER NOT NULL DEFAULT (unixepoch()),
  accessed_at          INTEGER,
  deleted_at           INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tts_assets_created
  ON tts_assets(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tts_assets_provider
  ON tts_assets(provider, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tts_assets_project
  ON tts_assets(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tts_assets_cache
  ON tts_assets(cache_key) WHERE deleted_at IS NULL;
`;

/** Installed content primitive packs; one row per (pack id, version). */
export const CREATE_STUDIO_PRIMITIVE_PACKS = `
CREATE TABLE IF NOT EXISTS studio_primitive_packs (
  pack_id         TEXT NOT NULL,
  version         TEXT NOT NULL,
  name            TEXT NOT NULL,
  author          TEXT,
  license         TEXT NOT NULL,
  install_path    TEXT NOT NULL,
  primitive_count INTEGER NOT NULL DEFAULT 0,
  enabled         INTEGER NOT NULL DEFAULT 1,
  installed_at    INTEGER NOT NULL,
  PRIMARY KEY (pack_id, version)
);
`;
