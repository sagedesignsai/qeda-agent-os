/**
 * @qeda/system-builder main-process entry.
 * Bind the host from Electron before calling these factories.
 */

export {
  bindBuilderHost,
  getBuilderHost,
  isBuilderHostBound,
} from './main/host.js';
export type {
  BuilderHost,
  BuilderSqlDatabase,
  BuilderWindowLike,
  BuilderSettingsSlice,
} from './main/host.js';

export * from './main/register.js';
export * from './main/register-opencode.js';
export * from './main/db/builder-sessions.js';
export * from './main/db/code-projects.js';
export * from './main/preview.js';
export * from './main/session-manager.js';
export * from './main/tools/coding-tools.js';
export * from './main/client.js';
export * from './main/workspace.js';
export * from './main/code-projects.js';
export * from './main/acp-engine.js';
export * from './main/local-engine.js';
export * from './main/session-events.js';
export * from './main/opencode/bridge.js';
export * from './main/opencode/detection.js';
export * from './main/opencode/registration.js';
export * from './main/opencode/runtime-config.js';
export * from './main/opencode/session-binding.js';
export * from './main/sandbox/e2b.js';
