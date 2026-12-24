/**
 * Compatibility shim — implementation moved during Phase 4.
 * Tracked in docs/MONOREPO_MIGRATION.md.
 */
import { ensureBuilderHost } from '../../builder-host';
ensureBuilderHost();
export { registerBuilderHandlers } from '../../../../systems/builder/src/main/register';
