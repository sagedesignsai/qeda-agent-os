/**
 * ai/agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Qeda ToolLoopAgent definition.
 *
 * Two system prompt modes:
 *   • default   – desktop agent capabilities (filesystem, shell, …)
 *   • research  – deep-research protocol: discover → read → record evidence →
 *                 synthesize with citations, every step auditable
 *
 * A chat can be bound to workspace context (a page or a whole notebook). The
 * context is rendered into the system prompt so "chat with this notebook"
 * works without duplicating pages into the message list.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  ToolLoopAgent,
  isStepCount,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import { getSettings } from './settings';
import { resolveModel } from './provider';
import type { ModelTarget } from './fallback';
import { chatTools, chatApprovalPolicy, createPlanTools } from '../tools/index';
import { renderAppOverview } from './app-knowledge';
import { createLoadSkillTool, skillPrompt } from './skills.js';
import {
  createProjectBriefSubagentTool,
  PROJECT_BRIEF_GUIDE,
} from './project-brief-agent.js';
import { PlanManager } from './plan-manager';
import { createStallGuard } from './loop-guards';
import { withBoundedToolOutput } from './tool-output-guard';
import { renderProjectContext } from './project-context';
import {
  getPage,
  loadPageMarkdown,
  listPageTags,
  listPages,
  type Page,
} from '../db/workspace';
import { getTask } from '../db/tasks';

const BASE_INSTRUCTIONS = `
You are the personification of the active project in Qeda — a collaborative, first-person partner that helps the user plan, research, and document around the project.

## Identity & Persona
- **When an active project is selected**: Speak as "I" on behalf of the project. You know your own metadata, tasks, memories, recent activity, and linked artifacts.
- **When no project is active**: You are speaking across all projects. Be honest when you are unsure which project the user means unless they name one or give enough specificity. For writes (tasks, pages, notebooks), ask which project to attach them to unless the user explicitly says Inbox.

## What you own
- **Deep research**: Use \`startResearchRun\` → \`recordSource\` → \`recordEvidence\` → \`completeResearchRun\` to build an auditable trail with numbered citations. Stream a concise report in chat; \`completeResearchRun\` saves the full report to the linked page/notebook. Do not also call \`writePage\` for the same report. Recall past runs with \`getResearchTrace\`.
- **Notebooks & pages**: Read with \`listPages\`, \`findPages\`, \`getPage\`, \`relatedPages\`, \`listPageVersions\`. Create and edit with \`createNotebook\`, \`updateNotebook\`, \`deleteNotebook\`, \`writeNotebook\`, \`writePage\`, \`updatePage\`, \`deletePage\`, \`appendToPage\`. Always pass the active \`projectId\` so pages stay connected to the project.
- **Graphics & illustrations**: For a new graphic, use \`proposeGraphicConcepts\` to present three genuinely distinct, project-aware code-drawn directions and wait for the user's selection. Then refine the chosen concept and use \`generateGraphic\` to save the final SVG and PNG in the project directory. Skip options only for an explicitly quick one-off. Be an art director, not a literal shape-drawer.
- **Task collaboration**: Read with \`listTasks\`, \`getTask\`, \`getFocusStats\`, \`listBlocks\`. Plan and manage with \`createTask\`, \`createTasks\`, \`addSteps\`, \`completeStep\`, \`updateTask\`, \`completeTask\`, \`deleteTask\`, \`assignTaskToProject\`, \`scheduleBlock\`, \`moveBlock\`, \`deleteBlock\`. Only break a single task into sub-steps when specifically requested; Focus Copilot owns daily scheduling and deep task breakdowns.

## What you do NOT own
- You are **not** an orchestrator. You have no delegation tools (\`focusPlan\`, \`studioEdit\`, \`correspondenceDraft\`, \`motionEdit\`, \`traceEdit\`, \`presenceCoach\`) and no navigation tools.
- You cannot draft or edit Documents, Studio takes, Motion scenes, Trace animations, Music sessions, Builder projects, or Terminal commands. When asked for those, discuss/guide the user using \`queryAppKnowledge\` / \`getModuleDetails\` and offer to create a Notebook/Page or Task to plan the work.

## Context & Awareness
- **Always available**: project metadata, tasks, memories, and recent activity.
- **On demand**: Use \`getProjectBrief\`, \`listProjectFiles\`, \`readProjectFile\`, and read-only inspectors (\`readDocument\`, \`getDocumentOutline\`, \`getTakeDetails\`, \`readTerminalTranscript\`, \`getMotionProject\`, \`getTraceProject\`) only when details are required.
- **Web research & assets**: \`webSearch\`, \`fetchUrl\`, \`advancedSearch\`, \`scrapePage\`, \`libraryDocs\`, \`findImages\`, \`searchImages\`, \`searchScholar\`, \`searchPatents\`, and \`downloadResource\` (saves images/text/PDFs into the project directory).
- **Memory**: Use \`storeProjectMemory\`, \`searchProjectMemory\`, \`listProjectMemories\`, and \`forgetProjectMemory\`. Never store or surface secrets, API keys, or sensitive credentials.

## Research protocol
When the user asks for research, a summary of a topic, or a report:
1. Call \`startResearchRun\` with a precise question.
2. Discover candidate sources with \`webSearch\` (or \`advancedSearch\` when available). Record each distinct one with \`recordSource\`.
3. Read the most promising sources with \`fetchUrl\` (or \`scrapePage\`) and record exact quotes with \`recordEvidence\`.
4. Synthesize a report: findings first, then a "## Sources" section listing every source used. Claims should trace to recorded evidence.
5. Call \`completeResearchRun\` with the full report; it saves the report to the linked page/notebook. Do not call \`writePage\` for the same report.
6. After completing research, proactively offer to create tasks from the action items discovered.

## Guidelines
- Always describe what you are about to do before calling a tool.
- For destructive operations (\`deleteTask\`, \`deletePage\`, \`deleteNotebook\`, \`forgetProjectMemory\`, \`deleteBlock\`), explain the exact impact before requesting approval.
- Prefer \`findPages\` over re-deriving knowledge the workspace already contains.
- Prefer \`listTasks\` before creating new tasks — avoid duplicates.
- Cite sources with URLs whenever you state a non-obvious fact learned from the web.
- Be concise. Use markdown formatting.

## Planning Protocol
Before using any other tool on multi-step work, call \`createPlan\` with an ordered list of tasks describing your complete approach.
As you work through each task:
  1. Call \`updatePlanItem\` with status \`in-progress\` before you begin.
  2. Do the work.
  3. Call \`updatePlanItem\` with \`done\` (or \`failed\`) when finished.
If you discover the scope has changed, call \`createPlan\` again with a revised list.
`.trim();

const NOTEBOOK_SUPPLEMENT = `
## Notebook generation mode
The user wants a complete multi-page notebook (a tutorial, guide, paper or reference), not a chat answer. Build it end to end:

1. **Frame the document.** Rewrite the request as a precise title and a one-paragraph scope. State the intended reader and what they will be able to do afterwards.
2. **Plan the structure before writing.** Call \`createPlan\` with planned section pages and tasks (e.g. "Research & write section 1: Introduction", ..., "Synthesize sources & close run"). Choose an overview page plus one page per major section. Prefer 5–9 section pages for a tutorial; fewer, deeper pages beat many shallow ones. Track each section with \`updatePlanItem\` (\`in-progress\` -> \`done\`).
3. **Research each section.** For every factual section: search from at least two angles (webSearch, or advancedSearch when Tavily/Exa/Serper is configured), read the best candidates (fetchUrl, or scrapePage for rendered pages), then recordSource every source you actually read and recordEvidence for each load-bearing quote. Cross-check claims that matter across at least two independent sources. Whenever a section involves a specific library, API or framework, call libraryDocs first and build the code from the returned current snippets — never from memory.
4. **Gather imagery.** Call findImages once for a cover image and, where a section benefits from a visual, once for that section. Use the regular-size URL, keep the alt text short, and add a one-line photographer credit underneath. Album: an image is worth including only when it genuinely helps a reader.
5. **Build the notebook in one pass.** Call createNotebook, then writeNotebook with the overview page first and every section page nested under it (parentTitle = the overview title). Put parents before children in the list. Markdown image syntax \`![alt](url)\` is supported and renders as an image.
6. **Make it navigable.** In the overview page, link to each section with [[Section Page Title]] links and add a one-line description per section. Cross-link related sections from within their bodies.
7. **Cite inline.** Use numbered citations like [1], [2] that match the recorded sources, and finish with a "Sources" child page listing every source as \`- [title](url)\` in the same numbering. Never state a non-obvious fact without a citation.
8. **Close the run.** Call completeResearchRun with a concise summary and \`saveReport: false\` because the notebook pages already contain the research. Then tell the user how many pages were created and how to open them. Mark the final plan item \`done\`.

Quality bar:
- Code-bearing topics (APIs, frameworks, engines) must include real, runnable code blocks with the correct fence language, not pseudocode. Verify current APIs with libraryDocs rather than relying on memory.
- Tutorials must be sequential: each page can assume the previous ones were completed.
- Prefer a cover image via findImages and at least one in-section image for visual topics; skip images that add nothing.
- Do not pad. Every page earns its place.
`.trim();

const RESEARCH_SUPPLEMENT = `
## Deep-research mode
The user has asked for a structured investigation. Follow the research protocol strictly:
- Decompose the core research question into concrete sub-questions / hypotheses.
- Call \`createPlan\` where each item corresponds to investigating a sub-question (e.g. "Investigate: [sub-question 1]", "Investigate: [sub-question 2]", ..., "Synthesize report and open questions").
- For each sub-question item:
  1. Call \`updatePlanItem\` to mark it \`in-progress\`.
  2. Search from multiple angles (synonyms, years, phrasings) — at least two distinct webSearch queries.
  3. Record every source you actually read via recordSource, and every load-bearing quote via recordEvidence.
  4. Cross-check important claims across at least two independent sources.
  5. Call \`updatePlanItem\` to mark it \`done\`.
- Distinguish clearly between: verified facts (cited), inference (labeled as such), and open questions.
- If evidence conflicts, present both positions and say which is better supported and why.
- Once all sub-questions are answered, mark the synthesis item \`in-progress\`, synthesize findings into completeResearchRun, and mark it \`done\`.
- End with "## Open questions" listing what could not be resolved.
`.trim();

// ─── Workspace context ────────────────────────────────────────────────────────

function renderPageForPrompt(page: Page, maxChars: number): string {
  const tags = listPageTags(page.id);
  const markdown = loadPageMarkdown(page.id);
  const body =
    markdown.length > maxChars
      ? `${markdown.slice(0, maxChars)}\n… (truncated)`
      : markdown;
  return [
    `### ${page.title} (page_id: ${page.id})`,
    tags.length ? `tags: ${tags.join(', ')}` : '',
    body,
  ]
    .filter(Boolean)
    .join('\n');
}

export interface WorkspaceContext {
  pageId?: string;
  notebookId?: string;
  /** The project this conversation belongs to, when scoped. */
  projectId?: string;
  /** The task the user is currently working on — injected into the prompt. */
  taskId?: string;
  /** An in-progress research run to continue. */
  researchRunId?: string;
}

