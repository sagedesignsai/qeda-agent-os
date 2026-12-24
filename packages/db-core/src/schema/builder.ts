/** @qeda/db-core schema slice: builder */

/**
 * Builder session persistence.
 *
 * One row per app window — there is only ever one active Builder session at a
 * time, so we use a fixed singleton id ('active') rather than accumulating
 * history. The row is upserted on session-create and deleted on session-stop.
 *
 * `opencode_session_id` is the OpenCode v2 session id needed to re-subscribe
 * to the event stream after an app restart. `worktree_path` is the isolated
 * worktree (may be NULL when isolation was not available).
 */
export const CREATE_BUILDER_SESSIONS = `
CREATE TABLE IF NOT EXISTS builder_sessions (
  id                  TEXT PRIMARY KEY NOT NULL DEFAULT 'active',
  opencode_session_id TEXT NOT NULL,
  title               TEXT NOT NULL DEFAULT '',
  repo_directory      TEXT NOT NULL,
  worktree_path       TEXT,
  workspace_name      TEXT NOT NULL DEFAULT '',
  branch              TEXT,
  engine              TEXT NOT NULL DEFAULT 'opencode',
  acp_agent           TEXT,
  messages_json       TEXT,
  events_json         TEXT,
  created_at          INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

/**
 * Session history — archives Builder sessions before they are stopped or
 * replaced. Unlike `builder_sessions` (a singleton row), this table keeps
 * every session so the user can browse, restore, or delete past work.
 *
 * `status` tracks the lifecycle: `active` (currently running), `detached`
 * (user disconnected but worktree preserved), `discarded` (user deleted the
 * session and worktree), `orphaned` (worktree found on disk with no matching
 * session record).
 */
export const CREATE_BUILDER_SESSION_HISTORY = `
CREATE TABLE IF NOT EXISTS builder_session_history (
  id                  TEXT PRIMARY KEY,
  opencode_session_id TEXT NOT NULL,
  title               TEXT NOT NULL DEFAULT '',
  repo_directory      TEXT NOT NULL,
  worktree_path       TEXT,
  workspace_name      TEXT NOT NULL DEFAULT '',
  branch              TEXT,
  engine              TEXT NOT NULL DEFAULT 'opencode',
  acp_agent           TEXT,
  status              TEXT NOT NULL DEFAULT 'detached',
  created_at          INTEGER NOT NULL,
  ended_at            INTEGER
);
CREATE INDEX IF NOT EXISTS idx_builder_history_created
  ON builder_session_history(created_at DESC);
`;
