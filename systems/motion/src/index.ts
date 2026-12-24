/**
 * @qeda/system-motion
 *
 * Motion, Worldbuilder, 3D Model Builder, and Blender domain system.
 * Desktop code imports this package; the package itself depends only on
 * `@qeda/*` shared libraries.
 */

export const SYSTEM_MOTION_PACKAGE = '@qeda/system-motion' as const;

export {
  bindMotionHost,
  getMotionHost,
  isMotionHostBound,
  registerMotionProjectsHandlers,
  registerMotionExportHandlers,
  registerMotionCopilotHandlers,
  registerMotionWorldbuilderHandlers,
  registerModelBuilderHandlers,
  registerBuilderLiveHandlers,
  registerBuilderReferenceHandlers,
} from './main.js';
export type { MotionHost, MotionSqlDatabase, MotionWindowLike } from './main.js';
