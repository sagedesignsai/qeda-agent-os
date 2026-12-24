/**
 * __tests__/agent-capabilities.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The capability mechanism, and the §5.2 exhaustiveness guarantee.
 *
 * Per-agent declarations mean nothing at the type level forces a tool to be
 * classified — the AI SDK's `Tool` type is a closed union with no metadata slot
 * (and its `needsApproval` field is deprecated in v7). So this file IS the
 * enforcement mechanism, and a new tool added to an agent without a class must
 * fail here.
 *
 * It also pins the behaviour that must not drift while refactoring the policy:
 * the chat agent's four pre-existing approval guardrails, and the derivation
 * table itself.
 *
 * See docs/agent-tooling-spec.md §3–§5 and §8.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  createApprovalPolicy,
  defaultApprovalFor,
  deriveApproval,
  policyDrift,
  type Capability,
  type ToolPolicyMap,
} from '../main/tools/capability';
import {
  normalizeApprovalMode,
  setApprovalMode,
} from '../main/tools/approval-mode';
import {
  CHAT_TOOL_NAMES,
  allTools,
  chatToolPolicies,
  chatTools,
  copilotToolPolicies,
  desktopToolPolicies,
  missingChatTools,
} from '../main/tools/index';
import { studioToolPolicies } from '../main/tools/policies/studio';
import { copilotTools } from '../main/ai/task-copilot-agent';

/**
 * Ceilings from spec §8, re-based on chat's four-ring tool set.
 *
 * Chat used to receive `allTools` — the union of every group, 163 tools — which
 * is why its ceiling was 163. It now receives `chatTools`: application knowledge,
 * context/reads, research/authoring, and delegation. The union is still ceiling'd
 * separately because the autonomous operator and the Tools page still use it.
 *
 * A ceiling is a budget, not a target: chat's set should get SMALLER when a verb
 * can be replaced by routing to the surface that owns it. Raise a ceiling only
 * in the same change that adds a capability, and say why in the commit.
 */
// Chat and Focus share the `getProjectBrief` subagent, which replaces the
// separate project-context, git and grep tools. The desktop union drops those
// old entries too.
// The union now includes Chat's scoped skill loader, project graphics, and the
// read-only artifact inspectors introduced by the surface charter.
const CEILING = { chat: 90, all: 190, copilot: 52 } as const;

// The policy reads the process-wide mode lazily. These tests pin it to the
// default so a mode test can never leak into the classification assertions.
beforeEach(() => setApprovalMode('supervised'));

describe('capability derivation', () => {
  it('gates destructive and cost, and nothing else, by default', () => {
    expect(defaultApprovalFor('destructive')).toBe('user-approval');
    expect(defaultApprovalFor('cost')).toBe('user-approval');

    // An agent that cannot act, reach out, or record a change is not an agent.
    expect(defaultApprovalFor('read')).toBe('not-applicable');
    expect(defaultApprovalFor('write-local')).toBe('not-applicable');
    expect(defaultApprovalFor('network')).toBe('not-applicable');
  });

  it('lets an override win in either direction', () => {
    expect(
      deriveApproval({ capability: 'write-local', approval: 'user-approval' }),
    ).toBe('user-approval');
    expect(
      deriveApproval({ capability: 'cost', approval: 'not-applicable' }),
    ).toBe('not-applicable');
  });
});

