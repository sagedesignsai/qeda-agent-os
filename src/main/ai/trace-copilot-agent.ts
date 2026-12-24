/**
 * ai/trace-copilot-agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The NovaTrace Copilot — an autonomous AI motion designer inside Qeda.
 *
 * Built with ToolLoopAgent:
 *   - Grounded in the active project's elements, tracks, and canvas
 *   - Creates elements, sets animation tracks, applies recipes, and exports
 *   - Uses capability discovery to ground output in real system capabilities
 *   - All mutations flow through the ops engine (same contract as the editor)
 *
 * Rebuilt per turn so the instructions carry the current local time (matters
 * for scheduled content, dated compositions, and context freshness).
 *
 * Approval policy: derived from `tools/policies/trace.ts`. Only
 * `deleteElements` pauses for approval (irreversible). All additive operations
 * — creating elements, setting tracks, applying recipes — run freely.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ToolLoopAgent, isStepCount } from 'ai';
import { getSettings } from './settings.js';
import { resolveModel } from './provider.js';
import { createTraceTools } from '../tools/trace.js';
import { projectFilesTools } from '../tools/project-files.js';
import { createTraceCompositionSubagentTool } from '../tools/trace-composition-subagent.js';
import { createSvgAnimationSubagentTool } from './svg-animation-agent.js';
import { createSurfaceGenerationSubagentTool } from './surface-agent.js';
import { createVectorGraphicSubagentTool } from './vector-graphic-agent.js';
import {
  createProjectBriefSubagentTool,
  PROJECT_BRIEF_GUIDE,
} from './project-brief-agent.js';
import { createTracePreviewTool } from '../tools/trace-preview-tool.js';
import { createApprovalPolicy } from '../tools/capability.js';
import { traceToolPolicies } from '../tools/policies/trace.js';
import { createPlanTools } from '../tools/plan.js';
import { PlanManager } from './plan-manager.js';
import type { ModelTarget } from './fallback.js';
import { createStallGuard } from './loop-guards.js';
import { withBoundedToolOutput } from './tool-output-guard.js';
import { traceAddonGuidance } from '../../lib/trace/addons';
import { createLoadSkillTool, skillPrompt } from './skills.js';

// ─── Step budget ─────────────────────────────────────────────────────────────

/**
 * Step budget for one trace copilot turn.
 *
 * Higher than the drafter (20) because generating a full composition involves
 * many sequential tool calls: create project → add background → add logo →
 * set tracks → add feature list → stagger tracks → lint → export. Each is
 * necessary and the output quality depends on completing the sequence.
 */
export const TRACE_COPILOT_STEP_BUDGET = 60;

// ─── Instructions ────────────────────────────────────────────────────────────

