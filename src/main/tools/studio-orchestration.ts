/**
 * tools/studio-orchestration.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Showcase Copilot orchestration tools — the glue between Studio scenes,
 * native Trace/Motion authoring projects, and pinned program placements.
 *
 * Trace and Motion stay the editable source projects. Placement packages a
 * chosen source revision into a take-level snapshot library entry and creates
 * a clip that references that exact `{ programId, programVersion }`; source
 * edits never silently change an existing Showcase placement.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { tool } from 'ai';
import { z } from 'zod';
import {
  addClip,
  materializeProjectTracks,
} from '../../lib/studio/editing/index.js';
import {
  cloneStudioScene,
  createStudioSceneFromTemplate,
  getActiveStudioScene,
  getStudioScenes as readStudioScenes,
  projectStudioScene,
  reorderStudioScenes as reorderStudioScenesPure,
  resolveStudioSequence,
  updateStudioScene,
} from '../../lib/studio/scenes.js';
import type {
  MotionProgramSnapshot,
  StudioScene,
  StudioTake,
  StudioTrack,
  TraceProgramSnapshot,
} from '../../lib/studio/types.js';
import type { TraceProjectStore } from '../trace/trace-project-store.js';
import type { MotionProjectStore } from '../motion/project-store.js';
import type { MotionDocument } from '../../lib/motion/types.js';
import { createBlankMotionDocument } from '../../lib/motion/defaults.js';
import {
  applyMotionCommand,
  mintMotionApprovalToken,
  type MotionApplyResult,
} from '../../lib/motion/plan.js';
import { diffMotionDocuments } from '../../lib/motion/diff.js';
import { bundleTraceProjectMedia } from '../trace/showcase-package.js';
import { packageMotionProjectForShowcase } from '../motion/showcase-package.js';
import {
  createTraceProgramClipPayload,
  createTraceProgramSnapshot,
  traceProgramExternalMediaReferences,
} from '../../lib/studio/primitives/trace/render.js';
import {
  createMotionProgramClipPayload,
  createMotionProgramSnapshot,
  motionProgramSnapshotDurationMs,
} from '../../lib/studio/primitives/motion/render.js';
import { createTraceTools } from './trace.js';
import { createMotionTools, type MotionToolContext } from './motion.js';
import { getTraceProjectStore } from '../trace/service.js';
import { getMotionProjectStore } from '../motion/service.js';

type TraceStorePort = Pick<
  TraceProjectStore,
  'openProject' | 'saveProject' | 'createProject' | 'listProjects'
>;

type MotionStorePort = Pick<
  MotionProjectStore,
  | 'motionDirectory'
  | 'openProject'
  | 'saveProject'
  | 'createProject'
  | 'getProjectDirectory'
  | 'listProjects'
>;

export interface StudioOrchestrationToolContext {
  resolveTake: (takeId?: string) => StudioTake | null;
  persist: (take: StudioTake) => StudioTake;
  notify: () => void;
  traceStore?: TraceStorePort;
  motionStore?: MotionStorePort;
}

const takeIdSchema = z
  .string()
  .optional()
  .describe('Take/project id (defaults to the active take)');

function clipCount(tracks: readonly StudioTrack[] | undefined): number {
  return (tracks ?? []).reduce((sum, track) => sum + track.clips.length, 0);
}

function sceneSummary(scene: StudioScene) {
  return {
    id: scene.id,
    name: scene.name,
    durationMs: scene.durationMs,
    trackCount: scene.tracks?.length ?? 0,
    clipCount: clipCount(scene.tracks),
  };
}

function sequenceSummary(take: StudioTake) {
  const scenes = readStudioScenes(take);
  const sequence = resolveStudioSequence(take);
  const names = new Map(scenes.map((scene) => [scene.id, scene.name]));
  return {
    activeSceneId: getActiveStudioScene(take).id,
    scenes: scenes.map((scene, index) => ({
      index,
      ...sceneSummary(scene),
    })),
    sequence: {
      durationMs: sequence.durationMs,
      items: sequence.items.map((item) => ({
        id: item.id,
        sceneId: item.sceneId,
        name: names.get(item.sceneId) ?? item.sceneId,
        startMs: item.startMs,
        durationMs: item.durationMs,
        transitionIn: item.transitionIn,
        transitionOut: item.transitionOut,
      })),
    },
  };
}

/** Materialize scenes so scene-level edits always persist a scene array. */
function scenesWithCurrentContent(take: StudioTake): StudioTake {
  const active = getActiveStudioScene(take);
  if (take.scenes && take.scenes.length > 0) {
    return updateStudioScene(take, active.id, {
      tracks: take.tracks,
      cuts: take.cuts,
      zooms: take.zooms,
      captions: take.captions,
      effects: take.effects,
      overlays: take.overlays,
    });
  }
  return {
    ...take,
    scenes: readStudioScenes(take),
    activeSceneId: active.id,
  };
}