describe('approval modes', () => {
  const policies: ToolPolicyMap = {
    readThing: { capability: 'read' },
    writeThing: { capability: 'write-local' },
    guardedWrite: {
      capability: 'write-local',
      approval: 'user-approval',
      reason: 'test double for writeFile/writeClipboard',
    },
    nukeThing: { capability: 'destructive' },
    paidThing: { capability: 'cost' },
  };

  const decide = (mode: 'supervised' | 'agent' | 'autopilot', toolName: string) =>
    createApprovalPolicy(policies, { mode })({ toolCall: { toolName } });

  it('supervised matches the capability table exactly', () => {
    expect(decide('supervised', 'writeThing')).toBe('not-applicable');
    expect(decide('supervised', 'guardedWrite')).toBe('user-approval');
    expect(decide('supervised', 'nukeThing')).toBe('user-approval');
    expect(decide('supervised', 'paidThing')).toBe('user-approval');
  });

  it('agent bypasses reversible and metered work, but keeps the destructive stop', () => {
    expect(decide('agent', 'guardedWrite')).toBe('not-applicable');
    expect(decide('agent', 'paidThing')).toBe('not-applicable');
    expect(decide('agent', 'nukeThing')).toBe('user-approval');
  });

  it('agent still asks for a dynamic call, which has no capability class', () => {
    const policy = createApprovalPolicy(policies, { mode: 'agent' });
    expect(policy({ toolCall: { toolName: 'anything', dynamic: true } })).toBe(
      'user-approval',
    );
  });

  it('autopilot bypasses every gated status, including dynamic calls', () => {
    expect(decide('autopilot', 'guardedWrite')).toBe('not-applicable');
    expect(decide('autopilot', 'nukeThing')).toBe('not-applicable');
    expect(decide('autopilot', 'paidThing')).toBe('not-applicable');

    const policy = createApprovalPolicy(policies, { mode: 'autopilot' });
    expect(policy({ toolCall: { toolName: 'anything', dynamic: true } })).toBe(
      'not-applicable',
    );
  });

  it('never lets a mode allow an unclassified tool', () => {
    for (const mode of ['supervised', 'agent', 'autopilot'] as const) {
      const decision = createApprovalPolicy(policies, { mode })({
        toolCall: { toolName: 'mysteryTool' },
      });
      expect(typeof decision).toBe('object');
      if (typeof decision === 'object') {
        expect(decision.type).toBe('denied');
        expect(decision.reason).toContain('mysteryTool');
      }
    }
  });

  it('normalizes an unknown persisted value to supervised', () => {
    expect(normalizeApprovalMode('autopilot')).toBe('autopilot');
    expect(normalizeApprovalMode('agent')).toBe('agent');
    expect(normalizeApprovalMode('yolo')).toBe('supervised');
    expect(normalizeApprovalMode(undefined)).toBe('supervised');
  });

  it('reads the process-wide mode when no explicit mode is passed', () => {
    const policy = createApprovalPolicy(policies);
    expect(policy({ toolCall: { toolName: 'nukeThing' } })).toBe('user-approval');

    setApprovalMode('autopilot');
    expect(policy({ toolCall: { toolName: 'nukeThing' } })).toBe(
      'not-applicable',
    );

    setApprovalMode('supervised');
  });
});

describe('approval policy behaviour', () => {
  const policies: ToolPolicyMap = {
    readThing: { capability: 'read' },
    writeThing: { capability: 'write-local' },
    nukeThing: { capability: 'destructive' },
  };
  const policy = createApprovalPolicy(policies);

  it('fails closed on an unclassified tool, with a legible reason', () => {
    const decision = policy({ toolCall: { toolName: 'mysteryTool' } });
    expect(typeof decision).toBe('object');
    if (typeof decision === 'object') {
      expect(decision.type).toBe('denied');
      // The reason must name the tool and the fix, or it is useless in the UI.
      expect(decision.reason).toContain('mysteryTool');
      expect(decision.reason).toContain('capability');
    }
  });

  it('requires approval for a dynamic call, which no name table can cover', () => {
    expect(policy({ toolCall: { toolName: 'readThing', dynamic: true } })).toBe(
      'user-approval',
    );
  });

  it('resolves a classified tool by its class', () => {
    expect(policy({ toolCall: { toolName: 'readThing' } })).toBe(
      'not-applicable',
    );
    expect(policy({ toolCall: { toolName: 'writeThing' } })).toBe(
      'not-applicable',
    );
    expect(policy({ toolCall: { toolName: 'nukeThing' } })).toBe(
      'user-approval',
    );
  });
});

describe('Studio project execution approvals', () => {
  it('requires explicit approval before starting or stopping a project server', () => {
    const policy = createApprovalPolicy(studioToolPolicies);

    expect(
      policy({ toolCall: { toolName: 'getProjectRunOptions' } }),
    ).toBe('not-applicable');
    expect(
      policy({ toolCall: { toolName: 'startProjectPreview' } }),
    ).toBe('user-approval');
    expect(
      policy({ toolCall: { toolName: 'prepareProjectDemo' } }),
    ).toBe('user-approval');
    expect(
      policy({ toolCall: { toolName: 'getProjectPreviewStatus' } }),
    ).toBe('not-applicable');
    expect(
      policy({ toolCall: { toolName: 'stopProjectPreview' } }),
    ).toBe('user-approval');
    expect(
      policy({ toolCall: { toolName: 'requestUserSignIn' } }),
    ).toBe('not-applicable');
  });
});

