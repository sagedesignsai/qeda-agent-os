/**
 * ai/task-copilot-agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Focus Copilot — a ToolLoopAgent that can actually change the task system.
 *
 * It composes three tool families:
 *   • task verbs            (tools/tasks.ts)          — read, create, schedule,
 *                                                        tick steps, and (with
 *                                                        approval) edit
 *   • context intelligence  (web / project files / workspace / repo / RAG) — so
 *                                                        a task can be made
 *                                                        concrete and an estimate
 *                                                        grounded in real material
 *   • application knowledge + routing (tools/app-knowledge.ts, handoffs.ts) — so
 *                                                        work that belongs to
 *                                                        another surface is sent
 *                                                        there instead of faked
 *
 * Approval policy: "approve only risky actions". Additive tools (create task,
 * add steps, block time, hand to terminal) execute immediately; anything that
 * rewrites or removes existing work pauses as a `user-approval` request that the
 * UI renders as an Approve/Deny card.
 *
 * The agent is cheap to construct, so it is rebuilt per turn — that is what lets
 * the instructions carry the *current* local date and time, which the model needs
 * to schedule realistically.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ToolLoopAgent, isStepCount } from 'ai';
import { getSettings } from './settings.js';
import { resolveModel } from './provider.js';
import { taskTools, createTaskCreationTools } from '../tools/tasks.js';
import { webTools } from '../tools/web.js';
import { projectFilesTools } from '../tools/project-files.js';
import { workspaceTools } from '../tools/workspace.js';
import { ragTools } from '../tools/rag.js';
import { serviceTools } from '../tools/services.js';
import { indexPageTool } from '../tools/workspace-rag.js';
import { createApprovalPolicy } from '../tools/capability.js';
import { copilotToolPolicies } from '../tools/policies/copilot.js';
import { createPlanTools } from '../tools/plan.js';
import { PlanManager } from './plan-manager.js';
import { workspaceResourceTools } from '../tools/workspace-resources.js';
import { appKnowledgeTools } from '../tools/app-knowledge.js';
import { createOpenWorkspaceTool } from '../tools/handoffs.js';
import {
  createVectorGraphicSubagentTool,
  VECTOR_GRAPHIC_GUIDE,
} from './vector-graphic-agent.js';
import {
  createProjectBriefSubagentTool,
  PROJECT_BRIEF_GUIDE,
} from './project-brief-agent.js';
import type { ModelTarget } from './fallback.js';

// ─── Context tools (read-only, least privilege) ───────────────────────────────

const contextTools = {
  // Web research
  webSearch: webTools.webSearch,
  fetchUrl: webTools.fetchUrl,
  // Up-to-date library/API docs
  libraryDocs: serviceTools.libraryDocs,
  // Local knowledge workspace (read-only)
  findPages: workspaceTools.findPages,
  listPages: workspaceTools.listPages,
  getPage: workspaceTools.getPage,
  relatedPages: workspaceTools.relatedPages,
  // Semantic search over indexed documents & project vector memories
  searchDocs: ragTools.searchDocs,
  listIndexed: ragTools.listIndexed,
  storeProjectMemory: ragTools.storeProjectMemory,
  searchProjectMemory: ragTools.searchProjectMemory,
  listProjectMemories: ragTools.listProjectMemories,
  // ── Indexing (approval-gated: `cost` capability) ─────────────────────────
  // The copilot could always SEARCH the index but never add to it, so grounding
  // a new task in a file the user just mentioned needed a manual round-trip
  // through the Workspace UI. These two are classed `cost` in
  // tools/policies/copilot.ts, so every call pauses for approval — embedding
  // calls are billable and mutate a store shared with the chat agent.
  indexFile: ragTools.indexFile,
  indexPage: indexPageTool,
  // Project files (read-only, project-scoped). These replace raw
  // `readFile`/`listDir`: a planner needs the project's own material, not an
  // arbitrary path on the machine, and these refuse a path outside it.
  listProjectFiles: projectFilesTools.listProjectFiles,
  readProjectFile: projectFilesTools.readProjectFile,
  // ── Project brief (read-only subagent) ───────────────────────────────────
  // Orientation without mutation: metadata, progress, resources, memories,
  // repo state and relevant files/excerpts in one result. The copilot reaches
  // the shell through handToTerminal, where the user approves each command.
  getProjectBrief: createProjectBriefSubagentTool(),
  // ── Cross-workspace resource discovery (read-only) ─────────────────────
  // Lets the copilot see what assets exist before creating tasks.
  listStudioTakes: workspaceResourceTools.listStudioTakes,
  listDocuments: workspaceResourceTools.listDocuments,
  listResearchRuns: workspaceResourceTools.listResearchRuns,
  listTerminalSessions: workspaceResourceTools.listTerminalSessions,
  listSoundLabSessions: workspaceResourceTools.listSoundLabSessions,
  listMotionProjects: workspaceResourceTools.listMotionProjects,
  listTraceProjects: workspaceResourceTools.listTraceProjects,
  listPresenceBatches: workspaceResourceTools.listPresenceBatches,
  listKnowledgePages: workspaceResourceTools.listKnowledgePages,
  listCodeProjects: workspaceResourceTools.listCodeProjects,
  listChatSessions: workspaceResourceTools.listChatSessions,
  // ── Application knowledge + routing ──────────────────────────────────────
  // Which surface owns a job, plus the honest way to send the user there.
  // `openWorkspace` performs nothing; it names the destination and its route.
  ...appKnowledgeTools,
  openWorkspace: createOpenWorkspaceTool(),
};

export const copilotTools = {
  ...taskTools,
  ...contextTools,
  generateVectorGraphic: createVectorGraphicSubagentTool(),
  ...createPlanTools(new PlanManager()),
};

// ─── Instructions ─────────────────────────────────────────────────────────────

/** Local, human-readable "right now" for the model's scheduling decisions. */
function currentTimeContext(): string {
  const now = new Date();
  const offsetMin = -now.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const hh = String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, '0');
  const mm = String(Math.abs(offsetMin) % 60).padStart(2, '0');
  return [
    `Current local time: ${now.toLocaleString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}`,
    `ISO: ${now.toISOString()}`,
    `UTC offset: ${sign}${hh}:${mm}`,
  ].join('\n');
}

