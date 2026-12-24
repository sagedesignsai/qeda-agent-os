/**
 * tools/policies/chat.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the DESKTOP tool union (`allTools`).
 *
 * The filename is historical: this table used to be the chat agent's map, back
 * when chat received `allTools` wholesale. Chat now takes an explicit subset
 * (`chatTools`, four rings in tools/index.ts) and its policy is derived from
 * this map by name.
 *
 * The table keeps classifying the WHOLE union because two consumers still need
 * every name:
 *   • the Tools page, which can execute any registered tool directly — it must
 *     gate `runShell` even though chat no longer holds it, or narrowing chat
 *     would have opened an approval bypass;
 *   • the autonomous operator's union view and the capability tests.
 *
 * So this map MUST stay in exact sync with `allTools` —
 * `__tests__/agent-capabilities.test.ts` fails if it drifts in either direction.
 *
 * Four of these entries carry overrides, and the reasons are load-bearing:
 *
 *  • writeFile / writeClipboard are stricter than the default table. Writing to
 *    the user's disk or clipboard is not something an agent should do silently
 *    just because "write-local" normally implies reversible local state.
 *
 *  • The `cost` tools are LOOSER than the default table. Cost derives to
 *    `user-approval` because an unattended agent can burn a quota, but the chat
 *    agent is a direct, user-initiated surface where the user has already opted
 *    in by configuring the provider and service keys. Gating every image or
 *    speech call there would be noise, not safety. The copilot — which runs
 *    more autonomously, on background intent — keeps the strict default.
 *
 * See docs/agent-tooling-spec.md §4 (overrides) and §5 (declarations).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ToolPolicyMap } from '../capability';
import { coreToolPolicies } from './core';
import { visionToolPolicies } from './vision';

/** Shorthand so the table below reads as a classification, not as boilerplate. */
const t = (
  capability: ToolPolicyMap[string]['capability'],
  approval?: ToolPolicyMap[string]['approval'],
  reason?: string,
): ToolPolicyMap[string] =>
  approval ? { capability, approval, reason } : { capability };

