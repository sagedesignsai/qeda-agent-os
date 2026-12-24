/**
 * @qeda/system-motion renderer entry.
 */

export { default as MotionPage } from './renderer/pages/Motion.js';
export { default as MotionBrowserPage } from './renderer/pages/MotionBrowser.js';
export { default } from './renderer/pages/Motion.js';
export { bindMotionRendererHost } from './renderer/host.js';
export { MotionExportApp, MotionPreviewApp, MotionExportStageView } from './renderer/components/motion/export/MotionExportApp.js';
export type { MotionExportStage } from './renderer/components/motion/export/run-motion-export.js';
export { runMotionExport } from './renderer/components/motion/export/run-motion-export.js';
export { waitForMotionAssets } from './lib/motion/asset-readiness.js';
export { motionProgramDurationSeconds } from './lib/motion/showcase-program.js';
export { createBlankMotionDocument, createStarterMotionDocument } from './lib/motion/defaults.js';
export { motionStore } from './renderer/hooks/use-motion-store.js';
