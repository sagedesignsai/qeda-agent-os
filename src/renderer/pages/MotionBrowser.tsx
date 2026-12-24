/**
 * Compatibility shim — Motion browser lives in @qeda/system-motion.
 * Tracked in docs/MONOREPO_MIGRATION.md (Phase 4c).
 */
import { ensureMotionRendererHost } from '../motion-renderer-host';
ensureMotionRendererHost();
export { default } from '../../../systems/motion/src/renderer/pages/MotionBrowser';
