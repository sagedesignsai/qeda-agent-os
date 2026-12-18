/**
 * tools/index.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Central tool registry — assembles every tool group, and owns the ONE derived
 * answer to "does this tool need user approval?".
 *
 * That single-answer property is the whole point. Before capabilities, the
 * approval question was asked in two places with two hand-maintained lists:
 * the agent's `toolApproval` map and the Tools page's `name in policy` check.
 * They could disagree, and the Tools page executing a tool the agent would
 * have gated was an approval bypass. Both now call the same derived policy.
 *
 * See docs/agent-tooling-spec.md §4 (derivation) and §5 (declarations).
 * ─────────────────────────────────────────────────────────────────────────────
 */

export { filesystemTools } from './filesystem.js';
export { shellTools } from './shell.js';
export { clipboardTools } from './clipboard.js';
export { ragTools } from './rag.js';
export { webTools } from './web.js';
export { workspaceTools } from './workspace.js';
export { repoTools } from './repo.js';
export { indexPageTool } from './workspace-rag.js';
export { serviceTools } from './services.js';
export { resourceTools } from './resources.js';
export { taskTools } from './tasks.js';
export { computerUseTools } from './computer-use.js';
export { browserUseTools } from './browser-use.js';
export { navigationTools } from './navigation.js';
export { workspaceResourceTools } from './workspace-resources.js';

export {
  createApprovalPolicy,
  applyApprovalMode,
  deriveApproval,
  defaultApprovalFor,
  policyDrift,
  type Capability,
  type ToolPolicy,
  type ToolPolicyMap,
  type ApprovalStatus,
} from './capability.js';
export {
  APPROVAL_MODES,
  DEFAULT_APPROVAL_MODE,
  getApprovalMode,
  normalizeApprovalMode,
  setApprovalMode,
  type ApprovalMode,
  type ApprovalModeDefinition,
} from './approval-mode.js';

export { desktopToolPolicies } from './policies/chat.js';
export { copilotToolPolicies } from './policies/copilot.js';
export { correspondenceToolPolicies } from './policies/correspondence.js';
export { traceToolPolicies } from './policies/trace.js';
export { studioToolPolicies } from './policies/studio.js';
export { visionToolPolicies } from './policies/vision.js';
export { visionTools } from './vision.js';
export { createPlanTools } from './plan.js';
export { createMotionTools, type MotionToolContext } from './motion.js';
export { createTraceTools, type TraceTools } from './trace.js';

import { filesystemTools } from './filesystem.js';
import { shellTools } from './shell.js';
import { clipboardTools } from './clipboard.js';
import { ragTools } from './rag.js';
import { webTools } from './web.js';
import { workspaceTools } from './workspace.js';
import { indexPageTool } from './workspace-rag.js';
import { serviceTools } from './services.js';
import { resourceTools } from './resources.js';
import { taskTools } from './tasks.js';
import { documentDrafterTools } from './documents-drafter.js';
import { computerUseTools } from './computer-use.js';
import { browserUseTools } from './browser-use.js';
import { navigationTools } from './navigation.js';
import { workspaceResourceTools } from './workspace-resources.js';
import { visionTools } from './vision.js';
import { coreProjectTools, coreVectorGraphicTools } from './core.js';
import { createStudioTools } from './studio.js';
import { createPlanTools } from './plan.js';
import { PlanManager } from '../ai/plan-manager.js';
import { createApprovalPolicy, type ToolPolicy, type ToolPolicyMap } from './capability.js';
import { desktopToolPolicies } from './policies/chat.js';
import { correspondenceToolPolicies } from './policies/correspondence.js';
import { studioToolPolicies } from './policies/studio.js';

import { createFocusPlanSubagentTool } from './focus-plan-subagent.js';
import { createStudioEditSubagentTool } from './studio-edit-subagent.js';
import { createCorrespondenceDraftSubagentTool } from './correspondence-draft-subagent.js';
import { appKnowledgeTools } from './app-knowledge.js';
import {
  createOpenWorkspaceTool,
  createWorkspaceHandoffTool,
} from './handoffs.js';
import {
  getCorrespondenceCapability,
  getMusicCapability,
  getStudioCapability,
} from './capability-simple-tools.js';
import { createMotionCapabilityTool } from './motion-capability-tool.js';

/**
 * Showcase Studio's editing verbs, as the union exposes them.
 *
 * These are NOT part of chat's tool set — chat routes take-editing to the Studio
 * Copilot (`studioEdit`) or to the Studio workspace. They stay here for the
 * union, the Studio surface, and the capability tests.
 *
 * The chat variant resolves to the newest take unless one is named; that shape
 * is kept because the Studio copilot factory reuses the same builder.
 */