describe('§5.2 exhaustiveness — every exposed tool is classified', () => {
  it('classifies every tool in the desktop union, with no stale entries', () => {
    const drift = policyDrift(desktopToolPolicies, Object.keys(allTools));
    expect(drift.unclassified).toEqual([]);
    expect(drift.stale).toEqual([]);
  });

  it('classifies every tool the chat agent exposes, with no stale entries', () => {
    const drift = policyDrift(chatToolPolicies, CHAT_TOOL_NAMES);
    expect(drift.unclassified).toEqual([]);
    expect(drift.stale).toEqual([]);
  });

  it('names only tools that the registry actually provides', () => {
    // A ring name with no tool is silently dropped from `chatTools`; without this
    // assertion a renamed tool would vanish from chat and look like a policy bug.
    expect(missingChatTools()).toEqual([]);
    expect(Object.keys(chatTools).sort()).toEqual([...CHAT_TOOL_NAMES].sort());
  });

  it('classifies every tool the copilot exposes, with no stale entries', () => {
    const drift = policyDrift(copilotToolPolicies, Object.keys(copilotTools));
    expect(drift.unclassified).toEqual([]);
    expect(drift.stale).toEqual([]);
  });

  it('keeps Chat/Research out of document drafting tools', () => {
    for (const name of ['createDocument', 'appendBlocks', 'insertBlocksAt', 'replaceBlock']) {
      expect(chatTools).not.toHaveProperty(name);
    }
    expect(chatTools).toHaveProperty('readDocument');
    expect(chatTools).toHaveProperty('getDocumentOutline');
  });
});

describe('behaviour preserved from the previous hand-maintained policies', () => {
  /**
   * `toolApprovalPolicy` used to be exactly these four names, in
   * tools/index.ts. Three of the four are stricter than the default table and
   * carry explicit overrides; deleteFile and runShell derive correctly because
   * they are `destructive`. If this test fails, a guardrail was lost.
   */
  const LEGACY_CHAT_GUARDRAILS = [
    'writeFile',
    'deleteFile',
    'runShell',
    'writeClipboard',
  ];

  it('keeps the old guardrails on the surface that can still execute them', () => {
    // Chat no longer holds these tools; the Tools page still can, so the
    // guardrail must survive on the union policy. If it did not, narrowing chat
    // would have quietly removed the confirmation dialog from direct execution.
    const desktopGate = createApprovalPolicy(desktopToolPolicies);
    for (const name of LEGACY_CHAT_GUARDRAILS) {
      expect(desktopGate({ toolCall: { toolName: name } })).toBe('user-approval');
    }
  });

  it('gates every destructive tool chat does hold', () => {
    const chatGate = createApprovalPolicy(chatToolPolicies);
    const destructive = Object.entries(chatToolPolicies)
      .filter(([, policy]) => policy.capability === 'destructive')
      .map(([name]) => name);

    // deleteTask / updateTask / completeTask / replaceBlock at minimum.
    expect(destructive.length).toBeGreaterThan(3);
    for (const name of destructive) {
      expect(chatGate({ toolCall: { toolName: name } })).toBe('user-approval');
    }
  });

  it('still lets the chat agent run its metered tools without prompting', () => {
    // The `cost` override: a user in a direct chat is present for the call, and
    // gating metered research/asset calls would be noise rather than safety.
    const chatGate = createApprovalPolicy(chatToolPolicies);
    for (const name of [
      'findImages',
      'downloadResource',
    ]) {
      expect(chatGate({ toolCall: { toolName: name } })).toBe('not-applicable');
    }
  });

  it('documents why the four chat overrides exist', () => {
    // An override without a reason is indistinguishable from a mistake later.
    for (const [name, policy] of Object.entries(chatToolPolicies)) {
      if (policy.approval !== undefined) {
        expect(`${name}:${policy.reason ?? ''}`).not.toBe(`${name}:`);
      }
    }
  });
});

describe('§8 tool-count ceilings', () => {
  it('keeps the chat agent under its ceiling', () => {
    expect(Object.keys(chatTools).length).toBeLessThanOrEqual(CEILING.chat);
  });

  it('keeps the desktop union under its ceiling', () => {
    expect(Object.keys(allTools).length).toBeLessThanOrEqual(CEILING.all);
  });

  it('keeps the copilot under its ceiling', () => {
    expect(Object.keys(copilotTools).length).toBeLessThanOrEqual(
      CEILING.copilot,
    );
  });
});

