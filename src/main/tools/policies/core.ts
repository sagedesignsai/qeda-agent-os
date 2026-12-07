/**
 * tools/policies/core.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the shared core toolkit (`tools/core.ts`).
 *
 * Every agent gets the same four groups — project context, web research,
 * visual inspection, and illustration — so their classifications must agree
 * everywhere. Keeping them in one map and spreading it into each agent's
 * policy is what prevents "webSearch is fine for Chat but denied for Motion".
 *
 * `illustrate` is `cost`: it writes a local asset and may call a metered vision
 * model to review the render. The chat policy loosens it to `not-applicable`
 * because the user is present for the call, matching the other cost tools
 * there; copilots keep the strict default.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ToolPolicyMap } from '../capability.js';

/** Shorthand so the table below reads as a classification, not boilerplate. */
const t = (
  capability: ToolPolicyMap[string]['capability'],
): ToolPolicyMap[string] => ({
  capability,
});

export const coreToolPolicies: ToolPolicyMap = {
  // ── Project context (tools/core.ts + tools/project-files.ts + tools/repo.ts) ─
  getProjectContext: t('read'),
  listProjects: t('read'),
  listProjectFiles: t('read'),
  readProjectFile: t('read'),
  gitStatus: t('read'),
  gitLog: t('read'),
  gitDiffStat: t('read'),
  grepSearch: t('read'),

  // ── Web research (tools/web.ts + tools/services.ts) ────────────────────────
  webSearch: t('network'),
  fetchUrl: t('network'),
  libraryDocs: t('network'),

  // ── Visual inspection (tools/vision.ts) ────────────────────────────────────
  analyzeViewport: t('read'),
  scorePreview: t('read'),
  validateComposition: t('read'),
  checkConsistency: t('read'),

  // ── Deterministic illustration (tools/illustration.ts) ─────────────────────
  illustrate: t('cost'),
};
