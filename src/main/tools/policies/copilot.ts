/**
 * tools/policies/copilot.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the Focus copilot (createTaskCopilotAgent).
 *
 * Unlike the chat policy, this map has NO overrides. That is the point of the
 * capability model: the copilot's previous policy was a hand-maintained
 * `RISKY_TASK_TOOLS` set of six names, and the default derivation table happens
 * to classify exactly those six as `destructive`. The hand-maintained list is
 * therefore replaced by derivation rather than translated, which is the only way
 * it can be guaranteed not to drift.
 *
 * The copilot is the more autonomous of the two surfaces — it runs on background
 * intent ("plan my day", "break this down") rather than a direct instruction —
 * so it keeps the strict default for `cost`. Indexing therefore prompts the
 * user, which is exactly the intended behaviour (spec §6.2).
 *
 * Deliberately ABSENT: `removeFromIndex`. It is `destructive`, and giving the
 * copilot a delete capability over the shared RAG index has no corresponding
 * user-facing affordance (spec §6.2).
 *
 * Also absent: `runShell`. The copilot reaches the shell through
 * `handToTerminal`, which hands the work to the agentic terminal where the user
 * already approves each command (spec §6.1).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ToolPolicyMap } from '../capability';

/** Shorthand so the table below reads as a classification, not as boilerplate. */
const t = (
  capability: ToolPolicyMap[string]['capability'],
): ToolPolicyMap[string] => ({
  capability,
});

export const copilotToolPolicies: ToolPolicyMap = {
  // ── Task verbs ─────────────────────────────────────────────────────────────
  listTasks: t('read'),
  listProjects: t('read'),
  getTask: t('read'),
  getFocusStats: t('read'),
  listBlocks: t('read'),
  createTask: t('write-local'),
  createTasks: t('write-local'),
  createProject: t('write-local'),
  addSteps: t('write-local'),
  // Recording progress on a step the user already has. Reversible (done=false
  // reopens it) and it is the verb that makes a breakdown usable, so it runs
  // without an interruption — unlike `completeTask`, which moves the card.
  completeStep: t('write-local'),
  scheduleBlock: t('write-local'),
  handToTerminal: t('write-local'),
  // These six are exactly the old RISKY_TASK_TOOLS set, now derived.
  updateTask: t('destructive'),
  completeTask: t('destructive'),
  deleteTask: t('destructive'),
  assignTaskToProject: t('destructive'),
  moveBlock: t('destructive'),
  deleteBlock: t('destructive'),

  // ── Shared Vector Graphics Specialist ─────────────────────────────────────
  // Generates local SVG artwork, a Trace project and asset URLs; all reversible.
  generateVectorGraphic: t('write-local'),

  // ── Grounding: the outside world ───────────────────────────────────────────
  webSearch: t('network'),
  fetchUrl: t('network'),
  libraryDocs: t('network'),

  // ── Grounding: the user's own material ─────────────────────────────────────
  findPages: t('read'),
  listPages: t('read'),
  getPage: t('read'),
  relatedPages: t('read'),
  searchDocs: t('read'),
  listIndexed: t('read'),
  // Project-scoped reads replace raw `readFile`/`listDir` in the copilot: the
  // planner gets the project's own material and cannot reach outside its root.
  // `getProjectBrief` gathers metadata, resources, memories, repo state and
  // relevant files/excerpts in one read-only subagent call.
  getProjectBrief: t('read'),
  listProjectFiles: t('read'),
  readProjectFile: t('read'),

  // ── Indexing the vector store ──────────────────────────────────────────────
  // `cost` derives to `user-approval`: embedding calls are billable and mutate
  // a store shared with the chat agent.
  indexFile: t('cost'),
  indexPage: t('cost'),
  storeProjectMemory: t('write-local'),
  searchProjectMemory: t('read'),
  listProjectMemories: t('read'),

  // ── Workspace resources (read-only discovery) ─────────────────────────────────
  listStudioTakes: t('read'),
  listDocuments: t('read'),
  listResearchRuns: t('read'),
  listTerminalSessions: t('read'),
  listSoundLabSessions: t('read'),
  listKnowledgePages: t('read'),
  listCodeProjects: t('read'),
  listChatSessions: t('read'),

  // ── Motion / Trace / Presence project listing (workspace-resources.ts) ──────
  listMotionProjects: t('read'),
  listTraceProjects: t('read'),
  listPresenceBatches: t('read'),

  // ── Application knowledge + routing ────────────────────────────────────────
  // Pure reads over product data, and a handoff that performs nothing: it names
  // the owning surface and its route. Neither changes local state, so both are
  // `read` rather than `write-local`.
  queryAppKnowledge: t('read'),
  getModuleDetails: t('read'),
  openWorkspace: t('read'),

  // ── Planning (tools/plan.ts) ───────────────────────────────────────────────
  createPlan: t('write-local'),
  updatePlanItem: t('write-local'),
};

