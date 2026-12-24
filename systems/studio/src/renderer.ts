/**
 * @qeda/system-studio renderer entry.
 */

export { default as StudioPage } from './renderer/StudioPage.js';
export { default as StudioCompositionPage } from './renderer/StudioCompositionPage.js';
export { default } from './renderer/StudioPage.js';
export { bindStudioRendererHost } from './renderer/host.js';
export {
  setMotionProgramFrameBackend,
  getMotionProgramFrameBackend,
} from './lib/primitives/motion/backend.js';
export type {
  MotionProgramFrameBackend,
  MotionProgramFrameRequest,
  MotionProgramFrameResult,
} from './lib/primitives/motion/backend.js';
export { setTraceProgramFrameSvg } from './lib/primitives/trace/frame-backend.js';
export type { MotionProgramSnapshot } from './lib/types.js';
export { syncInstalledPrimitivePacks } from './lib/primitives/pack-sync.js';
export { useStudio } from './renderer/hooks/use-studio.js';
export { timelineStore } from './renderer/hooks/use-timeline-store.js';
