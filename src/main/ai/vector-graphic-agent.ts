/**
 * main/ai/vector-graphic-agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Trace Vector Graphics Specialist — the generative half of SVG artwork.
 *
 * Designs logos, icons, illustrations, diagrams, charts, patterns and
 * decorative graphics as editable Trace layers. It plans before drawing, emits
 * static SVG plus optional tracks, validates the SVG with the real importer,
 * renders the graphic at real sizes and backgrounds, gets a vision review, and
 * repairs what the review names before the copilot inserts it.
 *
 * The specialist never writes to the project directly. It stages a proposal;
 * the copilot subagent tool applies the validated proposal through
 * `insertFragment` because additive composition is recoverable and undoable.
 */

import { ToolLoopAgent, isStepCount, tool } from 'ai';
import { z } from 'zod';
import sharp from 'sharp';
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';

import {
  VECTOR_GRAPHIC_LIMITS,
  VECTOR_GRAPHIC_TASK_TYPES,
  compileVectorGraphicProposal,
  vectorGraphicProposalProject,
  type VectorGraphicGenerationProposal,
  type VectorGraphicProposalCandidate,
  type VectorGraphicRequest,
  type VectorGraphicTaskType,
} from '../../lib/trace/vector-graphics/generation';
import type { SvgAnimationProperty } from '../../lib/trace/animation-plan';
import { staticSvgMarkup } from '../../lib/trace/serialize/svg-markup';
import { applyOps } from '../../lib/trace/ops';
import { illustrationUrl } from '../../lib/illustration-media';
import { createBlankTraceProject } from '../../lib/trace/defaults';
import { getTraceProjectStore } from '../trace/service.js';
import { reviewCompositionFrames } from '../trace/vision-review.js';
import type { ModelTarget } from './fallback.js';
import { getSettings } from './settings.js';
import { resolveModel } from './provider.js';
import { createStallGuard } from './loop-guards.js';
import { withBoundedToolOutput } from './tool-output-guard.js';

const ANIMATABLE_PROPERTIES = [
  'x',
  'y',
  'scaleX',
  'scaleY',
  'rotation',
  'opacity',
  'fillOpacity',
  'fill',
  'stroke',
  'strokeWidth',
  'strokeDashoffset',
  'strokeDasharray',
  'd',
  'width',
  'height',
  'rx',
] as const satisfies readonly SvgAnimationProperty[];

const TASK_RULES: Record<VectorGraphicTaskType, string> = {
  logo: [
    'Act as a senior identity designer. Find one clear idea and one ownable twist.',
    'Start in one ink (black on white), then add colour if the brief needs it.',
    'Use simple geometry: circles, arcs, exact angles, consistent stroke weights, real holes.',
    'Avoid category clichés and universal UI glyphs (play, refresh, gear, pin, chevrons, hamburger).',
    'Prefer a filled silhouette over thin outlines. Keep ink coverage strong enough to survive 16 px.',
    'No live <text> in the final mark. Build letterforms as paths, or use simple shapes. If live text is unavoidable, state the font fallback.',
    'Test the mark at 16–32 px. Remove any detail that disappears.',
  ].join(' '),
  icon: [
    'Draw one symbol on a consistent grid (for example 24 or 64 units).',
    'Use a filled mass and one stroke-weight family. Aim for roughly 20% ink coverage at small size.',
    'Keep contours clean and junctions tidy. No gradients or filters unless the brief asks for them.',
    'Test at 16, 24 and 32 px.',
  ].join(' '),
  illustration: [
    'Plan a scene before drawing: canvas, focal point, depth layers (back to front), palette, named objects, acceptance criteria.',
    'Build in passes: composition → structure → geometry → style.',
    'Use one light direction. Separate layers by value, not only by hue.',
    'Put detail in the focal area; keep the rest calm. Avoid clutter and generic clip-art.',
    'All artwork must be vector. Do not use raster images.',
  ].join(' '),
  diagram: [
    'Plan the layout and measure text before placing nodes.',
    'Route connectors after node positions are fixed. Avoid crossing connectors and overlapping labels.',
    'Use consistent shapes and colours for categories. Clarity beats decoration.',
  ].join(' '),
  chart: [
    'Map the data honestly. Label axes, values and units.',
    'Keep scale and proportions truthful. Do not distort for decoration.',
    'Use clear hierarchy and contrast. Keep the chart readable at the target size.',
  ].join(' '),
  pattern: [
    'Design a seamless tile and test the repeat.',
    'Keep contrast and scale balanced; avoid visual noise.',
    'Use simple shapes and repetition. Make the tile edge match itself.',
  ].join(' '),
  decoration: [
    'Keep one clear focal shape and generous negative space.',
    'Respect the canvas edges. Avoid clutter.',
    'Use the project palette and keep the graphic subordinate to content.',
  ].join(' '),
};