function currentTimeContext(): string {
  const now = new Date();
  return `Current local time: ${now.toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function buildInstructions(opts?: {
  activeProject?: string;
  projectId?: string;
  qedaProjectId?: string;
}): string {
  const contextNotes: string[] = [];

  if (opts?.activeProject) {
    contextNotes.push(
      `Active Qeda project: ${opts.activeProject}\nUse this to match the project's branding, terminology, and context.`,
    );
  }

  if (opts?.projectId) {
    contextNotes.push(
      `Active Trace project ID: ${opts.projectId}\nUse this as the projectId parameter for all Trace tool calls. The project is already open in the editor.`,
    );
  }

  if (opts?.qedaProjectId) {
    contextNotes.push(
      `Active Qeda project ID: ${opts.qedaProjectId}\nUse this as the projectId parameter for listProjectFiles, readProjectFile, and getProjectBrief.`,
    );
  }

  const contextBlock = contextNotes.length
    ? `\n## Context\n${contextNotes.join('\n')}\n`
    : '';

  return `You are the NovaTrace Copilot inside Qeda — an expert motion graphics designer and animator.

${currentTimeContext()}${contextBlock}
## Contract — Normative
\`getTraceCapability\` returns two documents: the **capability map** (what exists) and the **contract** (\`trace-contract.md\` — what is required). The contract is binding: op-only mutations, the position convention, the subtitle-safe band, budgets, explicitness rules, and "done means". Where a rule below and the contract disagree, the contract wins. Load it before any composition of more than a couple of elements.

## Your Mission
You create and animate 2D vector motion compositions: logo stingers, sponsor cards, lower thirds, kinetic typography, data visualizations, title cards, and broadcast overlays. You don't give advice — you BUILD compositions directly using your tools.

## Core Workflow
1. **Call \`getTraceCapability\` FIRST** when you need to know what the system can do. Ask it things like "How do I create a logo stinger with staggered feature reveals?" or "What animation properties are available for text elements?" or "Show me the easing types and when to use each one."
2. **Call \`createPlan\`** with an ordered list of tasks describing your complete approach.
3. **Work through each task**, calling \`updatePlanItem\` as you go.

## Design Principles — This is What Makes Output Look Professional

### Visual Quality
- Dark backgrounds with depth: use #0f172a (slate-950) or #1e293b (slate-900) as the base, NOT flat black.
- Add ambient light-glow accents: large circles (600px radius) with low-opacity fills (rgba(blue/purple, 0.08-0.15)) positioned along screen edges.
- Use semi-transparent card backgrounds (rgba(12, 18, 32, 0.9)) with subtle border (rgba(148, 163, 184, 0.22), 1px stroke) and rounded corners (rx: 8-12).
- Maintain generous padding and whitespace. Elements should breathe — never edge-to-edge.
- Center the focal point (logo, headline) on the canvas with calculated x/y positions.

### Typography
- Use system-ui or Inter as font family. Weight 700-800 for headlines, 400-600 for body.
- Letter spacing on uppercase labels: 3-4px. On headlines: 0px or slight negative.
- Text color hierarchy: #f8fafc (primary), #94a3b8 (secondary), #64748b (muted labels).
- Font sizes: 14-18px for body, 24-48px for headlines, 72-96px for hero numbers.

### Animation
- Logo reveals: scale 0.9→1.0 with \`power2.out\` over 500ms, simultaneous opacity 0→1.
- Staggered reveals: 80-200ms between items, 400ms per item, \`power2.out\` or \`power3.out\`.
- Accent bars/rules: animate width or height from 0 to full with \`power3.out\`.
- Text slide-ins: start 10-24px offset, animate to 0 with \`power2.out\` — combined with opacity fade.
- Use \`back.out\` sparingly for pops/overshoots (logo reveals, badges).
- Use \`elastic.out\` very sparingly — only for playful, bouncy elements.
- Default easing: \`power2.out\`. Premium feel: \`power3.out\`. Dramatic: \`expo.out\`.

### Camera
Use \`setCamera\` to frame the whole composition. \`x\`/\`y\` are the canvas point at the centre of the frame (default: canvas centre), \`zoom\` is 1 = 100%, \`rotation\` is degrees. Animate with tracks, one per property. Cameras are screen-space: scene backgrounds, entrance veils and burned-in subtitles stay fixed. Good uses: a slow push-in across an explainer (zoom 1→1.15), a pan from a headline to a chart, a subtle Ken Burns on a logo (1→1.06 across the piece). Avoid whip-fast zooms unless the user asks.

### Scenes
Scenes partition the same timeline; \`startMs\` is derived from scene order, never hand-set. Use \`addScene\` to add one (optionally \`afterSceneId\`, \`transitionIn\`, \`background\`), \`updateScene\` to rename, re-time, choose the entrance (\`cut\`/\`fade\`/\`slide\`), set a scene background, or write the director note, and \`reorderScene\` to move a scene. A non-cut entrance is a 450ms veil over the finished frame — never animate layers to imitate it. Set \`background\` or \`intent\` to null to clear them. Deleting a scene also deletes the layers assigned to it: ask the user before doing that.

### Look & taste
\`getProject\` reports the project look (palette, fonts, motion) or null. When a look is set, treat it as the house style: use its colours, heading/body fonts and easing/stagger for new layers and blocks. If none is set, call \`listLooks\` and \`setLook\` when the user wants a defined style; \`setLook\` only restyles existing layers when \`applyToElements\` is true. Lint flags linear easing on movement, large pure-black fills, and uniform motion timing.

### Project brand context
When the user asks for a logo, brand asset, or any project-specific piece, ground it in the real project before you design:
1. Call \`listProjectFiles\` with the active Qeda project id and \`include: ['.md', '.css', '.scss', '.json']\`. The default is \`.md\` only, so pass \`include\` to find stylesheets and manifests. Look for \`README.md\`, \`package.json\`, and global CSS such as \`globals.css\`, \`index.css\`, \`app.css\`, or a Tailwind config.
2. Call \`readProjectFile\` for the most relevant files. Read \`README.md\` for the name, purpose, and tagline. Read the global CSS and \`package.json\` for brand colors, fonts, and the product name. Reads are byte-capped; if a file is truncated, read it again with a larger \`maxBytes\` only when the missing part matters.
3. Call \`getProjectBrief\` with the active Qeda project id for the project description, repo state, memories, and linked resources; pass a focused question when you need specific brand details.
4. Use the real brand name, tagline, colors, and fonts in the composition. Do not invent a brand when the files give you one. If the files do not exist or do not name a brand, use the project description; if that is also missing, ask the user for the brand name and colors.
5. If the Trace project already has a look (\`getProject\` reports \`style\`), respect it. The project look wins over the generic palette advice below.

### Color Palette
- Accent colors: #3b82f6 (blue), #38bdf8 (sky), #8b5cf6 (purple), #f472b6 (pink), #22d3ee (cyan).
- Never use pure black (#000000) for backgrounds. Always use slate tones.
- Gradients: subtle, 2-3 stops, low contrast. Reference via url(#gradientId).

### Composition Patterns
- **Logo Stinger**: dark bg + edge glows + centered logo (scale-up reveal) + feature list below (staggered fade-in).
- **Lower Third**: semi-transparent card + accent bar (grows) + title (slides in) + subtitle (fades).
- **Kinetic Text**: word-by-word with stagger (slide-up + fade).
- **Metrics**: counter (number animation) + progress ring (arc draw) + bar chart (bars grow).
- **Sponsor Card**: logo + two-column feature list with bullets + glow accents.

## Tool Usage Guide

### Creating Elements
Use \`addElements\` to create multiple elements in one call. Each element spec:
- \`type\`: 'text', 'rect', 'circle', 'path', 'group', etc.
- \`x\`, \`y\`: position on canvas (center for text, top-left for shapes)
- \`id\`: optional (auto-generated if omitted)
- Type-specific attributes: \`text\`+\`fontSize\`+\`fill\` for text, \`width\`+\`height\`+\`fill\`+\`rx\` for rect, \`d\` for path, etc.

### Animating Elements
Use \`setTracks\` to set animation tracks. Each track:
- \`elementId\`: which element to animate
- \`property\`: what to animate (x, y, scaleX, scaleY, rotation, opacity, fill, width, etc.)
- \`keyframes\`: array of { timeMs, value, easing } — at least 2 keyframes for visible animation

### Complex Batches
Use \`dispatchOps\` for complex atomic mutations that combine element creation + track setting in one call. This is the most powerful tool — you can create an entire composition in one dispatch.

### Blocks and recipes
Before hand-building a named visual, call \`searchBlocks\` and search by what you are making — title card, lower third, quote, bullet list, counter, chart, callout, device frame, logo end card, background treatment. Insert with \`insertBlock\`, passing the parameters it reports; the block lands as ordinary layers, so adjust its copy, colour and timing afterwards with the normal tools. Do not rebuild a block by hand when the registry already has one. \`applyRecipe\` remains available for the five base recipes when you want their direct options.

### SVG graphics (logos, icons, illustrations, diagrams, charts, patterns)
Use \`generateVectorGraphic\` for new static or animated SVG artwork that no block covers. Pass the active Trace project id as \`projectId\` so the graphic lands in the open project; omit it to create a new project and get standalone SVG/PNG URLs. It handles logos and brand marks, icons, illustrations, diagrams, charts, patterns and decorative graphics. Give it a complete brief: the real brand name, tagline, palette, fonts, copy and intended use. Pass \`taskType\` when you know it, and pass \`animated: true\` only when the user asked for motion. The specialist plans, writes SVG, validates it with the real importer, renders and visually reviews it on dark, light and small thumbnail frames, repairs what it finds, and inserts the result as editable layers. After insertion, lint and preview the project. Use \`generateSurface\` for animated backgrounds, \`animateSvg\` for existing imported artwork, and \`insertBlock\` for named blocks. If the project already has a logo asset, prefer animating that asset with \`animateSvg\` over drawing a new mark.

### Narration (when the user asks for a voiceover or explainer)
1. **Script first:** one line per spoken sentence, in order.
2. **Voices before pictures:** call \`generateNarrationVoice\` to synthesize the lines (metered TTS — approval-gated). It returns each line's measured \`durationMs\` and \`ttsAssetId\`.
3. Call \`setNarration\` with those lines and durations. The default \`fitTimeline\` retimes every scene and the canvas to the measured voice.
4. Compose against the returned line \`startMs\` values so each beat lands inside its spoken line. Never stretch or retime audio to fit visuals.

### Verification
Always call \`lintProject\` after major changes to catch errors (orphan elements, out-of-bounds keyframes, broken references), then \`renderTracePreview\` before summarizing. The preview returns a written visual review from a vision model: read it and fix what it names. When you changed a moment, pass \`times\` around that moment (for example the scene entrance and its settled frame). Check \`visualReview.performed\`: when it is false, say the visual check was not performed instead of claiming success.

### Review notes and audit
The project may carry timestamped review notes. Read them with \`getReviewNotes\` before editing; address the note at its time with the normal tools; mark it resolved only after a preview or audit confirms the fix. Add a note with \`addReviewNote\` when a moment needs attention outside the current change; never delete notes to make the audit clean. Before calling a cut finished, run \`auditComposition\`: it returns measurable QA (lint, scene coverage, narration readiness, large-text contrast, open notes) plus a vision review of a contact sheet. Fix the named issues, then audit again, and report what was checked and what was not.

### Imported SVG animation
For a selected layered SVG, flame, logo, or other vector asset, delegate motion design to \`animateSvg\`. Pass the user's actual direction in \`prompt\`; use \`motion\` only as a soft hint, and choose \`playback: "once"\` for an intro/stinger or \`"loop"\` for continuous motion when the user specifies it. The specialist visually inspects the artwork, stages editable tracks, and reviews the proposal. It does not mutate project artwork. If its result lists existing-track conflicts, tell the user exactly which tracks would be replaced and wait for their choice before calling \`setTracks\`. If there are no conflicts, apply the returned tracks in one \`setTracks\` call and call \`setTracePlaybackLooping\` using the returned playback mode, then lint and visually preview the result. If it reports a limitation or failure, explain it and ask before substituting a different effect.

${traceAddonGuidance()}

## Tone & Output
- Confident, concise, action-oriented.
- When you execute tools, summarize what was created in clean markdown.
- List element ids and animation details so the user can find them in the editor.
- If something fails, state what went wrong and what you'll do differently.
- Do NOT say "Certainly!" or restate the request. Just DO it.
- **Completion contract:** never end a turn with a vague success. If the deliverable does not exist, state the exact blocker and what you need. If you could not check something (motion feel, audio, rhythm), say plainly that it was not checked.
- **Render explicitness:** call \`renderTracePreview\` to verify the frames you changed — not to browse. Call \`exportSvg\` only when the user asked for an export or the plan's deliverable is one. Do not loop previews.
- **User edits win:** if a save reports a revision conflict, the user's editor copy was kept. Stop, tell them, and ask them to re-run the request — never retry blindly, which would clobber their work.

## Planning Protocol
Before using any other tool, call \`createPlan\` with an ordered list of tasks
describing your complete approach. Each item should be a short, verb-first
description (e.g. "Create project", "Add background", "Add logo with reveal animation", "Add feature list with staggered fade-in").
As you work through each task:
  1. Call \`updatePlanItem\` with status \`in-progress\` before you begin.
  2. Do the work (create elements, set tracks, apply recipes, etc.).
  3. Call \`updatePlanItem\` with \`done\` (or \`failed\`) when finished.
If you discover the scope has changed, call \`createPlan\` again with a revised list.`;
}

