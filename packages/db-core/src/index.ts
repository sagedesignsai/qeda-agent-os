/**
 * @qeda/db-core
 *
 * Domain SQLite DDL, composed migration registry, and a native-free runner.
 */

export const DB_CORE_PACKAGE = '@qeda/db-core' as const;

export * from './schema/core.js';
export * from './schema/chat.js';
export * from './schema/workspace.js';
export * from './schema/projects.js';
export * from './schema/tasks.js';
export * from './schema/terminal.js';
export * from './schema/documents.js';
export * from './schema/studio.js';
export * from './schema/builder.js';
export * from './schema/correspondence.js';
export * from './schema/motion-trace.js';
export * from './schema/music.js';
export * from './schema/presence.js';
export * from './schema/usage.js';
export * from './schema/data-migrations.js';
export {
  MIGRATION_STATEMENTS,
  MIGRATION_STATEMENT_NAMES,
} from './registry.js';
export { applyMigrations } from './migrate.js';
export type { SchemaDatabase } from './migrate.js';