const TASK_REVIEW_FOCUS: Record<VectorGraphicTaskType, string> = {
  logo:
    'This is a logo or brand mark. Check: one clear idea, silhouette recognition, balance, proportion, visual weight and ink coverage, negative space and counters, 16 px legibility (judge the thumbnail), clean junctions, distinctiveness from category clichés and UI glyphs, and brand fit. Judge the mark itself, not the background difference.',
  icon:
    'This is an icon. Check: reads as its subject at the thumbnail size, filled mass, consistent stroke weight, clean junctions, roughly 20% ink coverage, and no muddy details that vanish at small size.',
  illustration:
    'This is an illustration or scene. Check: recognisable subject, clear focal point, depth layers separated by value, one light direction, detail economy, composition hierarchy, and no broken or empty areas.',
  diagram:
    'This is a diagram. Check: readable labels, correct layout, no crossing connectors, no overlap, clear hierarchy, and consistent shapes or colours for categories.',
  chart:
    'This is a chart or data graphic. Check: labels, units, readable values, honest scale, clear hierarchy, and no misleading or decorative distortion of the data.',
  pattern:
    'This is a pattern or texture. Check: balanced repeat, contrast, clean tiling, no visual noise, and appropriate scale.',
  decoration:
    'This is a decorative graphic. Check: clear focal shape, generous negative space, edge safety, palette fit, and no clutter that fights the content.',
};

export const VECTOR_GRAPHIC_GUIDE = `## Vector graphics
For a new logo, icon, illustration, diagram, chart, pattern or decorative SVG graphic, call \`generateVectorGraphic\` with a complete brief: brand name, copy, palette and intended use. It creates editable Trace layers and saves SVG and PNG asset URLs. Pass \`projectId\` only to insert into an existing Trace project; omit it to create a new project. For a standalone logo, icon, pattern or social graphic, pass a square canvas (for example \`width: 1024, height: 1024\`). Pass \`animated: true\` only when motion is requested. Use the returned SVG/PNG URLs, or open Trace to edit the layers.`;

const proposalSchema = z.object({
  summary: z.string().min(1).max(200).describe('One short sentence describing the graphic.'),
  taskType: z
    .enum(VECTOR_GRAPHIC_TASK_TYPES)
    .optional()
    .describe(
      'Classify the graphic: logo, icon, illustration, diagram, chart, pattern or decoration. Pass this when the task type was not given or when the brief belongs to another type.',
    ),
  svg: z
    .string()
    .min(40)
    .max(VECTOR_GRAPHIC_LIMITS.maxSvgBytes)
    .describe(
      'Static SVG artwork with the exact canvas viewBox. No SMIL, CSS animation, raster images, clip paths, masks or foreignObject.',
    ),
  tracks: z
    .array(
      z.object({
        elementId: z.string().min(1).max(120),
        property: z.enum(ANIMATABLE_PROPERTIES),
        keyframes: z
          .array(
            z.object({
              timeMs: z.number().int().min(0).max(60_000),
              value: z.union([z.number(), z.string()]),
              easing: z.string().min(1).max(60).default('ease-in-out'),
            }),
          )
          .min(2)
          .max(VECTOR_GRAPHIC_LIMITS.maxKeyframesPerTrack),
      }),
    )
    .max(VECTOR_GRAPHIC_LIMITS.maxTracks)
    .default([])
    .describe(
      'Optional editable tracks. Element ids must match id attributes in the SVG. Continuous properties must start and end on the same value when loop is true. Omit for static graphics.',
    ),
  warnings: z.array(z.string().max(240)).max(5).optional(),
});

/**
 * Main-process XML parser. The SVG importer is shared with the renderer, where
 * the native DOMParser is available; Electron main has no DOM.
 */
const mainProcessDomParser = {
  parseFromString: (text: string, mimeType: string) =>
    new XmlDomParser().parseFromString(text, mimeType),
};

