/**
 * Compatibility shim — implementation moved during Phase 4c.
 * Tracked in docs/MONOREPO_MIGRATION.md.
 */
import { ensureMotionRendererHost } from '../../../renderer/motion-renderer-host';
ensureMotionRendererHost();
export * from '../../../../systems/motion/src/renderer/components/motion/worldbuilder/MotionWorldbuilderPreviewPanel';