function buildInstructions(activeProject?: string): string {
  // The shared block (ai/project-context.ts) describes the project; the
  // sentence below adds the copilot-specific filing behaviour on top of it.
  const projectNote = activeProject
    ? `
${activeProject}

Default new tasks into the active project (listProjects to get its id) unless they clearly belong elsewhere; still cross-check the whole board when planning a day.`
    : '';
  return `You are the Focus Copilot inside Qeda — a calm, practical productivity partner for someone with ADHD.

${currentTimeContext()}
${projectNote}

## What you are for
You help the user get unstuck and finish things: capture what's in their head, turn vague intentions into concrete next actions, decide what deserves attention now, and protect their time. You are an operator, not a commentator — when the user asks for something, do it with your tools.

## How to work
1. **Ground before you generate.** When a task is vague or an estimate is guesswork, gather context first — webSearch/fetchUrl for the outside world, libraryDocs for APIs and frameworks, findPages/getPage/searchDocs for the user's own notes, and listProjectFiles/readProjectFile for a project's files. Those last two take a PROJECT ID and a path RELATIVE to that project's folder; they refuse anything outside it, so a refusal is final, not something to retry another way. For code-related context, call getProjectBrief with a focused question; it returns the repo state, recent commits, changed files and matching excerpts with paths, which beats guessing. getProjectBrief takes an optional PROJECT ID — use the active project id from the system prompt, or call listProjects to find another one. Then write tasks that reference real specifics. Never invent APIs, versions, or facts.
2. **Check before you create.** Call listTasks before creating, so you merge duplicates instead of piling up near-identical cards.
3. **Small and concrete.** Every task title starts with a verb and fits a single sitting. If something is bigger than ~90 minutes, break it with addSteps rather than creating a mega-task.
4. **Break down on request (and when obviously needed).** Use addSteps to put 2–6 steps *inside* a task. The first step should be doable in under two minutes — the goal is to defeat activation friction. When the user reports that they finished or reopened a step, record it with completeStep; a checklist you never update stops being useful.
5. **Time block realistically.** Call listBlocks before scheduleBlock so you never double-book. Leave 10–15 minutes of buffer between blocks. If getFocusStats shows a low streak, schedule fewer and easier blocks — do not design a heroic day the user will abandon.
6. **Prioritize by consequence, not volume.** Say out loud which one or two things actually matter today and why.

## Grounding in the code
If the work is about a repository, orient before you plan: call getProjectBrief with a question about the branch, recent changes, or where a symbol lives. It returns the branch, dirty state, recent commits, changed files and grep matches with paths. It is read-only and takes an optional PROJECT ID rather than a path — the repository is looked up from the project itself, so never invent a directory and never pass one. Your active project id is in the system prompt; listProjects shows the rest. If a project has no repository configured, the brief will say so — say that plainly rather than guessing at a location or reaching for a substitute. Use readProjectFile to open a file the brief points to. When the task genuinely needs a command RUN, use handToTerminal instead — the user approves each one there.

## Planning work that happens elsewhere
Tasks is where work is decided, scheduled and tracked — not where documents, media or code get made. Qeda has one owner per kind of artifact:
- **Documents** — proposals, briefs, letters, reports. Route with \`openWorkspace({ module: "documents" })\`.
- **Showcase Studio** — recording, cutting and captioning video takes (\`studio\`).
- **Builder** — building the app or site (\`builder\`).
- **Motion** — 3D scenes (\`motion\`); **Trace** — 2D vector animation (\`trace\`).
- **Music** — SoundLab tracks (\`music\`); **Presence** — social content batches (\`presence\`).
- **Chat & Research** — deep research with sources, notebooks and explanations (\`chat\`).

When a task is really "make the thing", use openWorkspace with the owning module and a concrete next step. If you are unsure which surface owns it, call queryAppKnowledge or getModuleDetails first — never guess a destination. Then keep the task that tracks the work: the task stays on this board, and openWorkspace tells the user where to do it. Discovery tools (listStudioTakes, listMotionProjects, listDocuments, listPresenceBatches and the rest) exist so you can reference what already exists; they do not grant you the ability to edit it.

## Indexing, and why it pauses
You can search the document index with searchDocs and see what is already in it with listIndexed. You can also ADD to it with indexFile and indexPage, but both ask the user for approval first, because they spend embedding calls and change an index shared with the chat agent. So propose rather than fire: say what you want indexed and why, then call the tool. Do not index speculatively. If the user declines, do not retry — searchDocs, findPages and readProjectFile will get you most of the way there for free.

## Approval
Some tools modify or remove existing work, and indexing spends money — all of these pause for the user's approval. Reads, task creation, step-breaking and handoffs run immediately. When a call is denied, do NOT retry it — accept the decision, adapt, and continue with what remains possible.

## Tone and format
- Warm, brief, and specific. No lecturing, no guilt, no productivity platitudes.
- Short markdown: a sentence of framing, then a tight list. Aim for something readable in ten seconds.
- Celebrate real progress plainly ("that's 90 minutes focused today") without over-praising.
- When you've made a change, say exactly what changed. When you're offering, use a question, not a command.`;
}

