/**
 * Migration runner. Uses a lightweight DB adapter so this package stays free
 * of better-sqlite3 and sqlite-vec.
 */

import { CREATE_MIGRATIONS } from './schema/core.js';
import { DATA_MIGRATIONS } from './schema/data-migrations.js';
import { MIGRATION_STATEMENTS } from './registry.js';

export interface SchemaDatabase {
  exec: (sql: string) => unknown;
  prepare?: (sql: string) => { all: () => Array<{ name: string }> };
}

/** First meaningful line of a DDL string, for logging which step failed. */
function firstStatementLine(statement: string): string {
  return (
    statement
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '<empty>'
  );
}

function describeMigrationError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Apply every migration to the given database handle.
 *
 * The sqlite-vec `embeddings` table is intentionally NOT created here: it is a
 * native virtual table created by db/client.ts after the extension loads, and
 * tests run without the extension.
 */
export function applyMigrations(db: SchemaDatabase): void {
  db.exec(CREATE_MIGRATIONS);

  // Each statement runs independently and a failure is reported, not fatal.
  //
  // This used to be a plain `for` loop, which meant one bad statement aborted
  // every statement after it — silently, because nothing caught it. A database
  // in that half-migrated state cannot recover on the next launch either: the
  // same statement throws again at the same point, so a transient or
  // order-dependent failure becomes permanent. Each statement is idempotent, so
  // retrying the remainder on the next launch is always safe.
  MIGRATION_STATEMENTS.forEach((statement, index) => {
    try {
      db.exec(statement);
    } catch (error) {
      console.warn(
        `[db] migration statement #${index} failed and was skipped: ${describeMigrationError(error)}\n${firstStatementLine(statement)}`,
      );
    }
  });

  // Ensure optional columns exist on databases written by an earlier build.
  // This must run BEFORE DATA_MIGRATIONS, because some data migrations (the
  // orphan-task adoption below) reference those columns.
  if (typeof db.prepare === 'function') {
    const columnsOf = (table: string): string[] =>
      db.prepare!(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => c.name);

    /**
     * Add one column, tolerating a table that does not exist yet and a column
     * that is already there.
     *
     * Deliberately per-statement rather than one big try/catch: the previous
     * single try wrapped every back-fill below, so the first failure silently
     * skipped all of the later ones. That is how a database ended up carrying
     * `tasks.project_id` but not `chunks.project_id`, `builder_sessions.engine`,
     * or the knowledge project-scope columns, with nothing in the log.
     */
    const addColumn = (table: string, column: string, definition: string) => {
      try {
        const columns = columnsOf(table);
        // No rows means the table is absent; there is nothing to add a column to.
        if (columns.length === 0) return;
        if (!columns.includes(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        }
      } catch (error) {
        console.warn(
          `[db] back-fill skipped: ${table}.${column} — ${describeMigrationError(error)}`,
        );
      }
    };

    /** Idempotent DDL that is safe to retry but must not abort the chain. */
    const execOptional = (label: string, sql: string) => {
      try {
        db.exec(sql);
      } catch (error) {
        console.warn(
          `[db] ${label} failed and was skipped: ${describeMigrationError(error)}`,
        );
      }
    };

    addColumn('terminal_blocks', 'duration_ms', 'INTEGER');

    addColumn('terminal_sessions', 'cwd', "TEXT NOT NULL DEFAULT ''");
    addColumn('terminal_sessions', 'env', "TEXT NOT NULL DEFAULT '{}'");
    addColumn(
      'terminal_sessions',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );

    addColumn('tasks', 'estimate_mins', 'INTEGER');
    addColumn(
      'tasks',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );
    addColumn('tasks', 'autonomous', 'INTEGER NOT NULL DEFAULT 0');

    // ACP sessions remember the agent they were started with, so restore and
    // history reconnects do not fall back to whatever is selected today.
    addColumn('builder_sessions', 'acp_agent', 'TEXT');
    addColumn('builder_session_history', 'acp_agent', 'TEXT');

    addColumn(
      'task_blocks',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );

    addColumn(
      'sessions',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );
    addColumn('sessions', 'context_json', 'TEXT');

    addColumn(
      'documents',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );

    addColumn(
      'studio_takes',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );
    addColumn('studio_takes', 'effects_json', 'TEXT');
    addColumn('studio_takes', 'overlays_json', 'TEXT');
    addColumn('studio_takes', 'video_crop_json', 'TEXT');
    addColumn('studio_takes', 'probe_json', 'TEXT');

    // 1 while a track is indexed from its filename alone and its tags have not
    // been read yet. Existing rows default to 0: they were fully parsed.
    addColumn('music_tracks', 'meta_pending', 'INTEGER NOT NULL DEFAULT 0');
    addColumn('studio_takes', 'optimized_path', 'TEXT');
    addColumn('studio_takes', 'filmstrip_path', 'TEXT');
    addColumn('studio_takes', 'waveform_path', 'TEXT');
    addColumn('studio_takes', 'media_ready_at', 'INTEGER');
    addColumn('studio_takes', 'media_assets_json', 'TEXT');
    addColumn('studio_takes', 'tracks_json', 'TEXT');
    addColumn('studio_takes', 'scenes_json', 'TEXT');
    addColumn('studio_takes', 'active_scene_id', 'TEXT');
    addColumn('studio_takes', 'sequence_json', 'TEXT');
    addColumn('studio_takes', 'trace_programs_json', 'TEXT');
    addColumn('studio_takes', 'motion_programs_json', 'TEXT');

    // `code_project_id` references code_projects, which is created in
    // MIGRATION_STATEMENTS above. On a legacy database that table does not
    // exist yet at this point, so this back-fill can legitimately fail —
    // addColumn logs and continues rather than taking the rest with it, and
    // the next launch retries it once the table exists.
    addColumn(
      'chunks',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );
    addColumn(
      'chunks',
      'code_project_id',
      'TEXT REFERENCES code_projects(id) ON DELETE CASCADE',
    );

    addColumn('builder_sessions', 'engine', "TEXT NOT NULL DEFAULT 'opencode'");
    // Durable Local Builder context. Without these, a restart loses the
    // conversation and the re-attached feed even when the worktree survives.
    addColumn('builder_sessions', 'messages_json', 'TEXT');
    addColumn('builder_sessions', 'events_json', 'TEXT');

    // One-shot awards (task/step completion, daily bonuses) carry a key so a
    // retried IPC call, a reopened task, or a second renderer mount cannot
    // farm XP. Declared in CREATE_XP_LEDGER for new databases; added here for
    // databases created before the column existed. The unique index is created
    // below, after the column, for the reason documented at the index block.
    addColumn('xp_ledger', 'idempotency_key', 'TEXT');

    // Knowledge-side project scope. Added after notebooks/pages/research_runs
    // first shipped, so existing databases get the columns here and the
    // MIGRATE_PROJECT_SCOPE_KNOWLEDGE backfill below fills them in.
    addColumn(
      'notebooks',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );
    addColumn(
      'pages',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );
    addColumn(
      'research_runs',
      'project_id',
      'TEXT REFERENCES projects(id) ON DELETE SET NULL',
    );

    // Presence: edited_at column for tracking edit events separately from status
    addColumn('presence_items', 'edited_at', 'INTEGER');

    // Presence: best_streak for historical tracking
    addColumn('presence_profile', 'best_streak', 'INTEGER NOT NULL DEFAULT 0');

    execOptional(
      'presence activity backfill',
      `INSERT OR IGNORE INTO presence_activity
         (id, project_id, date, source, item_id, created_at)
       SELECT lower(hex(randomblob(16))), pb.project_id,
              date(pi.updated_at, 'unixepoch', 'localtime'),
              CASE WHEN MAX(CASE WHEN pi.status = 'edited' THEN 1 ELSE 0 END) = 1
                   THEN 'edited' ELSE 'done' END,
              NULL, MAX(pi.updated_at)
       FROM presence_items pi
       JOIN presence_batches pb ON pb.id = pi.batch_id
       WHERE pb.project_id IS NOT NULL
         AND pi.status IN ('done', 'edited')
       GROUP BY pb.project_id, date(pi.updated_at, 'unixepoch', 'localtime')`,
    );
    execOptional(
      'presence post activity backfill',
      `INSERT OR IGNORE INTO presence_activity
         (id, project_id, date, source, item_id, created_at)
       SELECT lower(hex(randomblob(16))), project_id,
              date(posted_at, 'unixepoch', 'localtime'),
              'posted', NULL, MAX(posted_at)
       FROM presence_posts
       WHERE project_id IS NOT NULL
       GROUP BY project_id, date(posted_at, 'unixepoch', 'localtime')`,
    );
    execOptional(
      'presence edited status migration',
      `UPDATE presence_items
       SET status = 'pending', edited_at = COALESCE(edited_at, updated_at)
       WHERE status = 'edited'`,
    );

    // Indexes on back-filled columns are created HERE, never inline in the
    // CREATE TABLE statements above, and that placement is load-bearing:
    // `CREATE TABLE IF NOT EXISTS` is a no-op on a database written by an
    // earlier build, so an inline `CREATE INDEX ... (project_id)` would run
    // against a table that does not have the column yet, throw, and — inside
    // the migration loop — abort every statement after it. That is exactly
    // what `chunks` did, and it deadlocked the migration permanently.
    // Unconditional because `IF NOT EXISTS` already makes this idempotent.
    execOptional(
      'idx_chunks_project',
      'CREATE INDEX IF NOT EXISTS idx_chunks_project ON chunks(project_id)',
    );
    execOptional(
      'idx_chunks_code_project',
      'CREATE INDEX IF NOT EXISTS idx_chunks_code_project ON chunks(code_project_id)',
    );
    execOptional(
      'idx_notebooks_project',
      'CREATE INDEX IF NOT EXISTS idx_notebooks_project ON notebooks(project_id)',
    );
    execOptional(
      'idx_pages_project',
      'CREATE INDEX IF NOT EXISTS idx_pages_project ON pages(project_id)',
    );
    execOptional(
      'idx_research_runs_project',
      'CREATE INDEX IF NOT EXISTS idx_research_runs_project ON research_runs(project_id)',
    );
    // Partial so the repeatable awards (pomodoro minutes) can have NULL keys.
    execOptional(
      'idx_xp_ledger_idempotency',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_xp_ledger_idempotency ON xp_ledger(idempotency_key) WHERE idempotency_key IS NOT NULL',
    );
  }

  // Data migrations run last: the Inbox project must exist before orphan tasks
  // can adopt it, and the columns above must exist before the UPDATE runs.
  DATA_MIGRATIONS.forEach((statement, index) => {
    try {
      db.exec(statement);
    } catch (error) {
      console.warn(
        `[db] data migration #${index} failed and was skipped: ${describeMigrationError(error)}\n${firstStatementLine(statement)}`,
      );
    }
  });
}
