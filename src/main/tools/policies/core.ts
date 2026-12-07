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
  // ── Project & repo reads ───────────────────────────────────────────────────
  getProjectContext: t('read'),
  listProjectFiles: t('read'),
  readProjectFile: t('read'),
  gitStatus: t('read'),
  gitLog: t('read'),
  gitDiffStat: t('read'),
  grepSearch: t('read'),

  // ── Web ────────────────────────────────────────────────────────────────────
  webSearch: t('network'),
  fetchUrl: t('network'),
  libraryDocs: t('network'),

  // ── Vision ─────────────────────────────────────────────────────────────────
  ...visionToolPolicies,

  // ── Deterministic illustration ─────────────────────────────────────────────
  illustrate: t(
    'cost',
    'not-applicable',
    'Deterministic local SVG/chart rasterization via sharp; no metered model or diffusion spend.',
  ),
};