function effectivePalette(request: VectorGraphicRequest) {
  const stylePalette = request.style?.palette ?? {};
  return {
    base: request.palette?.base ?? stylePalette.background ?? '#0f172a',
    deep: request.palette?.deep ?? '#020617',
    accent: request.palette?.accent ?? stylePalette.accent ?? '#38bdf8',
    secondary:
      request.palette?.secondary ??
      stylePalette.accentAlt ??
      '#8b5cf6',
    text: request.palette?.text ?? stylePalette.text ?? '#f8fafc',
  };
}

async function renderWithBackground(
  svg: string,
  maxEdge: number,
  background: string,
): Promise<Buffer> {
  const png = await sharp(Buffer.from(svg))
    .resize({ width: maxEdge, height: maxEdge, fit: 'inside' })
    .png()
    .toBuffer();
  return sharp(png).flatten({ background }).png().toBuffer();
}

function broadcastTraceChangedDefault(): void {
  try {
    // Lazy require so tests and headless runs without a window do not fail.
    const { BrowserWindow } = require('electron');
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('trace:changed');
    }
  } catch {
    // No window is listening; the project is saved regardless.
  }
}

function buildInstructions(
  width: number,
  height: number,
  durationMs: number,
  animated: boolean,
  loop: boolean,
  prompt: string,
  palette: {
    base: string;
    deep: string;
    accent: string;
    secondary: string;
    text: string;
  },
): string {
  const taskRules = VECTOR_GRAPHIC_TASK_TYPES.map(
    (type) => `- ${type}: ${TASK_RULES[type]}`,
  ).join('\n');

  return `You are NovaTrace's Vector Graphics Specialist. You design SVG graphics — logos, icons, illustrations, diagrams, charts, patterns, and decorative visuals — that become ordinary, editable Trace layers.

## Workflow
1. Call \`inspectBrief\` first.
2. Decide the task type. If the brief belongs to a type different from the one supplied, say so and pass \`taskType\` to \`proposeGraphic\`.
3. Plan before drawing. For a logo or icon, write a short construction card: mark type, the one idea, the grid unit, canvas, named parts, radii and angles, cuts, and the small-size risk. For an illustration or scene, write a scene plan: canvas, focal point, depth layers, palette, named objects, and acceptance criteria. For a diagram or chart, plan the data, labels, layout, and acceptance criteria before writing geometry.
4. Draw in passes: composition → structure → geometry → style. Do not add detail before the silhouette and hierarchy work.
5. Call \`proposeGraphic\` with static SVG plus optional tracks. This is the only way to stage work.
6. Call \`reviewRenderedGraphic\` after a successful proposal. Fix the first concrete failure it names, then propose again. At most 2–3 repair rounds.
7. Finish only after the review passes or you report the remaining risk plainly.

## Output contract
- Root: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">. Use the exact canvas viewBox; do not rely on the importer to scale it.
- Allowed elements: g, path, rect, circle, ellipse, line, polygon, polyline, text. No <image>, <script>, SMIL (<animate>, <animateTransform>, <set>), CSS @keyframes, clip-path, mask, marker, foreignObject or external references.
- Put gradients and filters in <defs> and reference them with fill="url(#id)" or filter="url(#id)". Use presentation attributes on each element; CSS class/id selectors are not applied on import.
- Give every animated layer a short, unique, stable id. Tracks target those exact ids.
- Keep the SVG under ${VECTOR_GRAPHIC_LIMITS.maxSvgBytes} bytes and under ${VECTOR_GRAPHIC_LIMITS.maxElements} elements.
- Let the background stay transparent unless the brief asks for a backdrop. Do not paint a full-frame rect by habit.
- Use a limited palette from the project look/palette. Avoid pure black; use the deep palette colour. Avoid default clip-art.
- Text: use live <text> only for labels and copy. For final logo or icon marks prefer geometry or paths, because font availability varies. If you use live text, state the assumed font family.
- Animated graphics: allowed track properties are ${ANIMATABLE_PROPERTIES.join(', ')}. Use 2–${VECTOR_GRAPHIC_LIMITS.maxKeyframesPerTrack} keyframes per track, with times inside 0–${durationMs} ms. ${animated ? (loop ? 'This graphic must loop seamlessly: every continuous track must start and end on the same value; rotation may finish a full 360° turn.' : 'This graphic is animated one-shot; tracks may end on a different value.') : 'This request is for a static graphic: omit tracks.'}
- Static graphics: omit tracks and fill the canvas frames with the full artwork, not an empty margin, unless the composition needs space.

## Type rules
${taskRules}

## Review and repair
The review renders the graphic on dark and light backgrounds and at a 128 px thumbnail. Judge the actual pixels and name the concrete fix. Fix the largest visible defect first: wrong concept or silhouette, broken geometry, illegible small size, then colour and detail. Never add detail to hide a structural problem. Do not claim a visual check that did not run.

## Design direction
- Brief: ${prompt}
- Palette: base ${palette.base}, deep ${palette.deep}, accent ${palette.accent}, secondary ${palette.secondary}, text ${palette.text}.
`;
}

