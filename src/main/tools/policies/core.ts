/**
 * main/tools/policies/core.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the shared core toolkit (`tools/core.ts`).
 * Spread into per-agent policy maps (motionToolPolicies, desktopToolPolicies).
 */

import type { ToolPolicyMap } from '../capability.js';
import { visionToolPolicies } from './vision.js';

const t = (
  capability: ToolPolicyMap[string]['capability'],
  approval?: ToolPolicyMap[string]['approval'],
  reason?: string,
): ToolPolicyMap[string] =>
  approval ? { capability, approval, reason } : { capability };

export const coreToolPolicies: ToolPolicyMap = {
  generateGraphic: t('write-local'),
  // ── Project reads ──────────────────────────────────────────────────────────
  // `getProjectBrief` runs a read-only subagent over project metadata, files
  // and repo tools; it returns a brief and changes nothing.
  getProjectBrief: t('read'),
  listProjectFiles: t('read'),
  readProjectFile: t('read'),

  // ── Web ────────────────────────────────────────────────────────────────────
  webSearch: t('network'),
  fetchUrl: t('network'),
  libraryDocs: t('network'),

  // ── Vision ─────────────────────────────────────────────────────────────────
  ...visionToolPolicies,

  // ── Shared Vector Graphics Specialist ─────────────────────────────────────
  // Creates a local Trace project and SVG/PNG assets; all local and reversible.
  generateVectorGraphic: t('write-local'),
};
