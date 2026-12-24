/**
 * Compatibility shim — implementation moved during Phase 4b.
 * Tracked in docs/MONOREPO_MIGRATION.md.
 */
import { ensureStudioHost } from '../../studio-host';
ensureStudioHost();
export * from '../../../../systems/studio/src/main/ipc/studio-voiceover-copilot';
