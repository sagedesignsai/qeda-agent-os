/** @qeda/db-core schema slice: projects */

// ─── Projects ──────────────────────────────────────────────────────────────────

/**
 * projects – the spine of the productivity system.
 *
 * A project unifies the four things "project" used to mean separately: an
 * outcome with a deadline, the tasks that achieve it, the code repo the work
 * happens in, the docs that describe it, and the conversations about it.
 *
 * Every other table points at it with a nullable `project_id`, so a project is
 * an *optional* lens rather than a mandatory container.
 */
export const CREATE_PROJECTS = `
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'active'
              CHECK(status IN ('active','paused','done','archived')),
  color       TEXT NOT NULL DEFAULT '',
  icon        TEXT NOT NULL DEFAULT 'folder',
  deadline    INTEGER,                       -- unix epoch, nullable
  repo_path   TEXT,                          -- working dir for terminal sessions
  notebook_id TEXT REFERENCES notebooks(id) ON DELETE SET NULL,
  sort_order  REAL    NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status, sort_order);
`;

/** Multiple codebases may be connected to one outcome-oriented Project. */
export const CREATE_CODE_PROJECTS = `
CREATE TABLE IF NOT EXISTS code_projects (
  id             TEXT PRIMARY KEY,
  project_id     TEXT REFERENCES projects(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  directory      TEXT NOT NULL,
  source         TEXT NOT NULL DEFAULT 'existing'
                 CHECK(source IN ('existing','created','clone')),
  remote_url     TEXT,
  index_status   TEXT NOT NULL DEFAULT 'not-indexed'
                 CHECK(index_status IN ('not-indexed','indexing','ready','error')),
  indexed_files  INTEGER NOT NULL DEFAULT 0,
  indexed_at     INTEGER,
  index_error    TEXT,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(project_id, directory)
);
CREATE INDEX IF NOT EXISTS idx_code_projects_project ON code_projects(project_id, updated_at DESC);
`;

/**
 * The default project for unsorted capture. Deterministic id so the data
 * migration and code can agree without a lookup.
 */
export const INBOX_PROJECT_ID = 'inbox';

/**
 * The default project for unsorted capture. Deterministic id so the data
 * migration and code can agree without a lookup.

/**
 * project_files – the persistent catalog behind the Project File Browser.
 *
 * One row per distinct file on disk, not per source: `sources_json` records
 * every provenance that found it (a repo scan, a Studio take, a message
 * attachment, a RAG chunk), so the same PDF does not appear four times in the
 * selector. `id` is generated on first insert and preserved by the upsert, which
 * keeps `qeda-media://project-file/<id>` URLs and in-flight selections valid
 * across rescans.
 *
 * `path_key` is the dedupe key: an absolute path, lower-cased on the
 * case-insensitive filesystems. Symlinks are never followed, so no realpath is
 * needed per file.
 *
 * `missing_at` is set rather than deleting the row when a file a database record
 * still points at disappears from disk — the browser can then say "this take's
 * video is missing" instead of pretending the take never existed. Rows whose
 * only provenance was a deleted database record are removed by the scanner.
 */
export const CREATE_PROJECT_FILES = `
CREATE TABLE IF NOT EXISTS project_files (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path_key       TEXT NOT NULL,
  path           TEXT NOT NULL,
  name           TEXT NOT NULL,
  relative_path  TEXT NOT NULL DEFAULT '',
  root_key       TEXT NOT NULL DEFAULT '',
  kind           TEXT NOT NULL DEFAULT 'other'
                 CHECK(kind IN ('image','video','audio','document','text','archive','other')),
  mime_type      TEXT NOT NULL DEFAULT '',
  size_bytes     INTEGER,
  mtime_ms       INTEGER,
  sources_json   TEXT NOT NULL DEFAULT '[]',
  primary_source TEXT NOT NULL DEFAULT 'repo',
  meta_json      TEXT NOT NULL DEFAULT '{}',
  missing_at     INTEGER,
  last_seen_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(project_id, path_key)
);
CREATE INDEX IF NOT EXISTS idx_project_files_project
  ON project_files(project_id, primary_source, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_project_files_kind
  ON project_files(project_id, kind, name COLLATE NOCASE);
`;

/**
 * project_file_scans – one bookkeeping row per project, so "is the catalog
 * stale?" is answerable even when a project has no roots and therefore no files.
 */
export const CREATE_PROJECT_FILE_SCANS = `
CREATE TABLE IF NOT EXISTS project_file_scans (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  scanned_at INTEGER NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 0,
  truncated  INTEGER NOT NULL DEFAULT 0
);
`;
