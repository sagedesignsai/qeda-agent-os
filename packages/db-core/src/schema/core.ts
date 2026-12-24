/** @qeda/db-core schema slice: core */

/**
 * sqlite-vec virtual table. Vectors are stored as raw float32 blobs.
 * Dimension = 1536 (OpenAI text-embedding-3-small / most common).
 * Override via EMBEDDING_DIM env var if you use a different model.
 */
export const CREATE_EMBEDDINGS = (dim: number) => `
CREATE VIRTUAL TABLE IF NOT EXISTS embeddings USING vec0(
  chunk_id   TEXT PRIMARY KEY,
  embedding  float[${dim}]
);
`;

/**
 * Companion plain table that stores the chunk text & metadata.
 */
export const CREATE_CHUNKS = `
CREATE TABLE IF NOT EXISTS chunks (
  id          TEXT PRIMARY KEY,
  file_path   TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  content     TEXT NOT NULL,
  project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
  code_project_id TEXT REFERENCES code_projects(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_chunks_file ON chunks(file_path);
-- NO INDEX ON project_id HERE. "CREATE TABLE IF NOT EXISTS" is a no-op on a
-- database written before project_id existed, so an inline index on that column
-- in this statement throws "no such column" on exactly those databases --
-- inside the migration loop in applyMigrations, which then aborts before the
-- ALTER TABLE back-fill can add the column. That is a deadlock: the migration
-- can never succeed, so the column is never added.
-- idx_chunks_project is created in applyMigrations, after the back-fill.
`;

/** Bookkeeping table for future schema versions. */
export const CREATE_MIGRATIONS = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL DEFAULT (unixepoch())
);
`;
