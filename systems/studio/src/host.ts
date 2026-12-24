export {
  bindStudioHost,
  getStudioHost,
  isStudioHostBound,
} from './main/host.js';
export type {
  StudioHost,
  StudioSqlDatabase,
  StudioWindowLike,
} from './main/host.js';
export {
  bindStudioRendererHost,
  getStudioRendererHost,
} from './renderer/host.js';
export type { StudioRendererHost } from './renderer/host.js';
export { setMotionProgramFrameBackend } from './lib/primitives/motion/backend.js';
export { setTraceProgramFrameSvg } from './lib/primitives/trace/frame-backend.js';
