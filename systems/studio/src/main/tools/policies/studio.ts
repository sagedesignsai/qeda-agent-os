import { getStudioHost, type Project } from '../../host.js';
/**
 * tools/policies/studio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the Studio Copilot (createStudioCopilotAgent).
 *
 * The Studio Copilot is the one copilot surface where the user IS present —
 * they watch the Studio panel while the agent edits, records, and drives the
 * desktop. That is why it is the only copilot given browser-use and
 * computer-use tools: the Showcase Studio demo recording workflow was designed
 * around this exact capability (agent records → drives the app → marks
 * highlights → saves the take).
 *
 * Safety model:
 *   - Computer-use input tools are already gated by settings.computerUse
 *     (enabled + window allowlist) inside the service layer. The policy layer
 *     here adds a second gate: `write-local` derives to `not-applicable`
 *     (auto-approved) because the user is present and watching, matching the
 *     chat agent's treatment of these same tools.
 *   - Browser-use tools follow the same pattern as the chat agent: network
 *     tools for open/navigate, write-local for DOM interaction, read for
 *     screenshots.
 *   - Studio editing tools are all `write-local`: they rewrite one take's own
 *     arrays, which the user can see and undo in the Studio timeline.
 *
 * See docs/agent-tooling-spec.md §4 (overrides) and §5 (declarations).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ToolPolicyMap } from '@qeda/agent-core';

/** Shorthand so the table below reads as a classification, not as boilerplate. */
const t = (
  capability: ToolPolicyMap[string]['capability'],
): ToolPolicyMap[string] => ({
  capability,
});

export const studioToolPolicies: ToolPolicyMap = {
  // ── Showcase Studio editing (tools/studio.ts) ──────────────────────────────
  // All write-local: these rewrite one take's own arrays, which the user can
  // see and undo in the Studio timeline. Nothing here reaches outside the take
  // or spends money — generateSocialKit only stores a kit the agent already wrote.
  getTakeDetails: t('read'),
  getMouseTelemetry: t('read'),
  addKineticZoom: t('write-local'),
  removeKineticZoom: t('write-local'),
  cutSilenceOrRange: t('write-local'),
  setCaptions: t('write-local'),
  updateStyling: t('write-local'),
  generateSocialKit: t('write-local'),

  // ── Multi-track project editing (tools/studio-editing.ts) ──────────────────
  // Same reasoning as the legacy take-array tools: every call rewrites one
  // project's own tracks/clips and is visible + undoable in the timeline.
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
  // Keep these classifications aligned with the chat agent: analysis is read,
  // while applying suggestions and composing only add editable project changes.
  listPrimitives: t('read'),
  describePrimitive: t('read'),
  analyzeTakeSignals: t('read'),
  suggestPrimitivesForTake: t('read'),
  insertPrimitive: t('write-local'),
  setPrimitiveVars: t('write-local'),
  applyPrimitiveSuggestion: t('write-local'),
  autoComposeTake: t('write-local'),
  addProceduralScore: t('write-local'),

  // ── Showcase orchestration (tools/studio-orchestration.ts) ─────────────────
  // Scene/storyboard edits, native project authoring, packaging and placement
  // all write local project/take data and are visible + undoable in Studio.
  // Discovery and inspection stay read-only. Project deletion is not exposed;
  // if added it must be destructive.
  getStudioScenes: t('read'),
  addStudioScene: t('write-local'),
  renameStudioScene: t('write-local'),
  reorderStudioScenes: t('write-local'),
  selectStudioScene: t('write-local'),
  setStudioSceneTransition: t('write-local'),
  listTraceProjects: t('read'),
  listMotionProjects: t('read'),
  traceCreateProject: t('write-local'),
  traceGetProject: t('read'),
  traceApplyRecipe: t('write-local'),
  traceAddElements: t('write-local'),
  traceUpdateElements: t('write-local'),
  traceSetTracks: t('write-local'),
  traceSetCanvas: t('write-local'),
  traceAddScene: t('write-local'),
  traceUpdateScene: t('write-local'),
  traceReorderScene: t('write-local'),
  traceSearchBlocks: t('read'),
  traceInsertBlock: t('write-local'),
  traceLintProject: t('read'),
  createMotionProject: t('write-local'),
  selectMotionProject: t('read'),
  getMotionProject: t('read'),
  'motion.scene.director': t('write-local'),
  'motion.environment': t('write-local'),
  'motion.scene.keyframe': t('write-local'),
  'motion.node.builder': t('write-local'),
  'motion.procedural.model': t('write-local'),
  'motion.motion.bake': t('write-local'),
  placeTraceProgram: t('write-local'),
  placeMotionProgram: t('write-local'),

  // ── Shared Vector Graphics Specialist ─────────────────────────────────────
  // Generates local SVG artwork, a Trace project and asset URLs; all reversible.
  generateVectorGraphic: t('write-local'),

  // ── Project Brief (read-only subagent) ─────────────────────────────────────
  getProjectBrief: t('read'),

  // ── Capability discovery ───────────────────────────────────────────────────
  getStudioCapability: t('read'),
  loadSkill: t('read'),
  getProjectRunOptions: t('read'),
  // Starting or stopping a project server can execute code or interrupt a
  // running app, so keep both actions behind an explicit user decision.
  startProjectPreview: t('destructive'),
  prepareProjectDemo: t('destructive'),
  getProjectPreviewStatus: t('read'),
  stopProjectPreview: t('destructive'),

  // ── Computer Use (tools/computer-use.ts) ────────────────────────────────────
  // Observation tools — read-only, no approval needed.
  listWindows: t('read'),
  listCaptureTargets: t('read'),
  captureScreenshot: t('read'),
  getActiveWindow: t('read'),
  getCursorPosition: t('read'),
  getAppState: t('read'),
  wait: t('read'),

  // Input tools — write-local, auto-approved because the user is present and
  // watching the Studio panel. The service layer still enforces the
  // settings.computerUse allowlist per action.
  moveMouse: t('write-local'),
  click: t('write-local'),
  doubleClick: t('write-local'),
  typeText: t('write-local'),
  setValue: t('write-local'),
  pressKey: t('write-local'),
  hotkey: t('write-local'),
  scroll: t('write-local'),

  // ── Professional demo recording (tools/computer-use.ts → studio-recorder) ───
  // The agent records its own demo: start, mark highlights as it goes, stop.
  // Recording the screen is not an input action, but it is still gated inside
  // the recorder on Computer Use being enabled — that toggle is the user's
  // opt-in for an agent watching the screen at all.
  startDemoRecording: t('write-local'),
  markHighlight: t('write-local'),
  stopDemoRecording: t('write-local'),

  // ── Browser Use (tools/browser-use.ts) ──────────────────────────────────────
  // Network tools for navigation, write-local for DOM interaction.
  // The user is present, so these are auto-approved like in the chat agent.
  openBrowser: t('network'),
  navigateBrowser: t('network'),
  clickSelector: t('write-local'),
  typeSelector: t('write-local'),
  evaluateBrowser: t('write-local'),
  screenshotBrowser: t('read'),
  closeBrowser: t('write-local'),
  requestUserSignIn: t('write-local'),

  // ── Planning (tools/plan.ts) ───────────────────────────────────────────────
  createPlan: t('write-local'),
  updatePlanItem: t('write-local'),
};