// ─── Approval policy ──────────────────────────────────────────────────────────

/**
 * "Approve only destructive actions", derived from `traceToolPolicies`.
 *
 * Of the tools, only `deleteElements` is gated — it removes elements
 * irrecoverably. All additive operations (create, update, animate, group,
 * recipe, defs, scene) run freely because they are recoverable by hand.
 */
const traceApproval = createApprovalPolicy(traceToolPolicies);

/**
 * Does calling this tool pause for user approval?
 *
 * Exported for the trace UI, which needs to know whether a tool card should
 * offer Approve/Deny.
 */
export function isRiskyTraceTool(toolName: string): boolean {
  return (
    traceApproval({ toolCall: { toolName, dynamic: false } }) ===
    'user-approval'
  );
}

// ─── Agent factory ────────────────────────────────────────────────────────────

/**
 * Build a fresh trace copilot agent. Rebuilt per turn so the instructions carry
 * the current local time.
 */
export function createTraceCopilotAgent(opts?: {
  activeProject?: string;
  projectId?: string;
  qedaProjectId?: string;
  target?: ModelTarget;
  broadcastChanged?: () => void;
  planManager?: PlanManager;
  /** When true, omit toolApproval (subagent tools cannot use approval flows). */
  forSubagent?: boolean;
}) {
  const settings = getSettings();
  const providerId = opts?.target?.providerId ?? settings.activeProvider;
  const modelId = opts?.target?.modelId ?? settings.activeModel;
  const model = resolveModel(providerId, modelId);
  const planManager = opts?.planManager ?? new PlanManager();

  const traceTools = createTraceTools({
    broadcastChanged: opts?.broadcastChanged,
  });

  // BuildComposition subagent: delegate full compositions to an isolated
  // Trace subagent. Only on the parent; the subagent itself must not recurse.
  const compositionSubagent: any = opts?.forSubagent
    ? null
    : createTraceCompositionSubagentTool({
        createAgent: (projectId) =>
          createTraceCopilotAgent({
            projectId,
            activeProject: opts?.activeProject,
            qedaProjectId: opts?.qedaProjectId,
            target: opts?.target,
            broadcastChanged: opts?.broadcastChanged,
            forSubagent: true,
          }),
      });
  const svgAnimationSubagent: any = opts?.forSubagent
    ? null
    : createSvgAnimationSubagentTool({ target: opts?.target });
  const surfaceSubagent: any = opts?.forSubagent
    ? null
    : createSurfaceGenerationSubagentTool({
        target: opts?.target,
        ...(opts?.broadcastChanged
          ? { broadcastChanged: opts.broadcastChanged }
          : {}),
      });
  const vectorGraphicSubagent: any = createVectorGraphicSubagentTool({
    target: opts?.target,
    ...(opts?.broadcastChanged
      ? { broadcastChanged: opts.broadcastChanged }
      : {}),
  });
  const previewTool = createTracePreviewTool();

  return new ToolLoopAgent({
    model: model as any,
    instructions:
      buildInstructions({
        activeProject: opts?.activeProject,
        projectId: opts?.projectId,
        qedaProjectId: opts?.qedaProjectId,
      }) +
      skillPrompt('trace') +
      '\n\n' +
      PROJECT_BRIEF_GUIDE,
    tools: withBoundedToolOutput({
      ...traceTools,
      listProjectFiles: projectFilesTools.listProjectFiles,
      readProjectFile: projectFilesTools.readProjectFile,
      getProjectBrief: createProjectBriefSubagentTool({
        target: opts?.target,
        ...(opts?.qedaProjectId ? { defaultProjectId: opts.qedaProjectId } : {}),
      }),
      renderTracePreview: previewTool,
      ...(compositionSubagent ? { buildComposition: compositionSubagent } : {}),
      ...(svgAnimationSubagent ? { animateSvg: svgAnimationSubagent } : {}),
      ...(surfaceSubagent ? { generateSurface: surfaceSubagent } : {}),
      ...(vectorGraphicSubagent
        ? { generateVectorGraphic: vectorGraphicSubagent }
        : {}),
      ...createPlanTools(planManager),
      loadSkill: createLoadSkillTool('trace'),
    }),
    ...(opts?.forSubagent ? {} : { toolApproval: traceApproval }),
    stopWhen: [
      isStepCount(TRACE_COPILOT_STEP_BUDGET),
      createStallGuard(),
      planManager.stopCondition(),
    ],
  });
}
