/**
 * tools/policies/trace.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the NovaTrace copilot (createTraceCopilotAgent).
 *
 * The trace copilot creates and animates 2D vector motion compositions. Most
 * operations are additive (creating elements, setting tracks, applying
 * recipes) and run freely. Only `deleteElements` is destructive — it removes
 * elements irrecoverably, so the user is asked to approve.
 *
 * Deliberately ABSENT (the real safety boundary — same pattern as the drafter):
 *   - No shell, filesystem-write, or clipboard tool
 *   - No network tool (no web search, no URL fetch)
 *   - No task or project management WRITE tools (read-only project context and
 *     project-scoped file reads are allowed)
 *   - No email or correspondence tool
 *   - The only mutation surface is the trace project store
 *
 * `exportSvg` is read-only — it generates output without mutating the project.
 * `getTraceCapability` is read-only — it loads documentation.
 * `dispatchOps` is `write-local` — it applies ops (which may include deletes),
 *   but the ops engine is atomic, and the destructive sub-ops within a batch
 *   are rare. The copilot instructions steer toward specific tools, and
 *   `dispatchOps` is the escape hatch for complex atomic mutations.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ToolPolicyMap } from '../capability';

/** Shorthand so the table reads as a classification, not boilerplate. */
const t = (
  capability: ToolPolicyMap[string]['capability'],
): ToolPolicyMap[string] => ({
  capability,
});

export const traceToolPolicies: ToolPolicyMap = {
  // ── Project management (read + write-local) ────────────────────────────────
  getProject: t('read'),

  // ── Project context (read-only — project-scoped files, metadata + brief) ──
  listProjectFiles: t('read'),
  readProjectFile: t('read'),
  getProjectBrief: t('read'),
  createProject: t('write-local'),
  lintProject: t('read'),

  // ── Element creation (additive) ────────────────────────────────────────────
  addElements: t('write-local'),
  updateElements: t('write-local'),
  setCanvas: t('write-local'),

  // ── Animation (additive — tracks are set, not destroyed) ──────────────────
  setTracks: t('write-local'),
  setTracePlaybackLooping: t('write-local'),

  // ── Hierarchy (additive grouping) ─────────────────────────────────────────
  groupElements: t('write-local'),

  // ── Deletion (irreversible — gated) ───────────────────────────────────────
  deleteElements: t('destructive'),

  // ── Defs / gradients (additive) ──────────────────────────────────────────
  setDefs: t('write-local'),

  // ── Recipes (additive — instantiates new elements) ────────────────────────
  applyRecipe: t('write-local'),

  // ── Block registry (search + insert; both additive) ──────────────────────
  searchBlocks: t('read'),
  insertBlock: t('write-local'),

  // ── Look & style (tokens; restyling is opt-in but additive) ──────────────
  listLooks: t('read'),
  setLook: t('write-local'),

  // ── Review notes & readiness audit ───────────────────────────────────────
  getReviewNotes: t('read'),
  addReviewNote: t('write-local'),
  resolveReviewNotes: t('write-local'),
  auditComposition: t('read'),

  // ── Storyboard (additive scene planning) ──────────────────────────────────
  addScene: t('write-local'),
  updateScene: t('write-local'),
  reorderScene: t('write-local'),

  // ── Narration (voice-first timing; stores lines + retimes scenes) ─────────
  setNarration: t('write-local'),
  // Metered TTS: gated by the default `cost` approval policy.
  generateNarrationVoice: t('cost'),

  // ── Camera (screen-space framing over the whole graph) ────────────────────
  setCamera: t('write-local'),

  // ── Export (read-only — generates output, does not mutate) ────────────────
  exportSvg: t('read'),

  // ── Visual verification (read-only — vision-model review of rendered frames) ─
  renderTracePreview: t('read'),

  // ── Capability discovery (read-only — loads docs) ──────────────────────────
  getTraceCapability: t('read'),
  loadSkill: t('read'),

  // ── Raw ops (write-local — destructive op kinds are rejected in the tool) ──
  dispatchOps: t('write-local'),

  // ── Subagent delegation (additive composition) ─────────────────────────────
  buildComposition: t('write-local'),
  // Generates a plan only; the parent applies returned tracks through setTracks.
  animateSvg: t('write-local'),
  // Generates vector artwork and inserts it as editable layers.
  generateVectorGraphic: t('write-local'),

  // ── Planning (tools/plan.ts) ───────────────────────────────────────────────
  createPlan: t('write-local'),
  updatePlanItem: t('write-local'),
};
