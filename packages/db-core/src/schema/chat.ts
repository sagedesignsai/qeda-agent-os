/** @qeda/db-core schema slice: chat */

export const CREATE_SESSIONS = `
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL DEFAULT 'New Chat',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  -- JSON-serialised ChatContext (page / notebook / research run) so a chat's
  -- workspace binding survives navigation and restart. NULL = unbound.
  context_json TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

export const CREATE_MESSAGES = `
CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK(role IN ('user','assistant','system','tool')),
  parts_json TEXT NOT NULL,   -- JSON-serialised UIMessage.parts array
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
`;
