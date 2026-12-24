/**
 * @qeda/db-core schema composition: no duplicate or missing DDL, deterministic
 * order, and parity with MIGRATION_STATEMENTS.
 */

import {
  MIGRATION_STATEMENT_NAMES,
  MIGRATION_STATEMENTS,
  CREATE_SESSIONS,
  CREATE_PAGES_FTS,
  CREATE_EMBEDDINGS,
  applyMigrations,
} from '@qeda/db-core';
import Database from 'better-sqlite3';

describe('@qeda/db-core schema registry', () => {
  it('keeps MIGRATION_STATEMENTS aligned with the ordered name list', () => {
    expect(MIGRATION_STATEMENT_NAMES).toHaveLength(64);
    expect(new Set(MIGRATION_STATEMENT_NAMES).size).toBe(64);
    expect(MIGRATION_STATEMENTS).toHaveLength(MIGRATION_STATEMENT_NAMES.length);
    expect(MIGRATION_STATEMENTS[0]).toBe(CREATE_SESSIONS);
    expect(MIGRATION_STATEMENTS).toContain(CREATE_PAGES_FTS);
  });

  it('does not put the sqlite-vec embeddings helper in the DDL list', () => {
    expect(MIGRATION_STATEMENT_NAMES).not.toContain('CREATE_EMBEDDINGS');
    expect(CREATE_EMBEDDINGS(1536)).toContain('USING vec0');
  });

  it('applies the composed registry to an in-memory database', () => {
    const db = new Database(':memory:');
    applyMigrations(db);
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name",
      )
      .all() as Array<{ name: string }>;
    const names = tables.map((row) => row.name);
    expect(names).toContain('sessions');
    expect(names).toContain('pages_fts');
    expect(names).toContain('schema_migrations');
    db.close();
  });
});
