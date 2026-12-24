/**
 * main/builder/modes/index.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Mode registry for the main process.
 */

import type { BuilderModeId } from '@qeda/ipc-contracts';
import { architectMode } from './architect';
import { hardSurfaceMode } from './hard-surface';
import type { BuilderModeConfig } from './types';

const MODES: Record<BuilderModeId, BuilderModeConfig> = {
  architect: architectMode,
  'hard-surface': hardSurfaceMode,
};

export function getBuilderModeConfig(mode: BuilderModeId | undefined): BuilderModeConfig {
  return MODES[mode ?? 'hard-surface'] ?? hardSurfaceMode;
}

export type { BuilderModeConfig } from './types';