export const studioTools = createStudioTools({
  defaultToLatestTake: true,
  includeContextTools: false,
});

/**
 * The union of every registered tool group.
 *
 * This is NOT the chat agent's set — see `chatTools` below. The autonomous
 * operator and the capability tests use the union; chat takes a named subset so
 * its role stays legible to the model and to the policy map.
 */
export const allTools = {
  ...filesystemTools,
  ...shellTools,
  ...clipboardTools,
  ...ragTools,
  ...webTools,
  ...workspaceTools,
  ...serviceTools,
  ...resourceTools,
  ...taskTools,
  ...documentDrafterTools,
  ...computerUseTools,
  ...browserUseTools,
  ...navigationTools,
  ...visionTools,
  ...coreProjectTools,
  ...coreVectorGraphicTools,
  ...studioTools,
  ...workspaceResourceTools,
  ...appKnowledgeTools,
  ...createPlanTools(new PlanManager()),
  indexPage: indexPageTool,
  // Read-only domain knowledge. These describe HOW to work inside a workspace
  // without granting a single mutation verb, so the chat surface can hold real
  // product depth without a policy entry that lets it act there.
  getStudioCapability,
  getMusicCapability,
  getCorrespondenceCapability,
  getMotionCapability: createMotionCapabilityTool(),
  // Registry-driven routing out of a surface whose job is planning, not making.
  // The Focus Copilot holds this; chat keeps its named handoffs below.
  openWorkspace: createOpenWorkspaceTool(),
  // ── Sub-agent delegation tools (factories injected below) ──────────────────
  // Placeholders — replaced by `registerSubagentTools()` at module init.
  focusPlan: null as any,
  studioEdit: null as any,
  correspondenceDraft: null as any,
  motionEdit: null as any,
  traceEdit: null as any,
  presenceCoach: null as any,
};

// ─── Chat's four rings ────────────────────────────────────────────────────────
//
// Chat is the front door and coordinator, not a workshop. Before this, it got
// `allTools` — every group, including the filesystem, shell, clipboard, mouse
// and all 43 Studio editing verbs — which made it compete with every specialist
// copilot and forced a 160-row policy map and a prompt full of tools it should
// almost never choose.
//
// The rings, in the order the agent should reach for them:
//   1. Application knowledge — what Qeda is, where the work lives, how to start
//   2. Context and reads     — the user's own projects, tasks, pages, resources
//   3. Research and authoring — the work Chat genuinely owns
//   4. Delegation            — hand the deep domain work to its owner
//
// Nothing here can edit a take, a scene, a playlist, a presence batch, the disk
// or the shell. That is the point: an action verb in this list is a design bug
// to be fixed by routing to the surface that owns it.
//
// `CHAT_TOOL_NAMES` is the contract. The test suite fails if a name is missing
// from `allTools` or unclassified in `desktopToolPolicies`.

/** Ring 1 — application knowledge + navigation. */
const CHAT_RING_APP_KNOWLEDGE = [
  'queryAppKnowledge',
  'getModuleDetails',
  'navigatePage',
  'getActiveRoute',
  // Read-only domain knowledge: the detail behind the app index.
  //
  // getMotionCapability is deliberately absent. It returns the full engine
  // manifest plus the binding contract (~200 KB); the Motion Copilot calls it
  // once in its own context. In chat that payload would consume the window
  // before any work began, so chat answers Motion questions from
  // getModuleDetails('motion') and routes the deep work to /motion.
  'getStudioCapability',
  'getDocumentCapability',
  'getMusicCapability',
  'getCorrespondenceCapability',
] as const;

