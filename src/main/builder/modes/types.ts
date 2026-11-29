/**
 * main/builder/modes/types.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Main-process half of a Model Builder mode: the playbook the agent follows,
 * the tool families it may use, and the limits its output is audited against.
 */

import type { BuilderModeId } from '../../../lib/builder/modes';

export type BuilderToolFamily =
  | 'blender-headless'
  | 'blender-specialist'
  | 'blender-live'
  | 'architect'
  | 'mcp';

export interface BuilderModeConfig {
  id: BuilderModeId;
  /** Mode-specific playbook appended to the shared builder contract. */
  instructions: string;
  toolFamilies: readonly BuilderToolFamily[];
  /** Hard cap on model-package triangles. Warnings start at 80%. */
  triangleBudget: number;
  /** Hard cap on total GLB bytes in the package. */
  packageByteBudget: number;
  maxSteps: number;
}