export const desktopToolPolicies: ToolPolicyMap = {
  // ── Shared core toolkit + Vision ───────────────────────────────────────────
  ...coreToolPolicies,
  ...visionToolPolicies,

  // ── Clipboard ──────────────────────────────────────────────────────────────
  readClipboard: t('read'),
  writeClipboard: t(
    'write-local',
    'user-approval',
    'Reaching the user clipboard is visible and disruptive; keep the pre-existing guardrail.',
  ),

  // ── Filesystem ─────────────────────────────────────────────────────────────
  readFile: t('read'),
  listDir: t('read'),
  writeFile: t(
    'write-local',
    'user-approval',
    'Pre-existing guardrail: writing to disk is not silently reversible for the user.',
  ),
  deleteFile: t('destructive'),

  // ── Shell ──────────────────────────────────────────────────────────────────
  // `destructive` already derives to `user-approval`, matching the previous
  // explicit `runShell: 'user-approval'` entry. Listed for visibility.
  runShell: t('destructive'),

  // ── RAG / embeddings ───────────────────────────────────────────────────────
  searchDocs: t('read'),
  listIndexed: t('read'),
  indexFile: t(
    'cost',
    'not-applicable',
    'Chat is a direct, user-initiated surface; embedding spend is already bounded by the user configuring a provider.',
  ),
  indexPage: t('cost', 'not-applicable', 'Same rationale as indexFile.'),
  removeFromIndex: t('destructive'),
  storeProjectMemory: t('write-local'),
  searchProjectMemory: t('read'),
  listProjectMemories: t('read'),
  forgetProjectMemory: t('destructive'),

  // ── Web / services ─────────────────────────────────────────────────────────
  webSearch: t('network'),
  fetchUrl: t('network'),
  advancedSearch: t('network'),
  scrapePage: t('network'),
  libraryDocs: t('network'),
  findImages: t(
    'cost',
    'not-applicable',
    'Image generation is metered; in a direct chat the user is present for the call.',
  ),
  textToSpeech: t('cost', 'not-applicable', 'Same rationale as findImages.'),
  transcribeAudio: t('cost', 'not-applicable', 'Same rationale as findImages.'),

  // ── Resources (Serper images / scholar / patents & downloader) ──────────────
  searchImages: t('network'),
  searchScholar: t('network'),
  searchPatents: t('network'),
  downloadResource: t(
    'write-local',
    'not-applicable',
    'Auto-approved when downloading non-executable media/assets into the project directory.',
  ),
  generateGraphic: t(
    'cost',
    'not-applicable',
    'Direct, user-requested graphics generation includes a bounded visual review of the rendered result.',
  ),
  proposeGraphicConcepts: t(
    'cost',
    'not-applicable',
    'Direct, user-requested concept exploration includes a bounded visual review of three previews.',
  ),

  // ── Workspace ──────────────────────────────────────────────────────────────
  listPages: t('read'),
  getPage: t('read'),
  findPages: t('read'),
  relatedPages: t('read'),
  createNotebook: t('write-local'),
  updateNotebook: t('write-local'),
  deleteNotebook: t('destructive'),
  writeNotebook: t('write-local'),
  writePage: t('write-local'),
  updatePage: t('write-local'),
  deletePage: t('destructive'),
  appendToPage: t('write-local'),
  listPageVersions: t('read'),
  restorePageVersion: t('destructive'),
  startResearchRun: t('write-local'),
  recordSource: t('write-local'),
  recordEvidence: t('write-local'),
  completeResearchRun: t('write-local'),
  getResearchTrace: t('read'),
  readTerminalTranscript: t('read'),
  getMotionProject: t('read'),
  getTraceProject: t('read'),

  // ── Task management (tools/tasks.ts) ───────────────────────────────────────
  // The chat agent can now read tasks and create / complete them so it can
  // turn research findings into actionable tasks in one turn. Risky mutations
  // (delete, reassign) are classed destructive → user-approval, matching the
  // copilot policy. `handToTerminal` is write-local (creates a DB row only).
  listTasks: t('read'),
  listProjects: t('read'),
  getTask: t('read'),
  getFocusStats: t('read'),
  listBlocks: t('read'),
  createTask: t('write-local'),
  createTasks: t('write-local'),
  createProject: t('write-local'),
  addSteps: t('write-local'),
  completeStep: t('write-local'),
  scheduleBlock: t('write-local'),
  handToTerminal: t('write-local'),
  updateTask: t('destructive'),
  completeTask: t('destructive'),
  deleteTask: t('destructive'),
  assignTaskToProject: t('destructive'),
  moveBlock: t('destructive'),
  deleteBlock: t('destructive'),

  // ── Document drafting (tools/documents-drafter.ts) ──────────────────────────
  // Same classification as `policies/drafter.ts`, deliberately: these are the
  // shared block-level document tools, so the standalone Document Drafter and
  // the chat agent must not disagree about how much friction each call meets.
  // `replaceBlock` is `destructive`, so it asks for approval here too.
  //
  // The two project-file reads are the SAFER way for chat to reach source
  // material — project-scoped, containment-checked and byte-capped, where the
  // `readFile` tool above accepts any absolute path with no size limit at all.
  // They are classified `read` because they observe the user's own files and
  // cannot reach outside the project's configured root.
  getDocumentOutline: t('read'),
  readDocument: t('read'),
  getDocumentCapability: t('read'),
  listProjectFiles: t('read'),
  readProjectFile: t('read'),
  createDocument: t('write-local'),
  appendBlocks: t('write-local'),
  insertBlocksAt: t('write-local'),
  replaceBlock: t('destructive'),

  // ── Application knowledgebase (tools/app-knowledge.ts) ─────────────────────
  // Pure reads over static product data plus best-effort counts. No mutation, no
  // network, no cost — the index chat is built around.
  queryAppKnowledge: t('read'),
  getModuleDetails: t('read'),
  loadSkill: t('read'),
  // Registry-driven routing held by the Focus Copilot, not chat. It is in the
  // union so the Tools page can execute it; it performs no edit, so it is read.
  openWorkspace: t('read'),

  // ── Domain capability reads (capability-simple-tools / motion / document) ──
  // These describe what a domain can do. They are how chat holds deep product
  // knowledge without holding a single verb in that domain.
  getStudioCapability: t('read'),
  getMotionCapability: t('read'),
  getMusicCapability: t('read'),
  getCorrespondenceCapability: t('read'),

  // ── In-app navigation (tools/navigation.ts) ────────────────────────────────
  navigatePage: t('write-local'),
  getActiveRoute: t('read'),

  // ── Computer Use (tools/computer-use.ts) ────────────────────────────────────
  listWindows: t('read'),
  listCaptureTargets: t('read'),
  captureScreenshot: t('read'),
  getActiveWindow: t('read'),
  getCursorPosition: t('read'),
  getAppState: t('read'),
  moveMouse: t('write-local'),
  click: t('write-local'),
  doubleClick: t('write-local'),
  typeText: t('write-local'),
  setValue: t('write-local'),
  pressKey: t('write-local'),
  hotkey: t('write-local'),
  scroll: t('write-local'),
  wait: t('read'),

  // ── Professional demo recording (tools/computer-use.ts → studio-recorder) ───
  // The agent records its own demo: start, mark highlights as it goes, stop.
  // Recording the screen is not an input action, but it is still gated inside
  // the recorder on Computer Use being enabled — that toggle is the user's
  // opt-in for an agent watching the screen at all.
  startDemoRecording: t('write-local'),
  markHighlight: t('write-local'),
  stopDemoRecording: t('write-local'),

  // ── Showcase Studio editing (tools/studio.ts) ───────────────────────────────
  // Classified `write-local` across the board: these rewrite one take's own
  // arrays, which the user can see and undo in the Studio timeline. Gating each
  // edit would end the autonomy the whole feature exists for, and nothing here
  // reaches outside the take or spends money — `generateSocialKit` only stores a
  // kit the agent already wrote.
  getTakeDetails: t('read'),
  getMouseTelemetry: t('read'),
  addKineticZoom: t('write-local'),
  removeKineticZoom: t('write-local'),
  cutSilenceOrRange: t('write-local'),
  setCaptions: t('write-local'),
  updateStyling: t('write-local'),
  generateSocialKit: t('write-local'),

  // ── Multi-track project editing (tools/studio-editing.ts) ──────────────────
  // Same classification as the legacy Studio tools: local, visible project
  // edits. The two inspection tools are read-only.
  getProjectState: t('read'),
  listEffectCatalog: t('read'),
  listShowcasePresets: t('read'),
  applyShowcasePreset: t('write-local'),
  createTrack: t('write-local'),
  updateTrack: t('write-local'),
  deleteTrack: t('write-local'),
  reorderTracks: t('write-local'),
  addClipFromAsset: t('write-local'),
  addClip: t('write-local'),
  removeClip: t('write-local'),
  moveClip: t('write-local'),
  setClipProperties: t('write-local'),
  addClipEffect: t('write-local'),
  updateClipEffect: t('write-local'),
  removeClipEffect: t('write-local'),
  reorderClipEffects: t('write-local'),
  addEffectKeyframe: t('write-local'),
  removeEffectKeyframe: t('write-local'),
  // Colour LUTs and clip masks rewrite one project's own look; same reasoning
  // as the rest of the multi-track verbs, and deliberately identical to
  // policies/studio.ts so the same edit meets the same friction on both
  // surfaces.
  listColorLutPresets: t('read'),
  applyColorLut: t('write-local'),
  setClipMask: t('write-local'),
  addCaption: t('write-local'),
  removeCaption: t('write-local'),
  addOverlay: t('write-local'),
  removeOverlay: t('write-local'),
  importRecording: t('write-local'),
  autoCreateTracks: t('write-local'),

  // ── Content primitive composer (tools/studio-primitives.ts) ────────────────
  // Reading the shelf is observation; inserting one primitive materialises
  // ordinary editable clips inside one project, so it is the same class as the
  // rest of the multi-track verbs. Deliberately identical to policies/studio.ts
  // Keep recording analysis and composition policy aligned with the Studio agent.
  listPrimitives: t('read'),
  describePrimitive: t('read'),
  analyzeTakeSignals: t('read'),
  suggestPrimitivesForTake: t('read'),
  insertPrimitive: t('write-local'),
  setPrimitiveVars: t('write-local'),
  applyPrimitiveSuggestion: t('write-local'),
  autoComposeTake: t('write-local'),
  addProceduralScore: t('write-local'),

  // ── Browser Use (tools/browser-use.ts) ──────────────────────────────────────
  openBrowser: t('network'),
  navigateBrowser: t('network'),
  clickSelector: t('write-local'),
  typeSelector: t('write-local'),
  evaluateBrowser: t('write-local'),
  screenshotBrowser: t('read'),
  closeBrowser: t('write-local'),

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

  // ── Specialist copilot sub-agents (tools/index.ts) ──────────────────────────
  // These delegate to domain-specific in-process copilot agents. They are
  // classified write-local because they produce or modify local project state,
  // but all changes are within the user's project and are recoverable.
  motionEdit: t('write-local'),
  traceEdit: t('write-local'),
  presenceCoach: t('write-local'),

  // ── Planning (tools/plan.ts) ───────────────────────────────────────────────
  createPlan: t('write-local'),
  updatePlanItem: t('write-local'),

  // ── Sub-agent delegation (copilot agents as sub-agents) ────────────────────
  // Each delegates to a specialized copilot agent that runs in isolated context
  // and returns a summary. Classified `write-local` because they create or modify
  // local state (tasks, video edits, correspondence drafts) but are recoverable.
  focusPlan: t(
    'write-local',
    'not-applicable',
    'Delegates to Focus Copilot subagent for task planning and scheduling. The subagent creates tasks, breaks them down, and schedules blocks — all additive or reversible operations.',
  ),
  studioEdit: t(
    'write-local',
    'not-applicable',
    "Delegates to Studio Copilot subagent for video editing, demo recording, or marketing kit generation. The subagent edits one take's arrays — recoverable by hand.",
  ),
  correspondenceDraft: t(
    'write-local',
    'not-applicable',
    'Delegates to Correspondence Copilot subagent for message drafting and reply tracking. The subagent drafts messages and proposes recipients — all queued, not sent.',
  ),
};