/** Ring 2 — the user's context: projects, tasks, reads, and cross-surface discovery. */
const CHAT_RING_CONTEXT = [
  // Projects and tasks: reading the board, and starting/breaking down work.
  'listProjects',
  'listTasks',
  'getTask',
  'getFocusStats',
  'listBlocks',
  'createProject',
  'createTask',
  'createTasks',
  'addSteps',
  'updateTask',
  'completeTask',
  'deleteTask',
  'assignTaskToProject',
  'scheduleBlock',
  'moveBlock',
  'deleteBlock',
  // Project brief subagent: status, progress, resources, memories, repo state,
  // and files/excerpts in one read-only result.
  'getProjectBrief',
  // Project-scoped file reads (containment-checked; no arbitrary paths).
  'listProjectFiles',
  'readProjectFile',
  // Knowledge base reads + project memory.
  'listPages',
  'getPage',
  'findPages',
  'relatedPages',
  'searchDocs',
  'listIndexed',
  'storeProjectMemory',
  'searchProjectMemory',
  'listProjectMemories',
  // Cross-surface discovery: what already exists on this project.
  'listStudioTakes',
  'listDocuments',
  'listResearchRuns',
  'listTerminalSessions',
  'listSoundLabSessions',
  'listKnowledgePages',
  'listCodeProjects',
  'listChatSessions',
  'listMotionProjects',
  'listTraceProjects',
  'listPresenceBatches',
  // Visual review of a render the user points at (read-only).
  'analyzeViewport',
  'scorePreview',
  'validateComposition',
  'checkConsistency',
  // Planning surface for long turns.
  'createPlan',
  'updatePlanItem',
] as const;

/** Ring 3 — research and authoring. The work chat legitimately owns. */
const CHAT_RING_RESEARCH = [
  'webSearch',
  'fetchUrl',
  'advancedSearch',
  'scrapePage',
  'libraryDocs',
  'findImages',
  // Shared specialist: logos, icons, illustrations, diagrams, charts, patterns,
  // and decorations as validated SVG with editable Trace layers and asset URLs.
  'generateVectorGraphic',
  'textToSpeech',
  'transcribeAudio',
  'searchImages',
  'searchScholar',
  'searchPatents',
  'downloadResource',
  // Notebooks, pages, and the deep-research chain.
  'createNotebook',
  'writeNotebook',
  'writePage',
  'appendToPage',
  'startResearchRun',
  'recordSource',
  'recordEvidence',
  'completeResearchRun',
  // Document Studio blocks.
  'createDocument',
  'readDocument',
  'getDocumentOutline',
  'appendBlocks',
  'insertBlocksAt',
  'replaceBlock',
] as const;

/** Ring 4 — delegation to the surface that owns the deep work. */
const CHAT_RING_DELEGATION = [
  'focusPlan',
  'studioEdit',
  'correspondenceDraft',
  'motionEdit',
  'traceEdit',
  'presenceCoach',
] as const;

/** The chat agent's tool set, by name. The single readable contract. */
export const CHAT_TOOL_NAMES: readonly string[] = [
  ...CHAT_RING_APP_KNOWLEDGE,
  ...CHAT_RING_CONTEXT,
  ...CHAT_RING_RESEARCH,
  ...CHAT_RING_DELEGATION,
];

/** Names in `CHAT_TOOL_NAMES` that no registered group provides. */
export function missingChatTools(): string[] {
  return CHAT_TOOL_NAMES.filter((n) => !(n in allTools));
}

/**
 * Copy the classifications for `names` out of a full-surface policy map.
 *
 * Absent names are DROPPED, not defaulted: `createApprovalPolicy` then treats
 * them as unclassified and denies the call, which is the fail-closed behaviour
 * the policy is built around.
 */
function pickPolicies(policies: ToolPolicyMap, names: readonly string[]): ToolPolicyMap {
  const out: Record<string, ToolPolicy> = {};
  for (const name of names) {
    const policy = policies[name];
    if (policy) out[name] = policy;
  }
  return out;
}

/**
 * The approval gate for the WHOLE union, used by the Tools page.
 *
 * This must not be chat's gate. Once chat stopped holding `runShell`, gating
 * manual execution with chat's map would have made `runShell` "unclassified →
 * not 'user-approval' → no dialog" — an approval bypass on the one surface that
 * can execute any tool directly.
 */
export const desktopApprovalPolicy = createApprovalPolicy(desktopToolPolicies);

/**
 * The correspondence copilot's approval gate, derived from
 * `correspondenceToolPolicies`.
 *
 * Used by the correspondence copilot agent's `toolApproval`. Mirrors the chat and
 * copilot policies exactly — same derived-approval machinery, same fail-closed-on-
 * unknown-tool behaviour.
 */
export const correspondenceCopilotApprovalPolicy = createApprovalPolicy(
  correspondenceToolPolicies,
);

/**
 * The Studio Copilot's approval gate, derived from
 * `studioToolPolicies`.
 *
 * Used by the Studio Copilot agent's `toolApproval`. The Studio Copilot is
 * the one copilot where the user is present (watching the Studio panel), so
 * computer-use and browser-use tools are auto-approved like in the chat agent.
 */
