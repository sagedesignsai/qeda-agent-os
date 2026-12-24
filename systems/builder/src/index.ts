/**
 * @qeda/system-builder
 *
 * First extracted domain system. Desktop code imports this package; the
 * package itself depends only on `@qeda/*` shared libraries.
 */

export const SYSTEM_BUILDER_PACKAGE = '@qeda/system-builder' as const;

export {
  bindBuilderHost,
  getBuilderHost,
  isBuilderHostBound,
  registerBuilderHandlers,
  registerOpencodeSetupHandlers,
} from './main.js';
export type {
  BuilderHost,
  BuilderSqlDatabase,
  BuilderWindowLike,
} from './main.js';