function projectActiveScene(
  take: StudioTake,
  sceneId: string,
  scene: StudioScene,
): StudioTake {
  const next: StudioTake = { ...take };
  next.activeSceneId = sceneId;
  return projectStudioScene(next, scene);
}

function resolvePlacementTarget(
  take: StudioTake,
  sceneId?: string,
): { base: StudioTake; sceneId: string; error?: string } {
  const scenes = readStudioScenes(take);
  const target = sceneId
    ? scenes.find((scene) => scene.id === sceneId)
    : getActiveStudioScene(take);
  if (!target) {
    return {
      base: take,
      sceneId: sceneId ?? '',
      error: `Scene ${sceneId} not found. Call getStudioScenes to list scene ids.`,
    };
  }
  const base = take.scenes && take.scenes.length > 0
    ? projectActiveScene(take, target.id, target)
    : take;
  return { base, sceneId: target.id };
}

function summarizeMotionDocument(document: MotionDocument) {
  return {
    id: document.meta.id,
    name: document.meta.name,
    revision: document.revision,
    width: document.meta.output.width,
    height: document.meta.output.height,
    fps: document.meta.output.fps,
    durationSec: document.timeline.duration,
    sceneCount: document.scenes.length,
    activeSceneId: document.activeSceneId,
    nodeCount: document.scene.nodes.length,
    assetCount: document.assets.length,
  };
}