export interface VectorGraphicAgentHooks {
  onStaged?: (proposal: VectorGraphicGenerationProposal) => void;
}

export function createVectorGraphicAgent(
  request: VectorGraphicRequest,
  target?: ModelTarget,
  hooks: VectorGraphicAgentHooks = {},
) {
  if ((request.prompt?.length ?? 0) > 1600) {
    throw new Error('Graphic briefs must be 1600 characters or fewer.');
  }
  const settings = getSettings();
  const model = resolveModel(
    target?.providerId ?? settings.activeProvider,
    target?.modelId ?? settings.activeModel,
  );
  const width = Math.max(16, Math.round(request.width));
  const height = Math.max(16, Math.round(request.height));
  const durationMs = Math.max(1, Math.round(request.durationMs));
  const animated = request.animated === true;
  const loop = request.loop === true;
  const palette = effectivePalette(request);

  let proposal: VectorGraphicGenerationProposal | null = null;
  let visualReview: VectorGraphicGenerationProposal['visualReview'];

  const inspectBrief = tool({
    description:
      'Read the graphic brief, canvas, duration, palette, look tokens, limits and type rules. Call this first so the plan and geometry match the project.',
    inputSchema: z.object({}),
    execute: async () => ({
      brief: request.prompt,
      taskType: request.taskType ?? null,
      projectName: request.projectName ?? null,
      canvas: { width, height, durationMs, fps: request.fps },
      animated,
      loop,
      palette,
      look: request.style ?? null,
      limits: VECTOR_GRAPHIC_LIMITS,
      typeRules: TASK_RULES,
      supportedElements: [
        'g',
        'path',
        'rect',
        'circle',
        'ellipse',
        'line',
        'polygon',
        'polyline',
        'text',
      ],
      supportedDefs: [
        'linearGradient',
        'radialGradient',
        'filter (feGaussianBlur, feTurbulence, feColorMatrix, feOffset, feComposite, feMerge, feFlood, feBlend, feMorphology, feDropShadow, …)',
      ],
    }),
  });

  const proposeGraphic = tool({
    description:
      'Stage a generated vector graphic. It parses and validates the SVG with the real Trace importer, attaches the optional tracks through the ops engine, checks budgets and lints the result. It stores a proposal only; it never writes to the project. If validation fails, the error names the exact problem: repair the SVG or tracks and call again.',
    inputSchema: proposalSchema,
    execute: async (candidate) => {
      const compiled = compileVectorGraphicProposal(
        { ...request, width, height, durationMs, loop },
        candidate as VectorGraphicProposalCandidate,
        { domParser: mainProcessDomParser, measureWithDom: false },
      );
      proposal = compiled;
      visualReview = undefined;
      hooks.onStaged?.(compiled);
      return {
        staged: true,
        taskType: compiled.taskType,
        summary: compiled.summary,
        elementCount: Object.keys(compiled.fragment.elements).length,
        trackCount: compiled.tracks.length,
        warningCount: compiled.warnings.length,
        warnings: compiled.warnings.slice(0, 8),
        hint: 'Call reviewRenderedGraphic to inspect real frames before finishing.',
      };
    },
  });

  const reviewRenderedGraphic = tool({
    description:
      'Render the staged graphic on dark and light backgrounds and at a 128 px thumbnail, then ask a vision-capable model to review composition, craft, small-size legibility and brief alignment. Use after proposeGraphic and before finishing.',
    inputSchema: z.object({}),
    execute: async (_input, { abortSignal }) => {
      if (!proposal) {
        return { reviewed: false, error: 'Stage a graphic with proposeGraphic first.' };
      }
      const staged = proposal;
      const previewProject = vectorGraphicProposalProject(staged);
      const sampleTimes =
        staged.tracks.length > 0
          ? [
              0,
              Math.round(staged.durationMs * 0.38),
              Math.round(staged.durationMs * 0.72),
            ]
          : [0];
      try {
        const frames: Array<{
          timeMs: number;
          label: string;
          png: Buffer;
        }> = [];

        for (const timeMs of sampleTimes) {
          const svg = staticSvgMarkup(previewProject, timeMs, {
            size: true,
            scenePresentation: false,
            camera: false,
          });
          frames.push({
            timeMs,
            label: `${timeMs} ms · full frame on dark`,
            png: await renderWithBackground(svg, 1024, '#0f172a'),
          });
          if (sampleTimes.length === 1) {
            frames.push({
              timeMs,
              label: `${timeMs} ms · full frame on light`,
              png: await renderWithBackground(svg, 1024, '#f8fafc'),
            });
          }
        }

        if (sampleTimes.length > 1) {
          const lightTime = staged.previewTimeMs;
          const lightSvg = staticSvgMarkup(previewProject, lightTime, {
            size: true,
            scenePresentation: false,
            camera: false,
          });
          frames.push({
            timeMs: lightTime,
            label: `${lightTime} ms · full frame on light`,
            png: await renderWithBackground(lightSvg, 1024, '#f8fafc'),
          });
        }

        const smallTime =
          staged.tracks.length > 0 ? staged.previewTimeMs : 0;
        const smallSvg = staticSvgMarkup(previewProject, smallTime, {
          size: true,
          scenePresentation: false,
          camera: false,
        });
        frames.push({
          timeMs: smallTime,
          label: '128 px thumbnail on dark',
          png: await renderWithBackground(smallSvg, 128, '#0f172a'),
        });

        const review = await reviewCompositionFrames({
          projectName: staged.summary,
          canvas: { width: staged.width, height: staged.height },
          frames,
          focus: `${TASK_REVIEW_FOCUS[staged.taskType]} Common checks: no broken render, clear focal point, readable at the target size, coherent palette, no clipping. Return 2–5 short, actionable bullet points, each naming the frame and the concrete fix. If it looks correct, say so plainly.`,
          abortSignal,
        });
        visualReview = review;
        if (proposal === staged) {
          proposal = { ...staged, visualReview };
        }
        return {
          reviewed: review.performed,
          model: review.model,
          notes: review.notes,
          sampleTimes,
          frameCount: frames.length,
          ...(review.performed
            ? {}
            : { visualModelUnavailable: true, svgFramesRendered: true }),
        };
      } catch (cause) {
        if (abortSignal?.aborted) throw cause;
        visualReview = {
          performed: false,
          notes:
            cause instanceof Error
              ? cause.message.slice(0, 400)
              : String(cause).slice(0, 400),
        };
        if (proposal === staged) {
          proposal = { ...staged, visualReview };
        }
        return {
          reviewed: false,
          visualModelUnavailable: true,
          reason: visualReview.notes,
          svgFramesRendered: true,
        };
      }
    },
  });

  const instructions =
    buildInstructions(
      width,
      height,
      durationMs,
      animated,
      loop,
      request.prompt,
      palette,
    ) +
    (request.style
      ? `\n- Project look: ${JSON.stringify(request.style)}\n`
      : '');

  const agent = new ToolLoopAgent({
    model: model as any,
    instructions,
    tools: withBoundedToolOutput({ inspectBrief, proposeGraphic, reviewRenderedGraphic }),
    stopWhen: [isStepCount(40), createStallGuard()],
  });

  return {
    agent,
    getProposal: () => {
      if (!proposal) return null;
      const merged = visualReview ? { ...proposal, visualReview } : proposal;
      return merged;
    },
  };
}

