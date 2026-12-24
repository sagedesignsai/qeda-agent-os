/**
 * Compatibility shim — Motion frame host now lives in the desktop renderer adapter.
 * Tracked in docs/MONOREPO_MIGRATION.md.
 */
export {
  browserMotionProgramFrameBackend,
  getBrowserMotionProgramFrameBackend,
  disposeMotionProgramFrameHosts,
} from '../../../../renderer/studio-motion-backend';