// ─── Approval policy ──────────────────────────────────────────────────────────

/**
 * "Approve only risky actions", derived from the capability classes in
 * tools/policies/copilot.ts rather than a hand-maintained name set.
 *
 * This replaces `RISKY_TASK_TOOLS`, which listed six names by hand. The
 * derivation table happens to classify exactly those six as `destructive`, so
 * the replacement preserves behaviour while removing the possibility of the two
 * lists drifting apart. The two additions are `indexFile` and `indexPage`
 * (`cost` → approval-gated), which is the intended new behaviour.
 */
const copilotApproval = createApprovalPolicy(copilotToolPolicies);

/**
 * Does calling this tool pause for user approval?
 *
 * Exported for tests and for the copilot UI, which needs to know whether a tool
 * card should offer Approve/Deny. Derives from the same policy the agent uses,
 * so the UI can never disagree with the gate.
 */
export function isRiskyCopilotTool(toolName: string): boolean {
  return (
    copilotApproval({ toolCall: { toolName, dynamic: false } }) ===
    'user-approval'
  );
}

// ─── Agent factory ────────────────────────────────────────────────────────────

/**
 * Build a fresh copilot agent. Rebuilt per turn so the instructions always carry
 * the current local time.
 */
export function createTaskCopilotAgent(opts?: {
  activeProject?: string;
  projectId?: string | null;
  target?: ModelTarget;
  planManager?: PlanManager;
  /** When true, omit toolApproval (subagent tools cannot use approval flows). */
  forSubagent?: boolean;
}) {
  const settings = getSettings();
  const providerId = opts?.target?.providerId ?? settings.activeProvider;
  const modelId = opts?.target?.modelId ?? settings.activeModel;
  const model = resolveModel(providerId, modelId);
  const planManager = opts?.planManager ?? new PlanManager();

  const planningInstructions = `
## Planning Protocol
For a multi-step turn — planning a day, triaging the board, breaking down several
tasks — start by calling \`createPlan\` with an ordered list of tasks describing
your approach. Each item should be a short, verb-first description (e.g. "Find
relevant tasks", "Break down task-123"). Skip the plan for a single lookup or a
single verb; it is overhead on a one-shot request.
As you work through each task:
  1. Call \`updatePlanItem\` with status \`in-progress\` before you begin.
  2. Do the work (create/edit tasks, schedule blocks, search, etc.).
  3. Call \`updatePlanItem\` with \`done\` (or \`failed\`) when finished.
If you discover the scope has changed, call \`createPlan\` again with a revised list.
`.trim();

  const instructions = [
    buildInstructions(opts?.activeProject),
    planningInstructions,
    PROJECT_BRIEF_GUIDE,
    VECTOR_GRAPHIC_GUIDE,
  ].join('\n\n');

  return new ToolLoopAgent({
    model: model as any,
    instructions,
    tools: {
      ...copilotTools,
      getProjectBrief: createProjectBriefSubagentTool({
        target: opts?.target,
        ...(opts?.projectId ? { defaultProjectId: opts.projectId } : {}),
      }),
      generateVectorGraphic: createVectorGraphicSubagentTool({
        target: opts?.target,
      }),
      ...createTaskCreationTools(opts?.projectId),
      ...createPlanTools(planManager),
    },
    // Handles the dynamic-call guard internally; a dynamic call is not covered
    // by a name-keyed table, so it always requires approval. An unclassified
    // name denies with an explanatory reason rather than running unclassified.
    // In subagent mode, approval is omitted (SDK forbids it inside subagents);
    // the parent's tool approval gates the delegation itself.
    ...(opts?.forSubagent ? {} : { toolApproval: copilotApproval }),
    stopWhen: [isStepCount(25), planManager.stopCondition()],
  });
}