export function createStudioOrchestrationTools(
  ctx: StudioOrchestrationToolContext,
) {
  const traceStore = (): TraceStorePort =>
    ctx.traceStore ?? getTraceProjectStore();
  const motionStore = (): MotionStorePort =>
    ctx.motionStore ?? getMotionProjectStore();

  const resolveTake = (takeId?: string) => {
    const take = ctx.resolveTake(takeId);
    if (!take) {
      return {
        take: null,
        error: `Take ${takeId || '(active)'} not found. Record or open a Studio project first.`,
      } as const;
    }
    return { take, error: null } as const;
  };

  // ── Scene / storyboard tools ──────────────────────────────────────────────

  const getStudioScenes = tool({
    description:
      'Inspect the Showcase storyboard: scene order, scene durations, active scene, and the master sequence timings/transitions. Call this before creating or placing into scenes.',
    inputSchema: z.object({ takeId: takeIdSchema }),
    execute: async ({ takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      return { success: true, takeId: take.id, ...sequenceSummary(take) };
    },
  });

  const addStudioScene = tool({
    description:
      'Add a Showcase scene (blank/intro/outro/comparison template, or a duplicate of the active scene). The new scene becomes active by default so subsequent clip placements land in it. Scene durations and sequence start times are derived from scene order.',
    inputSchema: z.object({
      name: z.string().min(1).describe('Scene name'),
      templateId: z
        .enum(['blank', 'intro', 'outro', 'comparison'])
        .optional()
        .describe('Starter template; ignored when duplicateCurrent is true'),
      duplicateCurrent: z
        .boolean()
        .optional()
        .describe('Clone the active scene and its content'),
      activate: z
        .boolean()
        .optional()
        .describe('Select the new scene for subsequent edits. Default true.'),
      takeId: takeIdSchema,
    }),
    execute: async ({
      name,
      templateId,
      duplicateCurrent,
      activate = true,
      takeId,
    }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const base = scenesWithCurrentContent(take);
      const scenes = base.scenes ?? [];
      const current =
        scenes.find((scene) => scene.id === base.activeSceneId) ?? scenes[0];
      const scene = duplicateCurrent && current
        ? cloneStudioScene(current, name)
        : createStudioSceneFromTemplate(templateId ?? 'blank', name);
      const nextScenes = [...scenes, scene];
      const next = activate
        ? projectActiveScene({ ...base, scenes: nextScenes }, scene.id, scene)
        : { ...base, scenes: nextScenes };
      const saved = ctx.persist(next);
      ctx.notify();
      return {
        success: true,
        takeId: saved.id,
        sceneId: scene.id,
        added: sceneSummary(scene),
        ...sequenceSummary(saved),
      };
    },
  });

  const renameStudioScene = tool({
    description: 'Rename one Showcase scene.',
    inputSchema: z.object({
      sceneId: z.string().describe('Scene id from getStudioScenes'),
      name: z.string().min(1).describe('New scene name'),
      takeId: takeIdSchema,
    }),
    execute: async ({ sceneId, name, takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const trimmed = name.trim();
      if (!trimmed) return { success: false, error: 'Scene name cannot be empty.' };
      const base = scenesWithCurrentContent(take);
      const scenes = base.scenes ?? [];
      if (!scenes.some((scene) => scene.id === sceneId)) {
        return { success: false, error: `Scene ${sceneId} not found.` };
      }
      const nextScenes = scenes.map((scene) =>
        scene.id === sceneId ? { ...scene, name: trimmed } : scene,
      );
      const saved = ctx.persist({ ...base, scenes: nextScenes });
      ctx.notify();
      return {
        success: true,
        takeId: saved.id,
        sceneId,
        name: trimmed,
        ...sequenceSummary(saved),
      };
    },
  });

  const reorderStudioScenes = tool({
    description:
      'Move a Showcase scene from one zero-based index to another. Scene array order is the implicit story order; transitions and timings stay derived from the scenes.',
    inputSchema: z.object({
      fromIndex: z.number().int().min(0).describe('Current zero-based index'),
      toIndex: z.number().int().min(0).describe('Destination zero-based index'),
      takeId: takeIdSchema,
    }),
    execute: async ({ fromIndex, toIndex, takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const base = scenesWithCurrentContent(take);
      const scenes = base.scenes ?? [];
      if (
        fromIndex >= scenes.length ||
        toIndex >= scenes.length
      ) {
        return {
          success: false,
          error: `Scene index out of range (${scenes.length} scene${scenes.length === 1 ? '' : 's'}).`,
        };
      }
      if (fromIndex === toIndex) {
        return {
          success: true,
          takeId: take.id,
          ...sequenceSummary(base),
        };
      }
      const next = reorderStudioScenesPure(base, fromIndex, toIndex);
      const saved = ctx.persist(next);
      ctx.notify();
      return {
        success: true,
        takeId: saved.id,
        ...sequenceSummary(saved),
      };
    },
  });

  const selectStudioScene = tool({
    description:
      'Select the active Showcase scene. Subsequent timeline and program-placement edits target this scene unless another sceneId is passed.',
    inputSchema: z.object({
      sceneId: z.string().describe('Scene id from getStudioScenes'),
      takeId: takeIdSchema,
    }),
    execute: async ({ sceneId, takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const base = scenesWithCurrentContent(take);
      const scenes = base.scenes ?? [];
      const target = scenes.find((scene) => scene.id === sceneId);
      if (!target) {
        return { success: false, error: `Scene ${sceneId} not found.` };
      }
      const next = projectActiveScene(base, target.id, target);
      const saved = ctx.persist(next);
      ctx.notify();
      return {
        success: true,
        takeId: saved.id,
        ...sequenceSummary(saved),
      };
    },
  });

  const setStudioSceneTransition = tool({
    description:
      'Set the incoming transition of a non-first Showcase scene on the master sequence (cut, crossfade or dip). Start times stay derived from scene durations and transition overlap; use selectStudioScene for editing a scene.',
    inputSchema: z.object({
      sceneId: z.string().describe('Target scene id (not the first scene)'),
      type: z.enum(['cut', 'crossfade', 'dip']).describe('Transition type'),
      durationMs: z
        .number()
        .min(0)
        .max(5000)
        .optional()
        .describe('Transition length (default 400ms; cut is always 0)'),
      color: z.string().optional().describe('Backdrop colour for dip'),
      takeId: takeIdSchema,
    }),
    execute: async ({ sceneId, type, durationMs, color, takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const base = scenesWithCurrentContent(take);
      const resolved = resolveStudioSequence(base);
      const items = resolved.items.map((item) => ({ ...item }));
      const index = items.findIndex((item) => item.sceneId === sceneId);
      if (index < 0) {
        return { success: false, error: `Scene ${sceneId} is not on the sequence.` };
      }
      if (index === 0) {
        return {
          success: false,
          error: 'The first scene has no incoming transition.',
        };
      }
      const previous = items[index - 1];
      const target = items[index];
      const oldTransition = target.transitionIn;
      const oldOverlap =
        oldTransition && oldTransition.type !== 'cut'
          ? Math.max(0, oldTransition.durationMs)
          : 0;
      const requested =
        type === 'cut' ? 0 : Math.max(0, Math.round(durationMs ?? 400));
      const oldEffective = Math.min(
        oldOverlap,
        previous.durationMs,
        target.durationMs,
      );
      const newEffective = Math.min(
        requested,
        previous.durationMs,
        target.durationMs,
      );
      const nextStart =
        index === 0
          ? 0
          : Math.max(0, previous.startMs + previous.durationMs - newEffective);
      const delta = nextStart - target.startMs;
      const { transitionIn: _old, ...rest } = target;
      const updatedTarget = {
        ...rest,
        startMs: nextStart,
        ...(type === 'cut'
          ? {}
          : {
              transitionIn: {
                type,
                durationMs: newEffective,
                ...(type === 'dip' && color ? { color } : {}),
              },
            }),
      };
      items[index] = updatedTarget;
      for (let cursor = index + 1; cursor < items.length; cursor += 1) {
        items[cursor] = {
          ...items[cursor],
          startMs: Math.max(0, items[cursor].startMs + delta),
        };
      }
      const saved = ctx.persist({ ...base, sequence: { items } });
      ctx.notify();
      return {
        success: true,
        takeId: saved.id,
        sceneId,
        transition: updatedTarget.transitionIn ?? { type: 'cut', durationMs: 0 },
        startMs: updatedTarget.startMs,
        ...sequenceSummary(saved),
      };
    },
  });

  // ── Native source project discovery ───────────────────────────────────────

  const listTraceProjects = tool({
    description:
      'List saved Trace projects that can be reused or updated as Showcase programs.',
    inputSchema: z.object({}),
    execute: async () => {
      try {
        const projects = traceStore()
          .listProjects(false)
          .map((project) => ({
            id: project.id,
            name: project.name,
            width: project.width,
            height: project.height,
            durationMs: project.durationMs,
            fps: project.fps,
            elementCount: project.elementCount,
            sceneCount: project.sceneCount,
            revision: project.revision,
            updatedAt: project.updatedAt,
          }));
        return { success: true, projects, count: projects.length };
      } catch (error) {
        return {
          success: false,
          projects: [],
          count: 0,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  const listMotionProjects = tool({
    description:
      'List saved Motion projects that can be reused or updated as Showcase programs.',
    inputSchema: z.object({}),
    execute: async () => {
      try {
        const projects = motionStore()
          .listProjects()
          .map((project) => ({
            id: project.id,
            name: project.name,
            sceneCount: project.sceneCount,
            durationSec: project.duration,
            width: project.width,
            height: project.height,
            fps: project.fps,
            updatedAt: project.updatedAt,
            missing: project.missing,
          }));
        return { success: true, projects, count: projects.length };
      } catch (error) {
        return {
          success: false,
          projects: [],
          count: 0,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  // ── Curated Trace authoring tools, scoped by explicit projectId ───────────

  const composedTraceTools = createTraceTools({ store: ctx.traceStore });
  const traceTools = {
    traceCreateProject: composedTraceTools.createProject,
    traceGetProject: composedTraceTools.getProject,
    traceApplyRecipe: composedTraceTools.applyRecipe,
    traceAddElements: composedTraceTools.addElements,
    traceUpdateElements: composedTraceTools.updateElements,
    traceSetTracks: composedTraceTools.setTracks,
    traceSetCanvas: composedTraceTools.setCanvas,
    traceAddScene: composedTraceTools.addScene,
    traceUpdateScene: composedTraceTools.updateScene,
    traceReorderScene: composedTraceTools.reorderScene,
    traceSearchBlocks: composedTraceTools.searchBlocks,
    traceInsertBlock: composedTraceTools.insertBlock,
    traceLintProject: composedTraceTools.lintProject,
  };

  // ── Motion authoring tools with a persistent source-project scope ─────────

  let motionScope: { projectId: string; document: MotionDocument } | null =
    null;

  const requireMotionScope = () => {
    if (!motionScope) {
      throw new Error(
        'No Motion source project selected. Call selectMotionProject or createMotionProject first.',
      );
    }
    return motionScope;
  };

  const applyMotionPlan = async (
    plan: Parameters<NonNullable<MotionToolContext['applyAsync']>>[0],
  ): Promise<MotionApplyResult> => {
      const scope = motionScope;
      if (!scope) {
        const empty = createBlankMotionDocument({ name: 'Motion' });
        return {
          document: empty,
          revision: empty.revision,
          applied: 0,
          diff: diffMotionDocuments(empty, empty),
          warnings: [
            {
              code: 'APPLY_ERROR',
              message:
                'No Motion source project selected. Call selectMotionProject or createMotionProject first.',
            },
          ],
        };
      }
      try {
        const token = mintMotionApprovalToken(plan);
        const applied = applyMotionCommand(scope.document, plan, {
          now: new Date().toISOString(),
          approvalToken: token,
          confirmedDestructive: true,
        });
        await motionStore().saveProject(scope.projectId, applied.document, {
          expectedRevision: scope.document.revision,
        });
        motionScope = { projectId: scope.projectId, document: applied.document };
        return applied;
      } catch (error) {
        return {
          document: scope.document,
          revision: scope.document.revision,
          applied: 0,
          diff: diffMotionDocuments(scope.document, scope.document),
          warnings: [
            {
              code: 'APPLY_ERROR',
              message: error instanceof Error ? error.message : String(error),
            },
          ],
        };
      }
  };

  const motionContext: MotionToolContext = {
    getDocument: () => requireMotionScope().document,
    apply: () => {
      throw new Error(
        'Use applyAsync for Showcase orchestration Motion authoring.',
      );
    },
    applyAsync: applyMotionPlan,
  };

  const composedMotionTools = createMotionTools(motionContext);

  const createMotionProject = tool({
    description:
      'Create a new editable Motion source project and make it the active Motion authoring target. Subsequent motion.* tools save each successful operation back to this project and keep its revision fresh.',
    inputSchema: z.object({
      name: z.string().min(1).describe('Project name'),
      width: z.number().int().min(64).max(8192).optional(),
      height: z.number().int().min(64).max(8192).optional(),
      fps: z.number().min(1).max(120).optional(),
      durationSec: z.number().min(0.1).max(3600).optional(),
    }),
    execute: async ({ name, width, height, fps, durationSec }) => {
      try {
        const store = motionStore();
        const document = createBlankMotionDocument({
          name,
          ...(width !== undefined ? { width } : {}),
          ...(height !== undefined ? { height } : {}),
          ...(fps !== undefined ? { fps } : {}),
          ...(durationSec !== undefined ? { duration: durationSec } : {}),
        });
        const created = await store.createProject({ name, document });
        const opened = await store.openProject(created.id);
        motionScope = { projectId: created.id, document: opened.document };
        return {
          success: true,
          projectId: created.id,
          path: opened.path,
          revision: opened.document.revision,
          project: summarizeMotionDocument(opened.document),
          warnings: opened.warnings,
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  const selectMotionProject = tool({
    description:
      'Select an existing saved Motion project as the active Motion authoring target for subsequent motion.* tools.',
    inputSchema: z.object({
      projectId: z.string().min(1).describe('Motion project id from listMotionProjects'),
    }),
    execute: async ({ projectId }) => {
      try {
        const store = motionStore();
        const opened = await store.openProject(projectId);
        motionScope = { projectId, document: opened.document };
        return {
          success: true,
          projectId,
          path: opened.path,
          revision: opened.document.revision,
          project: summarizeMotionDocument(opened.document),
          warnings: opened.warnings,
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  const getMotionProject = tool({
    description:
      'Inspect the selected Motion authoring project, or a specific Motion project when projectId is passed.',
    inputSchema: z.object({
      projectId: z.string().optional().describe('Motion project id to inspect'),
    }),
    execute: async ({ projectId }) => {
      try {
        if (projectId) {
          const opened = await motionStore().openProject(projectId);
          return {
            success: true,
            projectId,
            selected: motionScope?.projectId === projectId,
            project: summarizeMotionDocument(opened.document),
            warnings: opened.warnings,
          };
        }
        if (!motionScope) {
          return {
            success: false,
            error:
              'No Motion source project selected. Call selectMotionProject, createMotionProject or pass projectId.',
          };
        }
        return {
          success: true,
          projectId: motionScope.projectId,
          selected: true,
          project: summarizeMotionDocument(motionScope.document),
          warnings: [],
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  // ── Packaging, pinning & placement ────────────────────────────────────────

  const placeTraceProgram = tool({
    description:
      'Package the current revision of a saved Trace project, pin that exact version into the Showcase take library (once), and place it as a primitive clip on the active or named scene overlays lane. Reports unresolved external image media. Re-running after later source edits creates a new pinned version without changing existing placements.',
    inputSchema: z.object({
      projectId: z.string().min(1).describe('Saved Trace project id'),
      sceneId: z
        .string()
        .optional()
        .describe('Target scene id (defaults to the active scene)'),
      startMs: z
        .number()
        .min(0)
        .optional()
        .describe('Placement start within the scene in ms (default 0)'),
      name: z.string().optional().describe('Optional clip label'),
      takeId: takeIdSchema,
    }),
    execute: async ({ projectId, sceneId, startMs = 0, name, takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const target = resolvePlacementTarget(take, sceneId);
      if (target.error) return { success: false, error: target.error };

      let opened: Awaited<ReturnType<TraceStorePort['openProject']>>;
      let packaged: Awaited<ReturnType<typeof bundleTraceProjectMedia>>;
      try {
        opened = await traceStore().openProject(projectId, { repair: true });
        packaged = await bundleTraceProjectMedia(opened.project, opened.path);
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
      const snapshot: TraceProgramSnapshot = createTraceProgramSnapshot(
        packaged.project,
        opened.revision,
      );
      const unresolvedMedia =
        packaged.unresolvedMedia.length > 0
          ? packaged.unresolvedMedia
          : traceProgramExternalMediaReferences(snapshot.project);

      const existing = target.base.tracePrograms ?? [];
      const hasPinned = existing.some(
        (program) =>
          program.id === snapshot.id && program.version === snapshot.version,
      );
      const tracePrograms = hasPinned ? existing : [...existing, snapshot];
      const durationMs = Math.max(
        100,
        Math.round(opened.project.durationMs) || 100,
      );
      const placed = addClip(
        materializeProjectTracks({ ...target.base, tracePrograms }),
        {
          trackType: 'overlays',
          clip: {
            itemType: 'primitive',
            name: name ?? `${packaged.project.name} · Trace`,
            startMs: Math.max(0, Math.round(startMs)),
            durationMs,
            sourceInMs: 0,
            sourceDurationMs: durationMs,
            color: '#0ea5e9',
            payload: {
              primitive: createTraceProgramClipPayload(snapshot),
            },
          },
        },
      );
      if (placed.error || !placed.clip) {
        return {
          success: false,
          error: placed.error ?? 'Could not place the Trace program clip.',
        };
      }
      const saved = ctx.persist(placed.take);
      ctx.notify();
      const warnings = unresolvedMedia.map(
        (source) => `Unresolved Trace image media: ${source}`,
      );
      return {
        success: true,
        takeId: saved.id,
        sourceProjectId: projectId,
        sourceRevision: opened.revision,
        sourceName: packaged.project.name,
        programId: snapshot.id,
        programVersion: snapshot.version,
        pinnedNewSnapshot: !hasPinned,
        sceneId: target.sceneId,
        activeSceneId: getActiveStudioScene(saved).id,
        clipId: placed.clip.id,
        trackId: placed.clip.trackId,
        placementStartMs: placed.clip.startMs,
        durationMs: placed.clip.durationMs,
        bundledMediaCount: packaged.bundledMediaCount,
        unresolvedMedia,
        warnings,
      };
    },
  });

  const placeMotionProgram = tool({
    description:
      'Package the current revision of a saved Motion project (including its assets), pin that exact version into the Showcase take library (once), and place it as a primitive clip on the active or named scene overlays lane. Reports unresolved Motion assets. Re-running after later source edits creates a new pinned version without changing existing placements.',
    inputSchema: z.object({
      projectId: z.string().min(1).describe('Saved Motion project id'),
      sceneId: z
        .string()
        .optional()
        .describe('Target scene id (defaults to the active scene)'),
      startMs: z
        .number()
        .min(0)
        .optional()
        .describe('Placement start within the scene in ms (default 0)'),
      name: z.string().optional().describe('Optional clip label'),
      takeId: takeIdSchema,
    }),
    execute: async ({ projectId, sceneId, startMs = 0, name, takeId }) => {
      const { take, error } = resolveTake(takeId);
      if (!take) return { success: false, error };
      const target = resolvePlacementTarget(take, sceneId);
      if (target.error) return { success: false, error: target.error };

      let packaged: Awaited<
        ReturnType<typeof packageMotionProjectForShowcase>
      >;
      try {
        packaged = await packageMotionProjectForShowcase(
          motionStore(),
          projectId,
        );
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
      const snapshot: MotionProgramSnapshot = createMotionProgramSnapshot(
        packaged.document,
        packaged.revision,
        { unresolvedAssets: packaged.unresolvedAssets },
      );
      const existing = target.base.motionPrograms ?? [];
      const hasPinned = existing.some(
        (program) =>
          program.id === snapshot.id && program.version === snapshot.version,
      );
      const motionPrograms = hasPinned ? existing : [...existing, snapshot];
      const durationMs = Math.max(100, motionProgramSnapshotDurationMs(snapshot));
      const placed = addClip(
        materializeProjectTracks({ ...target.base, motionPrograms }),
        {
          trackType: 'overlays',
          clip: {
            itemType: 'primitive',
            name: name ?? `${packaged.document.meta.name} · Motion`,
            startMs: Math.max(0, Math.round(startMs)),
            durationMs,
            sourceInMs: 0,
            sourceDurationMs: durationMs,
            color: '#a855f7',
            payload: {
              primitive: createMotionProgramClipPayload(snapshot),
            },
          },
        },
      );
      if (placed.error || !placed.clip) {
        return {
          success: false,
          error: placed.error ?? 'Could not place the Motion program clip.',
        };
      }
      const saved = ctx.persist(placed.take);
      ctx.notify();
      const unresolvedAssets = packaged.unresolvedAssets;
      const warnings = unresolvedAssets.map(
        (assetName) => `Unresolved Motion asset: ${assetName}`,
      );
      return {
        success: true,
        takeId: saved.id,
        sourceProjectId: projectId,
        sourceRevision: packaged.revision,
        sourceStorageId: packaged.storageId,
        sourceName: packaged.document.meta.name,
        programId: snapshot.id,
        programVersion: snapshot.version,
        pinnedNewSnapshot: !hasPinned,
        sceneId: target.sceneId,
        activeSceneId: getActiveStudioScene(saved).id,
        clipId: placed.clip.id,
        trackId: placed.clip.trackId,
        placementStartMs: placed.clip.startMs,
        durationMs: placed.clip.durationMs,
        bundledAssetCount: packaged.bundledAssetCount,
        unresolvedAssets,
        warnings,
      };
    },
  });

  return {
    // Scenes & storyboard
    getStudioScenes,
    addStudioScene,
    renameStudioScene,
    reorderStudioScenes,
    selectStudioScene,
    setStudioSceneTransition,
    // Native project discovery
    listTraceProjects,
    listMotionProjects,
    // Trace authoring
    ...traceTools,
    // Motion authoring
    createMotionProject,
    selectMotionProject,
    getMotionProject,
    ...composedMotionTools,
    // Packaging & placement
    placeTraceProgram,
    placeMotionProgram,
  };
}
