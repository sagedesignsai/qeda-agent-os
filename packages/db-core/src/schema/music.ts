/** @qeda/db-core schema slice: music */

// ─── Music library ────────────────────────────────────────────────────────────

/**
 * music_folders – the user's watched roots.
 *
 * A folder is a scan source, not a container: removing it detaches its tracks
 * (`folder_id` becomes NULL) instead of deleting a user's playlists. The path is
 * stored so a rescan can be offered after a restart; `last_scan_at` is what the
 * UI reads to say "indexed 4 minutes ago".
 */
export const CREATE_MUSIC_FOLDERS = `
CREATE TABLE IF NOT EXISTS music_folders (
  id           TEXT PRIMARY KEY,
  path         TEXT NOT NULL UNIQUE,
  added_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  last_scan_at INTEGER,
  track_count  INTEGER NOT NULL DEFAULT 0
);
`;

/**
 * music_tracks – one indexed file.
 *
 * `path_key` is the dedupe key: `realpath` on every platform, lower-cased on the
 * case-insensitive filesystems (macOS/Windows) so the same file selected through
 * two casings cannot become two rows.
 *
 * Tracks are NEVER deleted by a rescan. `last_seen_at` is bumped for every file
 * found and `missing_at` is set for rows that disappeared. Deleting the row would
 * cascade through `music_playlist_tracks` and silently empty the user's playlists;
 * an explicit "remove missing" action is the only path that deletes.
 */
export const CREATE_MUSIC_TRACKS = `
CREATE TABLE IF NOT EXISTS music_tracks (
  id           TEXT PRIMARY KEY,
  folder_id    TEXT REFERENCES music_folders(id) ON DELETE SET NULL,
  path         TEXT NOT NULL,
  path_key     TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  artist       TEXT,
  album        TEXT,
  album_artist TEXT,
  genre        TEXT,
  year         INTEGER,
  track_no     INTEGER,
  disc_no      INTEGER,
  duration_ms  INTEGER NOT NULL DEFAULT 0,
  bitrate      INTEGER,
  codec        TEXT,
  size         INTEGER NOT NULL DEFAULT 0,
  mtime        INTEGER NOT NULL DEFAULT 0,
  added_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  last_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
  missing_at   INTEGER,
  has_art      INTEGER NOT NULL DEFAULT 0,
  meta_pending INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_music_tracks_folder ON music_tracks(folder_id);
CREATE INDEX IF NOT EXISTS idx_music_tracks_folder_seen ON music_tracks(folder_id, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_music_tracks_artist ON music_tracks(artist COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_music_tracks_album  ON music_tracks(album COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_music_tracks_title  ON music_tracks(title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_music_tracks_missing ON music_tracks(missing_at);
`;

export const CREATE_MUSIC_PLAYLISTS = `
CREATE TABLE IF NOT EXISTS music_playlists (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

/**
 * music_playlist_tracks – membership plus order.
 *
 * The composite primary key deliberately forbids the same track twice in one
 * playlist. A queue is a different thing (it lives in `music_state` as a JSON
 * array), which is why this table is not reused for it.
 */
export const CREATE_MUSIC_PLAYLIST_TRACKS = `
CREATE TABLE IF NOT EXISTS music_playlist_tracks (
  playlist_id TEXT NOT NULL REFERENCES music_playlists(id) ON DELETE CASCADE,
  track_id    TEXT NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  added_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (playlist_id, track_id)
);
CREATE INDEX IF NOT EXISTS idx_music_playlist_tracks_order
  ON music_playlist_tracks(playlist_id, sort_order);
`;

/**
 * music_scenes – a saved mix (soundscape + optional music source + timer rules).
 *
 * Built-in scenes live in `lib/music/scenes.ts` as code so they cannot drift or
 * be deleted by accident; this table only holds user-saved scenes.
 */
export const CREATE_MUSIC_SCENES = `
CREATE TABLE IF NOT EXISTS music_scenes (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

/**
 * music_state – the single resumable playback row.
 *
 * One row with a fixed id ('default') rather than history: resuming the last
 * queue on launch is the whole point, and queue history is not needed for that.
 */
export const CREATE_MUSIC_STATE = `
CREATE TABLE IF NOT EXISTS music_state (
  id              TEXT PRIMARY KEY DEFAULT 'default',
  queue_json      TEXT NOT NULL DEFAULT '[]',
  current_track_id TEXT,
  position_ms     INTEGER NOT NULL DEFAULT 0,
  volume          REAL NOT NULL DEFAULT 0.8,
  muted           INTEGER NOT NULL DEFAULT 0,
  repeat_mode     TEXT NOT NULL DEFAULT 'off' CHECK(repeat_mode IN ('off','all','one')),
  shuffle         INTEGER NOT NULL DEFAULT 0,
  crossfade_sec   REAL NOT NULL DEFAULT 4,
  duck_db         REAL NOT NULL DEFAULT -9,
  scene_id        TEXT NOT NULL DEFAULT 'deep-work',
  soundscape_json TEXT NOT NULL DEFAULT '{}',
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
`;