describe('chat tool scope — the four-ring contract', () => {
  /**
   * These are the tools chat held when it received `allTools`. Every one of them
   * is now the property of a specialist surface. Re-appearing here means chat is
   * competing with that surface again, which is the exact regression this file
   * exists to prevent.
   */
  const ACTUATION_TOOLS = [
    // Direct machine access.
    'readFile',
    'listDir',
    'writeFile',
    'deleteFile',
    'runShell',
    'readClipboard',
    'writeClipboard',
    // Screen and browser actuation.
    'moveMouse',
    'click',
    'doubleClick',
    'typeText',
    'setValue',
    'pressKey',
    'hotkey',
    'scroll',
    'startDemoRecording',
    'markHighlight',
    'stopDemoRecording',
    'openBrowser',
    'navigateBrowser',
    'clickSelector',
    'typeSelector',
    'evaluateBrowser',
  ];

  /** Deep domain edits that belong to Studio / Music / Presence / Builder. */
  const DOMAIN_MUTATIONS = [
    'addKineticZoom',
    'removeKineticZoom',
    'cutSilenceOrRange',
    'setCaptions',
    'updateStyling',
    'generateSocialKit',
    'applyShowcasePreset',
    'createTrack',
    'updateTrack',
    'deleteTrack',
    'reorderTracks',
    'addClip',
    'removeClip',
    'moveClip',
    'setClipProperties',
    'addClipEffect',
    'removeClipEffect',
    'addEffectKeyframe',
    'applyColorLut',
    'setClipMask',
    'addCaption',
    'removeCaption',
    'addOverlay',
    'removeOverlay',
    'importRecording',
    'autoCreateTracks',
    'insertPrimitive',
    'setPrimitiveVars',
    'autoComposeTake',
    'addProceduralScore',
    'startProjectPreview',
    'stopProjectPreview',
  ];

  it('leaves machine access to the surfaces that own it', () => {
    for (const name of ACTUATION_TOOLS) {
      expect(chatTools).not.toHaveProperty(name);
    }
  });

  it('leaves deep domain editing to the specialist workspaces', () => {
    for (const name of DOMAIN_MUTATIONS) {
      expect(chatTools).not.toHaveProperty(name);
    }
  });

  it('answers product questions and can load its scoped skills', () => {
    expect(chatTools).toHaveProperty('queryAppKnowledge');
    expect(chatTools).toHaveProperty('getModuleDetails');
    expect(chatTools).toHaveProperty('loadSkill');
    expect(chatTools).toHaveProperty('proposeGraphicConcepts');
    expect(chatToolPolicies.loadSkill?.capability).toBe('read');
    expect(chatToolPolicies.proposeGraphicConcepts?.capability).toBe('cost');
    expect(
      createApprovalPolicy(chatToolPolicies)({
        toolCall: { toolName: 'loadSkill' },
      }),
    ).toBe('not-applicable');
    expect(
      createApprovalPolicy(chatToolPolicies)({
        toolCall: { toolName: 'proposeGraphicConcepts' },
      }),
    ).toBe('not-applicable');
    expect(chatTools).not.toHaveProperty('navigatePage');
    expect(chatTools).not.toHaveProperty('getStudioCapability');
  });

  it('owns research and notebooks without document drafting or delegation', () => {
    for (const name of [
      'startResearchRun',
      'recordSource',
      'recordEvidence',
      'completeResearchRun',
      'createNotebook',
      'writeNotebook',
      'proposeGraphicConcepts',
      'generateGraphic',
    ]) {
      expect(chatTools).toHaveProperty(name);
    }
    for (const name of [
      'createDocument',
      'appendBlocks',
      'focusPlan',
      'studioEdit',
      'correspondenceDraft',
      'motionEdit',
      'traceEdit',
      'presenceCoach',
      'openWorkspace',
    ]) {
      expect(chatTools).not.toHaveProperty(name);
    }
  });

  it('is a strict subset of the union', () => {
    expect(Object.keys(chatTools).length).toBeLessThan(Object.keys(allTools).length);
    for (const name of Object.keys(chatTools)) {
      expect(allTools).toHaveProperty(name);
    }
  });
});

describe('taxonomy invariants', () => {
  it('uses only the five specified capabilities', () => {
    const valid: Capability[] = [
      'read',
      'write-local',
      'destructive',
      'network',
      'cost',
    ];
    const all = { ...chatToolPolicies, ...copilotToolPolicies };
    for (const [name, policy] of Object.entries(all)) {
      expect(valid).toContain(policy.capability);
      expect(name).toBeTruthy();
    }
  });

  it('gives the copilot no way to delete from the shared index', () => {
    // removeFromIndex is `destructive`; the copilot must not hold it at all.
    expect(copilotTools).not.toHaveProperty('removeFromIndex');
  });

  it('gives the copilot no arbitrary shell', () => {
    // handToTerminal is the sanctioned route to the shell, where the user
    // approves each command.
    expect(copilotTools).not.toHaveProperty('runShell');
    expect(copilotTools).toHaveProperty('handToTerminal');
  });
});