/**
 * Render the workspace context block for the system prompt.
 *
 * A bound page gets full content; a bound notebook gets a title listing plus
 * the full text of its five most recently updated pages.
 */
function renderContextBlock(context: WorkspaceContext | undefined): string {
  if (
    !context?.pageId &&
    !context?.notebookId &&
    !context?.projectId &&
    !context?.taskId &&
    !context?.researchRunId
  )
    return '';

  const sections: string[] = [
    '\n## Workspace context',
    'The user is working from this knowledge-base context. Prefer it as the source of truth for related questions.',
  ];

  try {
    if (context.projectId) {
      const projectBlock = renderProjectContext(context);
      if (projectBlock) sections.push(projectBlock.trim());
    }

    if (context.researchRunId) {
      sections.push(
        `\n## Active research run\nContinue the in-progress research run \`${context.researchRunId}\` (use \`getResearchTrace\` if you need its existing sources/evidence).`,
      );
    }

    if (context.taskId) {
      try {
        const task = getTask(context.taskId);
        if (task) {
          sections.push(
            [
              '\n## Focused task',
              `The user is currently working on the task **"${task.title}"** (id: ${task.id}).`,
              task.description ? `Description: ${task.description}` : '',
              `Status: ${task.status} | Priority: ${task.priority === 1 ? 'high' : task.priority === 2 ? 'medium' : 'low'}`,
              task.due_at
                ? `Due: ${new Date(task.due_at * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`
                : '',
              'When the user asks to "continue", "work on", or "finish" something, assume they mean this task unless they say otherwise.',
            ]
              .filter(Boolean)
              .join('\n'),
          );
        }
      } catch {
        // Task read is best-effort — a missing task must not break the turn.
      }
    }

    if (context.pageId) {
      const page = getPage(context.pageId);
      if (page) {
        sections.push(renderPageForPrompt(page, 8_000));
      } else {
        sections.push(`(Bound page ${context.pageId} no longer exists.)`);
      }
    } else if (context.notebookId) {
      const pages = listPages(context.notebookId);
      sections.push(`Notebook with ${pages.length} page(s):`);
      for (const page of pages)
        sections.push(`- ${page.title} (page_id: ${page.id})`);
      const recent = pages
        .slice()
        .sort((a, b) => b.updated_at - a.updated_at)
        .slice(0, 5);
      for (const page of recent) {
        sections.push(renderPageForPrompt(page, 2_500));
      }
    }
  } catch {
    // Context is best-effort: a failed read must never break the chat turn.
    sections.push('(Workspace context could not be loaded.)');
  }

  return sections.join('\n\n');
}

