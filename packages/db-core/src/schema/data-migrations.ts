/** @qeda/db-core schema slice: data-migrations */

// ─── Data migrations (idempotent) ─────────────────────────────────────────────

/**
 * Rename the workspace RAG pseudo-URI scheme after the Docugent → Qeda
 * rebrand. `chunks.file_path` is persisted data (see tools/workspace-rag.ts),
 * so a code-only rename would orphan every previously indexed page: the
 * cleanup query deletes by exact path, and search filters by prefix, so stale
 * `docugent-page://` rows would never be re-indexed or matched again.
 *
 * Safe to run on every launch — the WHERE clause matches nothing once applied.
 */
export const MIGRATE_RAG_URI_SCHEME = `
UPDATE chunks
   SET file_path = 'qeda-page://' || substr(file_path, length('docugent-page://') + 1)
 WHERE file_path LIKE 'docugent-page://%';
`;

/**
 * Rename the workspace RAG pseudo-URI scheme after the Vellum → Qeda rebrand.
 * `chunks.file_path` is persisted data, so a code-only rename would orphan
 * every previously indexed page. Safe to run on every launch.
 */
export const MIGRATE_RAG_URI_SCHEME_V2 = `
UPDATE chunks
   SET file_path = 'qeda-page://' || substr(file_path, length('vellum-page://') + 1)
 WHERE file_path LIKE 'vellum-page://%';
`;

/**
 * Create the Inbox project. `INSERT OR IGNORE` makes it a no-op once present.
 * Deterministic id so tasks can default to it without a lookup.
 */
export const MIGRATE_INBOX_PROJECT = `
INSERT OR IGNORE INTO projects (id, name, description, status, icon, sort_order)
VALUES ('inbox', 'Inbox', 'Unsorted capture — file these into a project.', 'active', 'inbox', -1);
`;

/**
 * Adopt every task that predates projects. Converges: once a task has a
 * project, the WHERE clause no longer matches it.
 */
export const MIGRATE_ASSIGN_ORPHAN_TASKS = `
UPDATE tasks SET project_id = 'inbox' WHERE project_id IS NULL;
`;

/**
 * Adopt pre-existing knowledge into its project.
 *
 * `notebooks.project_id` is the knowledge side's copy of the link that
 * `projects.notebook_id` already holds, and `pages.project_id` /
 * `research_runs.project_id` inherit from their notebook. They are denormalised
 * so a project can read its own knowledge directly instead of through a join
 * that a missing or stale `projects.notebook_id` silently empties — which is
 * exactly how a notebook with 100+ blocks ends up looking orphaned while the
 * project page shows nothing.
 *
 * Only ever fills NULLs, so it converges: once a row agrees with its notebook the
 * WHERE clause stops matching, and a page deliberately left unscoped (its
 * notebook belongs to no project) is never adopted.
 *
 * Ordering matters — this runs after MIGRATE_INBOX_PROJECT and after the
 * `ALTER TABLE` column guards in `applyMigrations`, which add these columns to
 * databases written by an earlier build.
 */
export const MIGRATE_PROJECT_SCOPE_KNOWLEDGE = `
UPDATE notebooks
   SET project_id = (SELECT p.id FROM projects p WHERE p.notebook_id = notebooks.id LIMIT 1)
 WHERE project_id IS NULL
   AND EXISTS (SELECT 1 FROM projects p WHERE p.notebook_id = notebooks.id);

UPDATE pages
   SET project_id = (SELECT n.project_id FROM notebooks n WHERE n.id = pages.notebook_id)
 WHERE project_id IS NULL
   AND EXISTS (
         SELECT 1 FROM notebooks n
          WHERE n.id = pages.notebook_id AND n.project_id IS NOT NULL
       );

UPDATE research_runs
   SET project_id = COALESCE(
         (SELECT n.project_id FROM notebooks n WHERE n.id = research_runs.notebook_id),
         (SELECT pg.project_id FROM pages pg WHERE pg.id = research_runs.page_id)
       )
 WHERE project_id IS NULL
   AND (
         EXISTS (SELECT 1 FROM notebooks n
                  WHERE n.id = research_runs.notebook_id AND n.project_id IS NOT NULL)
      OR EXISTS (SELECT 1 FROM pages pg
                  WHERE pg.id = research_runs.page_id AND pg.project_id IS NOT NULL)
       );
`;

/**
 * Statements that rewrite existing rows. Kept separate from
 * MIGRATION_STATEMENTS (which is DDL and may be applied by tests against a
 * fresh in-memory database) because these only matter for databases written by
 * a previous build. Like the DDL, every statement must be idempotent.
 */
export const DATA_MIGRATIONS: readonly string[] = [
  MIGRATE_RAG_URI_SCHEME,
  MIGRATE_RAG_URI_SCHEME_V2,
  MIGRATE_INBOX_PROJECT,
  MIGRATE_ASSIGN_ORPHAN_TASKS,
  MIGRATE_PROJECT_SCOPE_KNOWLEDGE,
];
