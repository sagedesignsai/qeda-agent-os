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
 *   - `motion.scene.director` can remove or reparent nodes, so its capability is
 *     `destructive` with an explicit `not-applicable` override: changes apply
 *     directly as one undoable editor turn and a save conflict keeps the
 *     user's copy.
 *   - Other scene tools apply an op batch to the currently open document. The
 *     editor shows the change and undo reverses it, so these are `write-local`
 *     and auto-approved — the same treatment as Studio's timeline edits.
 *   - `buildModel` runs the Model Builder subagent and imports its package as
 *     ordinary undoable ops, matching the chat agent's treatment of subagents:
 *     `write-local` with an explicit `not-applicable` override.
 *   - `worldbuilder.generateFromLocation` fetches terrain/elevation data over
 *     the network before mutating the scene, so it is classified `network`
 *     (auto-run).
 *   - Verification tools are reads (`lintMotionProject`, `renderMotionPreview`).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { createApprovalPolicy, type ToolPolicyMap } from '@qeda/agent-core';
import { coreToolPolicies } from '../../host';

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
  'motion.scene.director': t(
    'destructive',
    'not-applicable',
    'Applied directly; the editor document is one undoable turn and a save conflict keeps the user’s copy.',
  ),
  'motion.environment': t('write-local'),
  'motion.scene.keyframe': t('write-local'),
  'motion.node.builder': t('write-local'),
  'motion.procedural.model': t('write-local'),
  'motion.motion.bake': t('write-local'),
  'motion.asset.search': t('network'),
  'motion.asset.variants': t('network'),
  'motion.asset.import': t('network'),

  // ── Worldbuilding (tools/worldbuilder.ts) ──────────────────────────────────
  // Generating a site fetches terrain/elevation data over the network before
  // producing an undoable scene change.
  'worldbuilder.generateFromLocation': t('network'),
  'worldbuilder.swapModelPool': t('write-local'),

  // ── Recipes (tools/motion-recipe-tool.ts) ──────────────────────────────────
  applyMotionRecipe: t('write-local'),

  // ── Capability + verification ──────────────────────────────────────────────
  getMotionCapability: t('read'),
  loadSkill: t('read'),
  'motion.inspect': t('read'),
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

  // ── Shared core toolkit (tools/core.ts) ────────────────────────────────────
  ...coreToolPolicies,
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
