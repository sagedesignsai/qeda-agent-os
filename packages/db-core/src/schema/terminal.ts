/** @qeda/db-core schema slice: terminal */

// ─── Agentic terminal ─────────────────────────────────────────────────────────

/**
 * terminal_sessions – one agent-driven shell session per row.
 * A session maps to a goal-conversation: the user types a goal, the agent
 * plans and executes commands, and all of that lives in one session.
 */
export const CREATE_TERMINAL_SESSIONS = `
CREATE TABLE IF NOT EXISTS terminal_sessions (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL DEFAULT 'New Session',
  goal       TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'idle'
             CHECK(status IN ('idle','running','done','error')),
  cwd        TEXT NOT NULL DEFAULT '',
  env        TEXT NOT NULL DEFAULT '{}',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

/**
 * terminal_blocks – each command-output pair produced by the agent.
 *
 * status flow: pending → running → done | error | skipped
 *   pending  = approval requested, awaiting user
 *   running  = command executing
 *   done     = completed with exit_code
 *   error    = exited non-zero or threw
 *   skipped  = user rejected the command
 */
export const CREATE_TERMINAL_BLOCKS = `
CREATE TABLE IF NOT EXISTS terminal_blocks (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES terminal_sessions(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL,
  command       TEXT NOT NULL DEFAULT '',
  output        TEXT NOT NULL DEFAULT '',
  exit_code     INTEGER,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK(status IN ('pending','running','done','error','skipped')),
  agent_thought TEXT NOT NULL DEFAULT '',
  explanation   TEXT NOT NULL DEFAULT '',
  duration_ms   INTEGER,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_terminal_blocks_session ON terminal_blocks(session_id, position);
`;
