/**
 * Compatibility shim — implementation moved during Phase 4b.
 * Tracked in docs/MONOREPO_MIGRATION.md.
 */
import { ensureStudioRendererHost } from '../studio-renderer-host';
ensureStudioRendererHost();
export { StudioCompositionPage as default } from '@qeda/system-studio/renderer';