export const studioCopilotApprovalPolicy = createApprovalPolicy(
  studioToolPolicies,
);

export function requiresApproval(toolName: string): boolean {
  const decision = desktopApprovalPolicy({
    toolCall: { toolName, dynamic: false },
  });
  // Fail closed: a denial object means the tool has no classification, which is
  // a state the user must still confirm rather than a free pass.
  return decision === 'user-approval' || typeof decision === 'object';
}

/**
 * Wire sub-agent delegation tools into `allTools`.
 *
 * Called once at module initialization after copilot agent factories are
 * available. Each sub-agent tool receives a factory that builds a fresh
 * copilot agent per delegation — the AI SDK pattern for context isolation.
 *
 * Must be called before the chat agent is constructed.
 */
import { createTaskCopilotAgent } from '../ai/task-copilot-agent.js';
import { createStudioCopilotAgent } from '../ai/studio-copilot-agent.js';
import { createCorrespondenceCopilotAgent } from '../ai/correspondence-copilot-agent.js';
import { getSettings } from '../ai/settings.js';
import { listStudioTakes } from '../db/studio-store.js';

export function registerSubagentTools() {
  const settings = getSettings();

  allTools.focusPlan = createFocusPlanSubagentTool({
    createAgent: ({ task, projectId }) =>
      createTaskCopilotAgent({
        activeProject: projectId,
        projectId,
        target: { providerId: settings.activeProvider, modelId: settings.activeModel },
        forSubagent: true,
      }),
  });

  allTools.studioEdit = createStudioEditSubagentTool({
    createAgent: ({ task, takeId }) => {
      const activeTakeId = takeId ?? listStudioTakes(null, 1)[0]?.id ?? 'default';
      return createStudioCopilotAgent({
        activeTakeId,
        target: { providerId: settings.activeProvider, modelId: settings.activeModel },
        forSubagent: true,
      });
    },
  });

  allTools.correspondenceDraft = createCorrespondenceDraftSubagentTool({
    createAgent: ({ task }) =>
      createCorrespondenceCopilotAgent({
        target: { providerId: settings.activeProvider, modelId: settings.activeModel },
        planManager: new PlanManager(),
        broadcastChanged: () => {},
        forSubagent: true,
      }),
  });

  allTools.motionEdit = createWorkspaceHandoffTool({
    label: 'Motion',
    route: '/motion',
    what: '3D scene authoring',
    description:
      'Route 3D product-showcase work to Motion (models, environments, cameras, keyframes). ' +
      'Does not perform the edit — it returns the destination and route, because Motion is edited in its own workspace. ' +
      'Pair it with a concrete next step the user can take there.',
  });

  allTools.traceEdit = createWorkspaceHandoffTool({
    label: 'Trace',
    route: '/trace',
    what: '2D vector animation',
    description:
      'Route SVG / vector animation work to Trace (elements, shapes, keyframe timelines). ' +
      'Does not perform the edit — it returns the destination and route, because Trace is edited in its own workspace.',
  });

  allTools.presenceCoach = createWorkspaceHandoffTool({
    label: 'Presence',
    route: '/presence',
    what: 'Social presence planning',
    description:
      'Route social strategy to Presence (content batches, post drafts, platform plans). ' +
      'Does not draft or publish here — it returns the destination and route, because batches are managed in the Presence workspace.',
  });
}

// Wire sub-agent tools at module initialization.
registerSubagentTools();

// ─── Derived chat surface ────────────────────────────────────────────────────
//
// Assembled AFTER `registerSubagentTools()`. The delegation tools start as null
// placeholders in `allTools`, so building this at declaration time would drop
// all six silently — and chat would lose its whole delegation ring.

/**
 * The chat agent's tools: the rings above, resolved against the union.
 *
 * Picked by name rather than by re-spreading groups, so adding a verb to Studio
 * or Browser cannot widen chat by accident. Widening chat is a deliberate act:
 * name the tool in a ring.
 */
export const chatTools: Record<string, any> = CHAT_TOOL_NAMES.reduce<
  Record<string, any>
>((acc, name) => {
  const candidate = (allTools as Record<string, any>)[name];
  if (candidate) acc[name] = candidate;
  return acc;
}, {});

/** The chat agent's approval gate, over exactly the tools chat holds. */
export const chatToolPolicies: ToolPolicyMap = pickPolicies(
  desktopToolPolicies,
  Object.keys(chatTools),
);
export const chatApprovalPolicy = createApprovalPolicy(chatToolPolicies);
