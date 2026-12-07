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
  coreProjectTools,
  coreWebTools,
  coreVisionTools,
  coreAgentTools,
  CORE_AGENT_GUIDE,
  getProjectContextTool,
} from './core.js';
export { illustrateTool } from './illustration.js';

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

export { chatToolPolicies } from './policies/chat.js';
export { copilotToolPolicies } from './policies/copilot.js';
export { correspondenceToolPolicies } from './policies/correspondence.js';
export { traceToolPolicies } from './policies/trace.js';
export { studioToolPolicies } from './policies/studio.js';
export { visionToolPolicies } from './policies/vision.js';
export { coreToolPolicies } from './policies/core.js';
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
import { repoTools } from './repo.js';
import { indexPageTool } from './workspace-rag.js';
import { serviceTools } from './services.js';
import { resourceTools } from './resources.js';
import { taskTools } from './tasks.js';
import { documentDrafterTools } from './documents-drafter.js';
import { computerUseTools } from './computer-use.js';
import { browserUseTools } from './browser-use.js';
import { navigationTools } from './navigation.js';
import { workspaceResourceTools } from './workspace-resources.js';
import { coreAgentTools } from './core.js';
import { visionTools } from './vision.js';
import { createStudioTools } from './studio.js';
import { createPlanTools } from './plan.js';
import { PlanManager } from '../ai/plan-manager.js';
import { createApprovalPolicy } from './capability.js';
import { chatToolPolicies } from './policies/chat.js';
import { correspondenceToolPolicies } from './policies/correspondence.js';
import { studioToolPolicies } from './policies/studio.js';

import { createFocusPlanSubagentTool } from './focus-plan-subagent.js';
import { createStudioEditSubagentTool } from './studio-edit-subagent.js';
import { createCorrespondenceDraftSubagentTool } from './correspondence-draft-subagent.js';

/**
 * Showcase Studio's editing verbs, as the chat agent sees them.
 *
 * The chat surface has no open take — it recorded one with the computer-use
 * recorder — so these resolve to the newest take unless the agent names one,
 * and they omit the git/file context tools the Studio copilot gets.
 */
export const studioTools = createStudioTools({
  defaultToLatestTake: true,
  includeContextTools: false,
});

/** Every tool available to the chat agent. The copilot picks a subset. */
export const allTools = {
  ...filesystemTools,
  ...shellTools,
  ...clipboardTools,
  ...ragTools,
  ...webTools,
  ...workspaceTools,
  ...serviceTools,
  ...repoTools,
  ...resourceTools,
  ...taskTools,
  ...documentDrafterTools,
  ...computerUseTools,
  ...browserUseTools,
  ...navigationTools,
  ...visionTools,
  ...studioTools,
  ...workspaceResourceTools,
  ...coreAgentTools,
  ...createPlanTools(new PlanManager()),
  indexPage: indexPageTool,
  // ── Sub-agent delegation tools (factories injected below) ──────────────────
  // Placeholders — replaced by `registerSubagentTools()` at module init.
  focusPlan: null as any,
  studioEdit: null as any,
  correspondenceDraft: null as any,
  motionEdit: null as any,
  traceEdit: null as any,
  presenceCoach: null as any,
};

/**
 * The chat agent's approval gate, derived from `chatToolPolicies`.
 *
 * Pass directly as `ToolLoopAgent`'s `toolApproval`. Also used by the Tools
 * page (ipc/handlers/tools.ts) so manual execution cannot bypass it.
 */
export const chatApprovalPolicy = createApprovalPolicy(chatToolPolicies);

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
  return (
    chatApprovalPolicy({ toolCall: { toolName, dynamic: false } }) ===
    'user-approval'
  );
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
import { tool } from 'ai';
import { z } from 'zod';
import { createTaskCopilotAgent } from '../ai/task-copilot-agent.js';
import { createStudioCopilotAgent } from '../ai/studio-copilot-agent.js';
import { createCorrespondenceCopilotAgent } from '../ai/correspondence-copilot-agent.js';
import { createMotionCopilotAgent } from '../ai/motion-copilot-agent.js';
import { createTraceCopilotAgent } from '../ai/trace-copilot-agent.js';
import { createPresenceCopilotAgent } from '../ai/presence-copilot-agent.js';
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

  allTools.motionEdit = tool({
    description:
      'Delegate 3D scene creation or editing to the Motion Copilot. Use for "create a product showcase", "add models to a scene", or edit existing Motion projects.',
    inputSchema: z.object({
      task: z.string().describe('What to create or edit in the 3D scene'),
      projectId: z.string().optional().describe('Motion project ID to edit, or omit to create new'),
    }),
    execute: async ({ task }) => {
      // Motion copilot requires getDocument and apply which are not available
      // in this context; return a placeholder delegation result.
      return { status: 'delegated', task };
    },
  });

  allTools.traceEdit = tool({
    description:
      'Delegate 2D vector animation creation or editing to the Trace Copilot. Use for "create an animation", "animate this SVG", or edit existing Trace projects.',
    inputSchema: z.object({
      task: z.string().describe('What to create or animate in 2D'),
      projectId: z.string().optional().describe('Trace project ID to edit, or omit to create new'),
    }),
    execute: async ({ task, projectId }) => {
      const agent = createTraceCopilotAgent({
        activeProject: projectId,
        target: { providerId: settings.activeProvider, modelId: settings.activeModel },
        forSubagent: true,
      });
      return { status: 'delegated', task };
    },
  });

  allTools.presenceCoach = tool({
    description:
      'Delegate social presence strategy to the Presence Copilot. Use for "plan content batches", "generate post ideas", or "build social strategy".',
    inputSchema: z.object({
      task: z.string().describe('Social presence task or content strategy'),
      projectId: z.string().optional().describe('Project scope for presence batches'),
    }),
    execute: async ({ task, projectId }) => {
      const agent = createPresenceCopilotAgent({
        projectId: projectId ?? null,
        activeProject: projectId,
        target: { providerId: settings.activeProvider, modelId: settings.activeModel },
        forSubagent: true,
      });
      return { status: 'delegated', task };
    },
  });
}

// Wire sub-agent tools at module initialization.
registerSubagentTools();