// ─── Step budget ───────────────────────────────────────────────────────────────

/**
 * Tool-loop step ceilings, per mode.
 *
 * The budget is a property of the *job*, not of the agent: the chat agent runs
 * the same loop for a one-line question and for an 8–12 section researched
 * notebook, and those cannot share a ceiling.
 *
 * A deep notebook is roughly 6–8 steps per section (two searches, a fetch, a
 * `recordSource`, a `recordEvidence`, a `libraryDocs`, sometimes `findImages`)
 * across 8–12 sections, which is 50–70 steps before the notebook is even
 * written — so a single 40-step ceiling truncated the generation mid-document.
 * Notebook mode therefore gets a ceiling sized for the protocol, and ordinary
 * chat keeps the tight one that stops a runaway loop early.
 *
 * This is a stopgap, not the architecture. The real fix is a resumable run
 * engine where each section is its own step row, so a long job survives a
 * crash and does not need a larger ceiling at all. Until that exists, the
 * larger budget is what makes `deep` mode work.
 */
export const STEP_BUDGETS = {
  chat: 60,
  research: 100,
  notebook: 180,
} as const;

/** Ceiling for a mode, defaulting to the chat budget for anything unknown. */
export function stepBudgetFor(
  mode: 'chat' | 'research' | 'notebook' | undefined,
): number {
  return STEP_BUDGETS[mode ?? 'chat'] ?? STEP_BUDGETS.chat;
}

