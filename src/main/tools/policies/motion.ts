/**
 * tools/policies/motion.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the Motion Copilot (createMotionCopilotAgent).
 *
 * The Motion Copilot was the last copilot with no approval table at all: its
 * agent factory never passed `toolApproval`, so every tool ran without a policy
 * decision — not even the fail-closed "unclassified" denial the other surface
 * policies provide. That is safe only for as long as nothing dangerous is added
 * to the set, which is not a guarantee. This table makes the set declarative and
 * gives a new tool a classification the day it is added.
 *
 * Safety model:
 *   - Every scene tool applies an op batch to the currently open document. The
 *     editor shows the change and undo reverses it, so these are `write-local`
 *     and auto-approved — the same treatment as Studio's timeline edits.
 *   - `buildModel` runs the Model Builder subagent and imports its package as
 *     ordinary undoable ops, matching the chat agent's treatment of subagents:
 *     `write-local` with an explicit `not-applicable` override.
 *   - `worldbuilder.generateFromLocation` also fetches terrain/elevation data,
 *     but the part worth classifying is the document mutation it produces.
 *   - Verification tools are reads. `renderMotionPreview` is a read that
 *     deliberately fails (no offscreen renderer in this build) so an agent can
 *     never mistake a stand-in for a visual check.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { createApprovalPolicy, type ToolPolicyMap } from '../capability';

/** Shorthand so the table below reads as a classification, not as boilerplate. */
const t = (
  capability: ToolPolicyMap[string]['capability'],
  approval?: ToolPolicyMap[string]['approval'],
  reason?: string,
): ToolPolicyMap[string] =>
  approval ? { capability, approval, reason } : { capability };

export const motionToolPolicies: ToolPolicyMap = {
  // ── Scene authoring (tools/motion.ts) ──────────────────────────────────────
  // Op batches applied to the open document: visible in the editor, undoable.
  'motion.scene.director': t('write-local'),
  'motion.environment': t('write-local'),
  'motion.scene.keyframe': t('write-local'),
  'motion.node.builder': t('write-local'),
  'motion.procedural.model': t('write-local'),
  'motion.motion.bake': t('write-local'),

  // ── Worldbuilding (tools/worldbuilder.ts) ──────────────────────────────────
  // Generating a site also fetches terrain data; the result is a scene change,
  // which is the part the user can see and undo.
  'worldbuilder.generateFromLocation': t('write-local'),
  'worldbuilder.swapModelPool': t('write-local'),

  // ── Recipes (tools/motion-recipe-tool.ts) ──────────────────────────────────
  applyMotionRecipe: t('write-local'),

  // ── Capability + verification ──────────────────────────────────────────────
  getMotionCapability: t('read'),
  lintMotionProject: t('read'),
  renderMotionPreview: t('read'),

  // ── Sub-agent delegation ───────────────────────────────────────────────────
  // An autonomous builder that imports one package as undoable ops. Same
  // treatment as chat's studioEdit / focusPlan subagents.
  buildModel: t(
    'write-local',
    'not-applicable',
    'Delegates to the Model Builder subagent and imports the resulting package as one undoable op batch.',
  ),

  // ── Planning (tools/plan.ts) ───────────────────────────────────────────────
  createPlan: t('write-local'),
  updatePlanItem: t('write-local'),
};

/**
 * The Motion Copilot's approval gate, derived from the table above.
 *
 * The agent factory must pass this as `toolApproval` unless it is running as a
 * subagent (subagents cannot use approval flows).
 */
export const motionCopilotApprovalPolicy = createApprovalPolicy(
  motionToolPolicies,
);
