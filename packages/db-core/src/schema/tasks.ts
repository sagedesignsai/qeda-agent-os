/** @qeda/db-core schema slice: tasks */

// ─── ADHD task manager ────────────────────────────────────────────────────────

/**
 * tasks – one row per task in the focus manager.
 *
 * status flow: backlog → active → done (can revert to backlog)
 */
export const CREATE_TASKS = `
CREATE TABLE IF NOT EXISTS tasks (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'backlog'
                 CHECK(status IN ('backlog','active','done')),
  priority       INTEGER NOT NULL DEFAULT 2   -- 1=high 2=medium 3=low
                 CHECK(priority IN (1,2,3)),
  due_at         INTEGER,                      -- unix epoch, nullable
  estimate_mins  INTEGER,                      -- rough time estimate, nullable
  project_id     TEXT REFERENCES projects(id) ON DELETE SET NULL,
  pomodoro_count INTEGER NOT NULL DEFAULT 0,   -- completed pomodoros
  autonomous     INTEGER NOT NULL DEFAULT 0,   -- 1 = eligible for unattended execution
  position       REAL    NOT NULL DEFAULT 0,   -- for manual ordering
  created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, position);
`;

// ─── Focus system: steps, time blocks, focus sessions ────────────────────────

/**
 * task_steps – the checklist produced when a task is broken down.
 * Steps live *inside* a task rather than on the board, so a big task can be
 * broken into calm, actionable pieces without flooding the backlog.
 */
export const CREATE_TASK_STEPS = `
CREATE TABLE IF NOT EXISTS task_steps (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_task_steps_task ON task_steps(task_id, position);
`;

/**
 * task_blocks – a time box on the calendar.
 *
 * A block may be attached to a task (`task_id`) or stand alone with its own
 * `title` (e.g. "Email triage"). status flow: planned → active → done | skipped.
 */
export const CREATE_TASK_BLOCKS = `
CREATE TABLE IF NOT EXISTS task_blocks (
  id         TEXT PRIMARY KEY,
  task_id    TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title      TEXT NOT NULL DEFAULT '',
  start_at   INTEGER NOT NULL,              -- unix epoch seconds
  end_at     INTEGER NOT NULL,              -- unix epoch seconds
  status     TEXT NOT NULL DEFAULT 'planned'
             CHECK(status IN ('planned','active','done','skipped')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_task_blocks_start ON task_blocks(start_at);
CREATE INDEX IF NOT EXISTS idx_task_blocks_task  ON task_blocks(task_id);
`;

/**
 * focus_sessions – one completed (or abandoned) pomodoro/flow phase.
 * Doubles as the raw material for the focus stats strip.
 */
export const CREATE_FOCUS_SESSIONS = `
CREATE TABLE IF NOT EXISTS focus_sessions (
  id          TEXT PRIMARY KEY,
  task_id     TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL DEFAULT 'work' CHECK(kind IN ('work','break')),
  planned_sec INTEGER NOT NULL DEFAULT 0,
  actual_sec  INTEGER NOT NULL DEFAULT 0,
  completed   INTEGER NOT NULL DEFAULT 0,   -- 1 when the phase ran to the end
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_started ON focus_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_task    ON focus_sessions(task_id);
`;

// ─── Gamification & Dopamine System ──────────────────────────────────────────

export const CREATE_GAMIFICATION_STATE = `
CREATE TABLE IF NOT EXISTS gamification_state (
  id              TEXT PRIMARY KEY DEFAULT 'default',
  current_xp      INTEGER NOT NULL DEFAULT 0,
  current_level   INTEGER NOT NULL DEFAULT 1,
  streak_days     INTEGER NOT NULL DEFAULT 0,
  streak_shields  INTEGER NOT NULL DEFAULT 2,
  last_active_day TEXT NOT NULL DEFAULT '',
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
`;

export const CREATE_XP_LEDGER = `
CREATE TABLE IF NOT EXISTS xp_ledger (
  id              TEXT PRIMARY KEY,
  amount          INTEGER NOT NULL,
  source          TEXT NOT NULL,
  entity_id       TEXT,
  idempotency_key TEXT,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_xp_ledger_created ON xp_ledger(created_at);
`;

/**
 * focus_session_tracks – the music heard during a focus phase.
 *
 * One row per distinct track, in first-play order. The composite primary key
 * makes a track that loops back into the queue during the same phase count
 * once; this is for "what did I listen to while focusing", not a skip log.
 *
 * Created after both `focus_sessions` and `music_tracks` so the foreign keys
 * resolve on a fresh database.
 */
export const CREATE_FOCUS_SESSION_TRACKS = `
CREATE TABLE IF NOT EXISTS focus_session_tracks (
  session_id TEXT NOT NULL REFERENCES focus_sessions(id) ON DELETE CASCADE,
  track_id   TEXT NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id, track_id)
);
CREATE INDEX IF NOT EXISTS idx_focus_session_tracks_track
  ON focus_session_tracks(track_id);
`;
