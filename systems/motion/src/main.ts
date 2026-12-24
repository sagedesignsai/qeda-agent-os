/**
 * @qeda/system-motion main-process entry.
 * Bind the host from Electron before calling these factories.
 */

export {
  bindMotionHost,
  getMotionHost,
  isMotionHostBound,
} from './main/host.js';
export type {
  MotionHost,
  MotionSqlDatabase,
  MotionWindowLike,
} from './main/host.js';

export { registerMotionProjectsHandlers } from './main/ipc/handlers/motion-projects.js';
export { registerMotionExportHandlers } from './main/ipc/handlers/motion-export.js';
export { registerMotionCopilotHandlers } from './main/ipc/handlers/motion-copilot.js';
export { registerMotionWorldbuilderHandlers } from './main/ipc/handlers/motion-worldbuilder.js';
export { registerModelBuilderHandlers } from './main/ipc/handlers/model-builder.js';
export { registerBuilderLiveHandlers } from './main/ipc/handlers/builder-live.js';
export { registerBuilderReferenceHandlers } from './main/ipc/handlers/builder-references.js';

export * from './main/motion/service.js';
export * from './main/motion/project-store.js';
export * from './main/motion/project-index.js';
export * from './main/motion/asset-store.js';
export * from './main/motion/showcase-package.js';
export * from './main/motion/local-models.js';
export * from './main/motion/remote-assets.js';
export * from './main/motion/render-host.js';
export * from './main/motion/render-jobs.js';
export * from './main/tools/motion.js';
export * from './main/tools/policies/motion.js';
export * from './lib/motion/defaults.js';
export * from './lib/motion/plan.js';
export * from './lib/motion/diff.js';