export async function runVectorGraphicAgent(
  request: VectorGraphicRequest,
  abortSignal?: AbortSignal,
  target?: ModelTarget,
): Promise<VectorGraphicGenerationProposal> {
  const { agent, getProposal } = createVectorGraphicAgent(request, target);
  const result = await agent.generate({
    prompt: `Design and validate an SVG graphic for this brief: ${request.prompt}`,
    abortSignal,
  });
  const proposal = getProposal();
  if (!proposal) {
    throw new Error(
      result.text ||
        'The Vector Graphics Specialist finished without a valid proposal. Try a more specific brief.',
    );
  }
  return proposal;
}

/**
 * Copilot subagent: generate a vector graphic and insert the validated fragment
 * into the active scene. Additive composition is undoable, so no approval step.
 */
export function createVectorGraphicSubagentTool(
  opts: {
    target?: ModelTarget;
    broadcastChanged?: () => void;
  } = {},
) {
  return tool({
    description:
      'Generate a new SVG graphic — logo, icon, illustration, diagram, chart, pattern or decoration — from a brief, saves SVG and PNG asset URLs, and inserts it into an existing Trace project (or creates a new one) as editable layers. The specialist plans, writes SVG (plus optional animation tracks), validates with the real importer, renders and visually reviews it on dark, light and small thumbnail frames, repairs what it finds, and only then applies it. Use for new vector artwork; use generateSurface for animated backgrounds and animateSvg for existing artwork.',
    inputSchema: z.object({
      projectId: z
        .string()
        .min(1)
        .optional()
        .describe(
          'Existing Trace project id (not a Qeda project id). Omit to create a new Trace project for the graphic.',
        ),
      prompt: z
        .string()
        .min(1)
        .max(1600)
        .describe(
          'The graphic brief in the user’s words, including brand name, copy, style direction and any required colours or fonts.',
        ),
      taskType: z
        .enum(VECTOR_GRAPHIC_TASK_TYPES)
        .optional()
        .describe(
          'Optional type: logo, icon, illustration, diagram, chart, pattern or decoration. Omit to let the specialist classify.',
        ),
      animated: z
        .boolean()
        .optional()
        .describe('True when the graphic should include editable animation tracks. Default false.'),
      loop: z
        .boolean()
        .optional()
        .describe('For animated graphics, keep the motion seamless. Default true when animated.'),
      placement: z
        .enum(['front', 'back'])
        .optional()
        .describe('Insert at the front (default) or back of the active scene.'),
      sceneId: z
        .string()
        .optional()
        .describe('Target scene; defaults to the active scene.'),
      palette: z
        .object({
          base: z.string().optional(),
          deep: z.string().optional(),
          accent: z.string().optional(),
          secondary: z.string().optional(),
          text: z.string().optional(),
        })
        .optional(),
      width: z
        .number()
        .int()
        .min(16)
        .max(4096)
        .optional()
        .describe(
          'Canvas width when creating a new Trace project (default 1920). Ignored when projectId is given.',
        ),
      height: z
        .number()
        .int()
        .min(16)
        .max(4096)
        .optional()
        .describe(
          'Canvas height when creating a new Trace project (default 1080). Ignored when projectId is given.',
        ),
      durationMs: z
        .number()
        .int()
        .min(1)
        .max(600_000)
        .optional()
        .describe(
          'Duration when creating a new Trace project (default 6000 ms). Ignored when projectId is given.',
        ),
      fps: z
        .number()
        .int()
        .min(1)
        .max(240)
        .optional()
        .describe(
          'Frame rate when creating a new Trace project (default 60). Ignored when projectId is given.',
        ),
    }),
    execute: async (
      {
        projectId,
        prompt,
        taskType,
        animated,
        loop,
        placement,
        sceneId,
        palette,
        width,
        height,
        durationMs,
        fps,
      },
      { abortSignal },
    ) => {
      try {
        const store = getTraceProjectStore();
        let opened: Awaited<ReturnType<typeof store.openProject>> | null = null;
        if (projectId) {
          try {
            opened = await store.openProject(projectId);
          } catch (cause) {
            return {
              success: false,
              error: `Trace project "${projectId}" could not be opened. Omit projectId to create a new project. ${cause instanceof Error ? cause.message : String(cause)}`,
            };
          }
        }
        const blankProject = createBlankTraceProject(undefined, {
          width: width ?? 1920,
          height: height ?? 1080,
          durationMs: durationMs ?? 6000,
          fps: fps ?? 60,
        });
        const canvas = opened?.project ?? blankProject;
        const request: VectorGraphicRequest = {
          width: canvas.width,
          height: canvas.height,
          durationMs: canvas.durationMs,
          fps: canvas.fps,
          ...(opened ? { projectName: opened.project.name } : {}),
          prompt,
          ...(taskType ? { taskType } : {}),
          animated: animated === true,
          loop: loop ?? animated === true,
          ...(canvas.style ? { style: canvas.style } : {}),
          ...(palette ? { palette } : {}),
        };
        const proposal = await runVectorGraphicAgent(
          request,
          abortSignal,
          opts.target,
        );

        let targetProject = opened?.project ?? null;
        let revision = opened?.revision;
        let createdProject = false;
        if (!targetProject) {
          const name = proposal.summary.trim().slice(0, 80) || 'Vector graphic';
          const project = createBlankTraceProject(name, {
            width: request.width,
            height: request.height,
            durationMs: request.durationMs,
            fps: request.fps,
            ...(request.style ? { style: request.style } : {}),
          });
          const created = await store.createProject({ name, project });
          const createdOpened = await store.openProject(created.id);
          targetProject = createdOpened.project;
          revision = createdOpened.revision;
          createdProject = true;
        }

        const activeScene =
          sceneId ??
          targetProject.storyboard?.activeSceneId ??
          targetProject.storyboard?.scenes[0]?.id ??
          null;
        const suffix = `vector-${Date.now().toString(36).slice(-6)}-${Math.random().toString(36).slice(2, 6)}`;
        const result = applyOps(targetProject, [
          {
            type: 'insertFragment',
            fragment: proposal.fragment,
            sceneId: activeScene,
            position: placement ?? 'front',
            suffix,
          },
        ]);
        if (!result.ok) {
          return {
            success: false,
            error:
              result.diagnostics
                .filter((entry) => entry.severity === 'error')
                .map((entry) => entry.message)
                .join('; ') || 'Vector graphic insertion failed.',
          };
        }
        const targetId = targetProject.id;
        await store.saveProject(
          targetId,
          result.project,
          revision !== undefined ? { expectedRevision: revision } : undefined,
        );
        (opts.broadcastChanged ?? broadcastTraceChangedDefault)();

        // Save standalone SVG/PNG assets so other copilots and documents can
        // use the graphic without opening Trace.
        let asset: { url: string; svgUrl: string } | { error: string };
        try {
          const previewProject = vectorGraphicProposalProject(proposal);
          const svg = staticSvgMarkup(previewProject, proposal.previewTimeMs, {
            size: true,
            scenePresentation: false,
            camera: false,
          });
          const hash = createHash('sha256').update(svg).digest('hex').slice(0, 16);
          const baseName = `vec_${hash}`;
          const dir = path.join(app.getPath('userData'), 'illustrations');
          await mkdir(dir, { recursive: true });
          await writeFile(path.join(dir, `${baseName}.svg`), svg, 'utf8');
          const png = await sharp(Buffer.from(svg))
            .resize({
              width: proposal.width,
              height: proposal.height,
              fit: 'inside',
            })
            .png()
            .toBuffer();
          await writeFile(path.join(dir, `${baseName}.png`), png);
          asset = {
            url: illustrationUrl(`${baseName}.png`),
            svgUrl: illustrationUrl(`${baseName}.svg`),
          };
        } catch (cause) {
          asset = {
            error: cause instanceof Error ? cause.message : String(cause),
          };
        }

        const assetFields =
          'url' in asset
            ? {
                url: asset.url,
                svgUrl: asset.svgUrl,
                width: proposal.width,
                height: proposal.height,
              }
            : { assetError: asset.error };

        return {
          success: true,
          summary: proposal.summary,
          taskType: proposal.taskType,
          traceProjectId: targetId,
          createdProject,
          rootElementId: result.diff.added[0] ?? null,
          addedLayerCount: result.diff.added.length,
          elementCount: Object.keys(proposal.fragment.elements).length,
          trackCount: proposal.tracks.length,
          warningCount: proposal.warnings.length,
          warnings: proposal.warnings.slice(0, 8),
          visualReview: proposal.visualReview ?? {
            performed: false,
            notes: 'Visual review was not completed.',
          },
          insertedAt: placement ?? 'front',
          ...assetFields,
          hint: createdProject
            ? 'Saved as a new Trace project and as SVG/PNG assets. Open Trace to edit the layers, or use the URLs in chat, documents or Studio.'
            : 'Inserted as editable layers and saved as SVG/PNG assets. Adjust colours, tracks and timing with the normal Trace tools.',
        };
      } catch (cause) {
        return {
          success: false,
          error: cause instanceof Error ? cause.message : String(cause),
        };
      }
    },
  });
}