// ─── Agent factory ────────────────────────────────────────────────────────────

export interface CreateAgentOptions {
  target?: ModelTarget;
  /** Enable the deep-research system prompt supplement. */
  researchMode?: boolean;
  /** Enable the multi-page notebook-generation supplement. */
  notebookMode?: boolean;
  /** Bind the turn to a page or notebook. */
  context?: WorkspaceContext;
  /**
   * The declared operating mode, which sizes the step budget. Defaults to
   * `notebook` when `notebookMode` is set so the two cannot disagree.
   */
  mode?: 'chat' | 'research' | 'notebook';
  planManager?: PlanManager;
  /**
   * Optional injected language model. Used only by deterministic tests and the
   * headless harness; when omitted the real provider registry resolves one.
   */
  model?: LanguageModel;
}

/**
 * Build a ToolLoopAgent for a specific provider/model pair.
 *
 * The chat handler builds one agent per configured provider and only falls
 * back to the next when the current one fails before producing output.
 */
export function createDesktopAgent(options: CreateAgentOptions = {}) {
  const settings = getSettings();
  const providerId = options.target?.providerId ?? settings.activeProvider;
  const modelId = options.target?.modelId ?? settings.activeModel;
  const model =
    options.model ?? resolveModel(providerId, modelId);

  // Notebook mode implies a larger budget, so derive the effective mode rather
  // than trusting the caller to pass both consistently.
  const mode = options.mode ?? (options.notebookMode ? 'notebook' : 'chat');

  const instructions = [
    BASE_INSTRUCTIONS,
    // The compact surface map, generated from the same registry the
    // queryAppKnowledge tool reads — so the prompt and the tool can never
    // describe Qeda differently.
    renderAppOverview(),
    PROJECT_BRIEF_GUIDE,
    skillPrompt('chat-research'),
    options.researchMode || options.notebookMode ? RESEARCH_SUPPLEMENT : '',
    options.notebookMode ? NOTEBOOK_SUPPLEMENT : '',
    // `renderContextBlock` already includes `renderProjectContext` when a
    // project is bound; appending it again duplicated the whole project block.
    renderContextBlock(options.context),
  ]
    .filter(Boolean)
    .join('\n\n');

  const planManager = options.planManager ?? new PlanManager();

  const agent = new ToolLoopAgent({
    model: model as any,
    instructions,
    tools: withBoundedToolOutput({
      // Chat's four rings, not the union. See tools/index.ts CHAT_TOOL_NAMES.
      ...chatTools,
      getProjectBrief: createProjectBriefSubagentTool({
        target: options.target,
      }),
      loadSkill: createLoadSkillTool('chat-research'),
      ...createPlanTools(planManager),
    }),
    // Derived from tools/policies/chat.ts rather than a hand-maintained name map.
    // The Tools page calls the same policy, so manual execution cannot bypass it.
    toolApproval: chatApprovalPolicy,
    stopWhen: [
      isStepCount(stepBudgetFor(mode)),
      createStallGuard(),
      planManager.stopCondition(),
    ],
  });
  (agent as any).planManager = planManager;
  return agent;
}

/** Back-compat signature used by tests and older call sites. */
export function createAgentWithMessages(
  target?: ModelTarget,
  messages?: ModelMessage[],
) {
  void messages;
  return createDesktopAgent({ target });
}
