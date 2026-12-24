/**
 * __tests__/motion-copilot-tools.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Guards the Motion Copilot's approval surface.
 *
 * The agent used to be built with no `toolApproval` at all, so nothing —
 * scene ops, worldbuilding, the model-building subagent — passed through a
 * policy decision. These tests pin the fixed contract: every exposed tool is
 * classified, reversible scene edits run freely, verification is a read, and an
 * unknown tool fails closed rather than executing.
 * ─────────────────────────────────────────────────────────────────────────────
 */

// tools/worldbuilder.ts statically imports @gltf-transform/core (ESM-only), which
// jest's CJS runtime cannot load. This suite only needs the two tool names, so
// stub the factory instead of dragging the GLB writer into the test process.
jest.mock('../../systems/motion/src/main/tools/worldbuilder', () => ({
  createWorldbuilderTools: () => ({
    'worldbuilder.generateFromLocation': {},
    'worldbuilder.swapModelPool': {},
  }),
}));

import { policyDrift } from '../main/tools/capability';
import {
  motionCopilotApprovalPolicy,
  motionToolPolicies,
} from '../main/tools/policies/motion';
import { buildMotionCopilotTools } from '../main/ai/motion-copilot-agent';
import { PlanManager } from '../main/ai/plan-manager';
import { createBlankMotionDocument } from '../lib/motion/defaults';
import { setApprovalMode } from '../main/tools/approval-mode';

/** The exact tool set the agent receives, built with a stub document. */
const tools = buildMotionCopilotTools({
  getDocument: () => createBlankMotionDocument(),
  apply: () => ({ applied: [], warnings: [] }) as never,
  projectId: 'project-1',
  planManager: new PlanManager(),
});

beforeEach(() => setApprovalMode('supervised'));

describe('motion copilot policy', () => {
  it('classifies every exposed tool, with no stale entries', () => {
    const drift = policyDrift(motionToolPolicies, Object.keys(tools));
    expect(drift.unclassified).toEqual([]);
    expect(drift.stale).toEqual([]);

    expect(motionToolPolicies['motion.scene.director']).toEqual(
      expect.objectContaining({
        capability: 'destructive',
        approval: 'not-applicable',
        reason: expect.any(String),
      }),
    );
    expect(motionToolPolicies['worldbuilder.generateFromLocation']).toEqual(
      expect.objectContaining({
        capability: 'network',
      }),
    );
  });

  it('runs undoable scene edits without approval', () => {
    for (const toolName of [
      'motion.scene.director',
      'motion.environment',
      'motion.scene.keyframe',
      'motion.node.builder',
      'motion.procedural.model',
      'motion.motion.bake',
      'worldbuilder.generateFromLocation',
      'worldbuilder.swapModelPool',
      'applyMotionRecipe',
    ]) {
      expect(
        motionCopilotApprovalPolicy({
          toolCall: { toolName, dynamic: false },
        }),
      ).toBe('not-applicable');
    }
  });

  it('treats verification as a read and delegation as a reversible write', () => {
    for (const toolName of [
      'getMotionCapability',
      'lintMotionProject',
      'renderMotionPreview',
    ]) {
      expect(
        motionCopilotApprovalPolicy({
          toolCall: { toolName, dynamic: false },
        }),
      ).toBe('not-applicable');
    }

    expect(
      motionCopilotApprovalPolicy({
        toolCall: { toolName: 'buildModel', dynamic: false },
      }),
    ).toBe('not-applicable');

    expect(
      motionCopilotApprovalPolicy({
        toolCall: { toolName: 'getProjectBrief', dynamic: false },
      }),
    ).toBe('not-applicable');

    expect(
      motionCopilotApprovalPolicy({
        toolCall: { toolName: 'generateVectorGraphic', dynamic: false },
      }),
    ).toBe('not-applicable');
  });

  it('fails closed on an unclassified tool', () => {
    // The regression: this used to be the state of *every* tool.
    const decision = motionCopilotApprovalPolicy({
      toolCall: { toolName: 'mysteryMotionTool', dynamic: false },
    });
    expect(decision).toEqual(expect.objectContaining({ type: 'denied' }));
    expect((decision as { reason?: string }).reason).toContain(
      'mysteryMotionTool',
    );
  });

  it('keeps the agent tool set bounded, including remote asset tools', () => {
    expect(Object.keys(tools).length).toBeLessThanOrEqual(35);
  });

  it('returns a compact getMotionCapability payload (< 25 KB) by default', async () => {
    const compact = await tools.getMotionCapability.execute!(
      { query: 'product hero', include: 'compact' },
      { toolCallId: 'cap-1', messages: [], context: undefined as never },
    );
    const compactBytes = Buffer.byteLength(JSON.stringify(compact), 'utf-8');
    expect(compactBytes).toBeLessThan(25_000);
    expect((compact as { manifest: { counts?: unknown } }).manifest.counts).toBeDefined();

    const full = await tools.getMotionCapability.execute!(
      { query: 'product hero', include: 'manifest' },
      { toolCallId: 'cap-2', messages: [], context: undefined as never },
    );
    const fullBytes = Buffer.byteLength(JSON.stringify(full), 'utf-8');
    expect(fullBytes).toBeGreaterThan(compactBytes);
  });
});
