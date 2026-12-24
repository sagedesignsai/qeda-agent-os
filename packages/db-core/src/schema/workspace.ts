/** @qeda/db-core schema slice: workspace */

// ─── Knowledge workspace ──────────────────────────────────────────────────────

export const CREATE_NOTEBOOKS = `
CREATE TABLE IF NOT EXISTS notebooks (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon        TEXT NOT NULL DEFAULT 'notebook',
  project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

export const CREATE_PAGES = `
CREATE TABLE IF NOT EXISTS pages (
  id           TEXT PRIMARY KEY,
  notebook_id  TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  parent_page  TEXT REFERENCES pages(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  sort_order   REAL NOT NULL DEFAULT 0,
  project_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_pages_notebook ON pages(notebook_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_pages_parent   ON pages(parent_page);
`;

export const CREATE_BLOCKS = `
CREATE TABLE IF NOT EXISTS blocks (
  id          TEXT PRIMARY KEY,
  page_id     TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  text        TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL,
  checked     INTEGER,             -- todo checked state (NULL for other types)
  language    TEXT,                -- code fence language (NULL otherwise)
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_blocks_page ON blocks(page_id, position);
`;

export const CREATE_TAGS = `
CREATE TABLE IF NOT EXISTS tags (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE
);
`;

export const CREATE_PAGE_TAGS = `
CREATE TABLE IF NOT EXISTS page_tags (
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (page_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_page_tags_tag ON page_tags(tag_id);
`;

export const CREATE_BACKLINKS = `
CREATE TABLE IF NOT EXISTS backlinks (
  from_page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  to_page   TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  PRIMARY KEY (from_page, to_page)
);
CREATE INDEX IF NOT EXISTS idx_backlinks_to ON backlinks(to_page);
`;

export const CREATE_PAGE_VERSIONS = `
CREATE TABLE IF NOT EXISTS page_versions (
  id          TEXT PRIMARY KEY,
  page_id     TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  markdown    TEXT NOT NULL,
  origin      TEXT NOT NULL DEFAULT 'manual',   -- manual | ai | restore
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_page_versions ON page_versions(page_id, created_at);
`;

// ─── Deep research ────────────────────────────────────────────────────────────

export const CREATE_RESEARCH_RUNS = `
CREATE TABLE IF NOT EXISTS research_runs (
  id          TEXT PRIMARY KEY,
  session_id  TEXT,             -- chat session that produced it (nullable)
  page_id     TEXT REFERENCES pages(id) ON DELETE SET NULL,
  notebook_id TEXT REFERENCES notebooks(id) ON DELETE SET NULL,
  project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
  question    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running'
              CHECK(status IN ('running','completed','failed','cancelled')),
  report      TEXT NOT NULL DEFAULT '',   -- final synthesized markdown
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_research_runs_page     ON research_runs(page_id);
CREATE INDEX IF NOT EXISTS idx_research_runs_notebook ON research_runs(notebook_id);
`;

export const CREATE_RESEARCH_SOURCES = `
CREATE TABLE IF NOT EXISTS research_sources (
  id         TEXT PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  url        TEXT,
  page_id    TEXT REFERENCES pages(id) ON DELETE SET NULL,
  title      TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL DEFAULT 'web' CHECK(kind IN ('web','page','file')),
  snippet    TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_research_sources_run ON research_sources(run_id);
`;

export const CREATE_RESEARCH_EVIDENCE = `
CREATE TABLE IF NOT EXISTS research_evidence (
  id         TEXT PRIMARY KEY,
  source_id  TEXT NOT NULL REFERENCES research_sources(id) ON DELETE CASCADE,
  run_id     TEXT NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  quote      TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_research_evidence_run    ON research_evidence(run_id);
CREATE INDEX IF NOT EXISTS idx_research_evidence_source ON research_evidence(source_id);
`;

// ─── Full-text search ─────────────────────────────────────────────────────────

/**
 * FTS5 index over page titles and full markdown bodies. `content=''` marks an
 * external-content-less index the store keeps in sync manually inside the same
 * transaction as the row writes (simplest reliable strategy here).
 */
export const CREATE_PAGES_FTS = `
CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
  page_id UNINDEXED,
  title,
  body,
  tokenize = 'porter unicode61'
);
`;
