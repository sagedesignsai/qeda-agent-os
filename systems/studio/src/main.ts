/**
 * @qeda/system-studio main-process entry.
 * Bind the host from Electron before calling these factories.
 */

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

export { registerStudioHandlers } from './main/ipc/studio.js';
export { registerStudioCompositionHandlers } from './main/ipc/studio-compositions.js';
export { registerStudioPrimitivePackHandlers } from './main/ipc/studio-primitive-packs.js';
export { registerStudioProceduralScoreHandlers } from './main/ipc/studio-procedural-score.js';
export { registerStudioCopilotHandlers } from './main/ipc/studio-copilot.js';
export { registerStudioVoiceoverCopilotHandlers } from './main/ipc/studio-voiceover-copilot.js';

export * from './main/db/studio-store.js';
export * from './main/db/studio-compositions.js';
export * from './main/studio-recorder.js';
export * from './main/studio-export.js';
export * from './main/studio-draft.js';
export {
  MIN_OPTIMIZE_DURATION_MS,
  claimAutomaticMediaPrepAttempt,
  resolveFfprobePath,
  defaultFfprobeRunner,
  defaultFfmpegRunner,
  parseFps,
  probeTake,
  buildOptimizedMediaArgs,
  ensureOptimizedMedia,
} from './main/studio-media-prep.js';
export type {
  FfprobeRunner,
  EnsureOptimizedMediaOptions,
} from './main/studio-media-prep.js';
export * from './main/studio-media-migration.js';
export * from './main/studio-media-rehome.js';
export * from './main/studio-media-cleanup.js';
export * from './main/studio-project-media.js';
export * from './main/studio-preset-media.js';
export * from './main/studio-primitive-packs.js';
export * from './main/studio-thumbs.js';
export * from './main/studio-sign-in-handoff.js';
export * from './main/tools/studio.js';
export * from './main/tools/studio-editing.js';
export * from './main/tools/studio-primitives.js';
export * from './main/tools/studio-orchestration.js';
export * from './main/tools/studio-procedural-audio.js';
export * from './main/tools/studio-project-preview.js';
export * from './main/tools/studio-sign-in.js';
export * from './main/tools/studio-edit-subagent.js';
export * from './main/tools/policies/studio.js';
export * from './main/ai/studio-copilot-agent.js';
export * from './main/ai/studio-showcase-agent.js';
export * from './main/ai/studio-voiceover-copilot-agent.js';
export * from './main/ai/studio-capability.js';
