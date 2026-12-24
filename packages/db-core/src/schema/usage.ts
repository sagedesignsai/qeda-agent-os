/** @qeda/db-core schema slice: usage */

// ─── Token usage & cost tracking ───────────────────────────────────────────────

/**
 * Records every API call with token counts (input/output/cache) and estimated cost.
 * Used for:
 *  - Cost tracking per session, provider, model
 *  - Context window fill forecasting
 *  - Budget enforcement and quota tracking
 *  - Subagent budget attribution
 */
export const CREATE_TOKEN_USAGE = `
CREATE TABLE IF NOT EXISTS token_usage (
  id                    TEXT PRIMARY KEY,
  session_id            TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  turn_number           INTEGER NOT NULL,
  provider              TEXT NOT NULL,
  model                 TEXT NOT NULL,
  input_tokens          INTEGER NOT NULL DEFAULT 0,
  output_tokens         INTEGER NOT NULL DEFAULT 0,
  cache_created_tokens  INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
  estimated_cost        REAL NOT NULL DEFAULT 0,
  agent_name            TEXT,
  parent_agent_id       TEXT,
  tool_name             TEXT,
  created_at            INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_token_usage_session
  ON token_usage(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_token_usage_provider
  ON token_usage(provider, model);
CREATE INDEX IF NOT EXISTS idx_token_usage_agent
  ON token_usage(agent_name);
`;

/**
 * Model metadata: context window sizes, pricing, capabilities.
 * Updated per session when provider /models endpoint is queried.
 * Fallback to hardcoded values in db/token-usage.ts when unavailable.
 */
export const CREATE_MODEL_CONTEXT_WINDOWS = `
CREATE TABLE IF NOT EXISTS model_context_windows (
  id                  TEXT PRIMARY KEY,
  provider            TEXT NOT NULL,
  model               TEXT NOT NULL,
  context_window_size INTEGER NOT NULL,
  input_price         REAL NOT NULL DEFAULT 0,
  output_price        REAL NOT NULL DEFAULT 0,
  cache_read_price    REAL,
  cache_create_price  REAL,
  last_updated        INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(provider, model)
);
CREATE INDEX IF NOT EXISTS idx_model_context_provider
  ON model_context_windows(provider);
`;

/**
 * Session budget snapshots: cumulative spend and token usage by checkpoint.
 * Written on session end or manually for diagnostics.
 */
export const CREATE_SESSION_BUDGET_HISTORY = `
CREATE TABLE IF NOT EXISTS session_budget_history (
  id                  TEXT PRIMARY KEY,
  session_id          TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  checkpoint_at       INTEGER NOT NULL,
  cumulative_tokens   INTEGER NOT NULL DEFAULT 0,
  cumulative_cost     REAL NOT NULL DEFAULT 0,
  input_tokens        INTEGER NOT NULL DEFAULT 0,
  output_tokens       INTEGER NOT NULL DEFAULT 0,
  cache_tokens        INTEGER NOT NULL DEFAULT 0,
  turn_count          INTEGER NOT NULL DEFAULT 0,
  agent_distribution  TEXT NOT NULL DEFAULT '{}',
  created_at          INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_session_budget_history_session
  ON session_budget_history(session_id, checkpoint_at);
`;
