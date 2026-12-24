import { getMotionHost } from '../host';
/**
 * main/tools/blender.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Blender tools for the Model Builder.
 *
 *  - `blender.asset.generate`: the default entry point. With a `part` (LLM-
 *    authored mesh-building bpy code) it runs the deterministic harness with
 *    tiered validation (static gate → run → report → GLB structural gate) and
 *    registers + places the GLB via the existing ops pipeline. Without a
 *    `part` it falls back to the legacy fixed template (v1 compat).
 *  - `blender.asset.import`: places an *existing* GLB/GLTF file from disk —
 *    the bridge back from MCP live-session work into the Motion document.
 */

import { tool } from 'ai';
import { z } from 'zod';
import { stat } from 'node:fs/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { app } from '../runtime';
import type { MotionToolContext } from './motion';
import { planMotionCommand } from '../../lib/motion/engine-contract.js';
import { getSettings } from '../host';
import { runBlenderJob, runAuthoredBlenderJob, type BlenderReport } from '../blender/runner';
import { getMotionAssetStore } from '../motion/service';
import { blenderPreviewUrlForPath } from '../../lib/blender-preview.js';
import type { MotionAsset } from '../../lib/motion/types';
import { motionVector3Schema } from '../../lib/motion/nodes/definition';
import { mcpManager } from '../host';

const nodePlacementSchema = {
  name: z.string().min(1).max(80).optional().describe('Node name (defaults to brief).'),
  nodeId: z.string().min(1).describe('Node id for the placed model.gltf node.'),
  transform: z
    .object({
      position: motionVector3Schema.optional(),
      rotation: motionVector3Schema.optional(),
      scale: motionVector3Schema.optional(),
    })
    .optional(),
} as const;

/**
 * Build the ops that register a model asset and place it as `model.gltf`.
 *
 * `asset.add` takes the MotionAsset fields FLAT on the op
 * (`{ op: 'asset.add', id, name, kind, ... }`, per `MotionOpParams` in
 * lib/motion/ops.ts) — wrapping them in an `asset: {}` key leaves `id`
 * undefined and fails validation after the GLB was already generated.
 * Exported so the placement shape has a regression test.
 */
export function buildBlenderPlacementOps(args: {
  assetId: string;
  path: string;
  nodeName: string;
  nodeId: string;
  transform?: unknown;
  metadata: Record<string, unknown>;
  bytes?: number;
  mimeType?: string;
  hash?: string;
}) {
  return [
    {
      op: 'asset.add',
      id: args.assetId,
      name: args.nodeName,
      kind: 'model',
      mimeType: args.mimeType ?? 'model/gltf-binary',
      path: args.path,
      // Document schema (lib/motion/schema.ts) allows only '', 'builtin',
      // or a 64-char hex digest for asset hashes — free-form labels like
      // 'blender-headless' fail ASSET_HASH validation. Provenance lives
      // in `metadata` instead; '' means "not a bundled asset".
      hash: args.hash ?? '',
      byteSize: args.bytes ?? 0,
      createdAt: new Date().toISOString(),
      metadata: args.metadata,
    },
    {
      op: 'scene.node.add',
      nodeId: args.nodeId,
      type: 'model.gltf',
      name: args.nodeName,
      transform: args.transform,
      props: { assetId: args.assetId, castShadow: true, receiveShadow: true },
    },
  ] as never;
}

/**
 * Stage a generated/imported GLB into the project bundle via the standard
 * asset pipeline (stage → commit), returning the committed asset record
 * with a bundle-relative path and a real content hash.
 *
 * This is required for the model to actually render and survive save:
 * `asset.path` must be bundle-relative (`assets/<id>/source.glb`) per
 * lib/motion/schema.ts, and `qeda-media://` resolution only serves
 * bundle assets. Registering the raw absolute job path
 * (`userData/blender-jobs/<run>/output.glb`) fails ASSET_PATH_NOT_RELATIVE
 * validation and can never be resolved by the renderer.
 *
 * Returns null when staging is unavailable (no project id) or fails;
 * callers fall back to direct registration (ephemeral preview only).
 */
export async function stageModelIntoProject(
  projectId: string,
  sourcePath: string,
): Promise<MotionAsset | null> {
  try {
    const store = getMotionAssetStore();
    const staged = await store.stageAssets(projectId, [sourcePath]);
    if (!staged.items.length || staged.errors.length) return null;
    const committed = await store.commitAssets(projectId, [
      { importId: staged.items[0].importId, kind: 'model' },
    ]);
    if (!committed.assets.length || committed.errors.length) return null;
    return committed.assets[0];
  } catch {
    return null;
  }
}

/**
 * Tag a generated/imported model asset with its Model Builder package.
 *
 * The preview document is a viewer; `lib/builder/model-package.ts` reads this
 * metadata to build the grouped import batch. Without the tag a generated node
 * would be just another loose model in the scene.
 */
function withBuilderMetadata(
  context: MotionToolContext,
  metadata: Record<string, unknown>,
  collection: string,
): Record<string, unknown> {
  if (!context.builderPackage) return metadata;
  return {
    ...metadata,
    builderPackage: {
      packageId: context.builderPackage.packageId,
      name: context.builderPackage.name,
      mode: context.builderPackage.mode,
      collection,
      createdAt: new Date().toISOString(),
    },
  };
}

/** Shared asset+node placement through the ops pipeline (never throws). */
const placeAsset = (
  ctx: MotionToolContext,
  args: {
    path: string;
    nodeName: string;
    nodeId: string;
    transform?: unknown;
    metadata: Record<string, unknown>;
    bytes?: number;
    mimeType?: string;
    hash?: string;
    /** Pre-staged asset id (from stageModelIntoProject); generated when omitted. */
    assetId?: string;
  },
): {
  assetId: string;
  applied?: ReturnType<MotionToolContext['apply']>;
  error?: string;
} => {
  const assetId =
    args.assetId ?? `blender-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    const plan = planMotionCommand(
      ctx.getDocument(),
      buildBlenderPlacementOps({ ...args, assetId }),
      { now: new Date().toISOString() },
    );
    return { assetId, applied: ctx.apply(plan) };
  } catch (error) {
    return {
      assetId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/**
 * Build the ops for a turntable preview scene: the camera orbits the placed
 * asset in a full circle over `duration` seconds, on a looping timeline.
 *
 * The renderer always aims the camera at the origin (`lookAt(0,0,0)` in
 * applyMotionFrame), so an orbit is just position.x/z keyframes on a circle
 * — no per-frame camera math needed. 17 keys per axis (16 segments + the
 * closing key at 2π) keep angular velocity constant with linear easing and
 * land back on the start position, so the loop is seamless.
 *
 * Exported so the orbit shape has a regression test.
 */
export function buildTurntableOps(
  doc: import('../../lib/motion/types').MotionDocument,
  args: {
    nodeId?: string;
    duration?: number;
    radius?: number;
    height?: number;
    suffix?: string;
  } = {},
): {
  ops: import('../../lib/motion/ops').MotionOpRequest[];
  cameraId: string;
  clipId: string;
  orbitDuration: number;
  targetNodeId: string;
} {
  const target =
    args.nodeId != null
      ? doc.scene.nodes.find((node) => node.id === args.nodeId)
      : doc.scene.nodes.find((node) => node.type === 'model.gltf');
  if (!target) {
    throw new Error(
      args.nodeId != null
        ? `Node "${args.nodeId}" does not exist.`
        : 'No placed model.gltf node to orbit. Generate or import an asset first.',
    );
  }

  const suffix = args.suffix ?? `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const clipId = `turntable-clip-${suffix}`;
  const trackId = `turntable-track-${suffix}`;
  const placementId = `turntable-placement-${suffix}`;
  const channelXId = `turntable-chn-x-${suffix}`;
  const channelZId = `turntable-chn-z-${suffix}`;

  const radius = args.radius ?? 6;
  const height = args.height ?? 1.5;
  // On an already-animated timeline, orbit over the existing duration rather
  // than resizing the composition out from under the user's clips.
  const hasClips = doc.timeline.clips.length > 0;
  const orbitDuration = hasClips
    ? doc.timeline.duration
    : (args.duration ?? 6);

  const ops: import('../../lib/motion/ops').MotionOpRequest[] = [];

  if (!hasClips && Math.abs(doc.timeline.duration - orbitDuration) > 1e-9) {
    ops.push({ op: 'timeline.setDuration', duration: orbitDuration });
  }

  // Camera: reuse the scene camera when one exists, else create one. Either
  // way the rest pose is the orbit start ([0, height, radius], no rotation —
  // the frame binding lookAts the origin and applies rotation after).
  const existingCamera = doc.scene.nodes.find((node) =>
    node.type.startsWith('camera.'),
  );
  const cameraId = existingCamera?.id ?? `turntable-camera-${suffix}`;
  if (existingCamera) {
    ops.push({
      op: 'scene.node.update',
      nodeId: cameraId,
      transform: { position: [0, height, radius], rotation: [0, 0, 0] },
    });
  } else {
    ops.push({
      op: 'scene.node.add',
      nodeId: cameraId,
      type: 'camera.perspective',
      name: 'Turntable Camera',
      transform: { position: [0, height, radius], rotation: [0, 0, 0] },
      props: { fov: 32 },
    });
  }

  const hasLight = doc.scene.nodes.some((node) => node.type.startsWith('light.'));
  if (!hasLight) {
    ops.push({
      op: 'scene.node.add',
      nodeId: `turntable-light-${suffix}`,
      type: 'light.ambient',
      name: 'Turntable Light',
      props: { intensity: 1.2 },
    });
  }

  ops.push({ op: 'track.add', trackId, name: 'Turntable', targetId: cameraId });
  ops.push({
    op: 'clip.create',
    clipId,
    name: 'Camera orbit',
    duration: orbitDuration,
  });
  ops.push({
    op: 'channel.add',
    clipId,
    channelId: channelXId,
    targetId: cameraId,
    property: 'position.x',
  });
  ops.push({
    op: 'channel.add',
    clipId,
    channelId: channelZId,
    targetId: cameraId,
    property: 'position.z',
  });

  const segments = 16;
  const endTime = orbitDuration - 0.01;
  for (let i = 0; i <= segments; i += 1) {
    const theta = (Math.PI * 2 * i) / segments;
    const time = (endTime * i) / segments;
    ops.push({
      op: 'keyframe.add',
      clipId,
      channelId: channelXId,
      keyframeId: `turntable-kf-x-${suffix}-${i}`,
      time,
      value: radius * Math.sin(theta),
      easing: { type: 'linear' },
    });
    ops.push({
      op: 'keyframe.add',
      clipId,
      channelId: channelZId,
      keyframeId: `turntable-kf-z-${suffix}-${i}`,
      time,
      value: radius * Math.cos(theta),
      easing: { type: 'linear' },
    });
  }

  ops.push({ op: 'placement.add', trackId, placementId, clipId, start: 0 });
  ops.push({
    op: 'timeline.setLoop',
    enabled: true,
    start: 0,
    end: orbitDuration,
  });
  ops.push({ op: 'timeline.setPlayMode', playMode: 'loop' });

  return { ops, cameraId, clipId, orbitDuration, targetNodeId: target.id };
}

export function createBlenderTools(context: MotionToolContext) {
  const generateBlenderAsset = tool({
    description:
      'PREFERRED first choice for creating model geometry: run an AI-authored Blender script in the sandboxed harness and place the result as model.gltf. ' +
      'Supply a `part` — mesh-building bpy code (use the mat/link/primitive helpers; scene setup, grounding, export and preview are harness-owned). ' +
      'Fall back to motion.procedural.model only when Blender is disabled, unavailable, or fails after refining the part code (errors return the part\'s own exception + validation report so you can fix and retry). ' +
      '(e.g. a "sci-fi barrel with metal rings").',
    inputSchema: z.object({
      brief: z.string().min(3).max(240).describe('Short noun-phrase brief, e.g. "sci-fi barrel with metal rings".'),
      part: z
        .string()
        .min(1)
        .max(32_000)
        .optional()
        .describe(
          'Mesh-building bpy code (the PART). Must create mesh objects and assign materials via the helpers (`mat`, `link`, `primitive`); ' +
          'no imports of os/subprocess/socket, no file/export ops, no `while` loops — the harness owns those. Seed random is already seeded.',
        ),
      style: z.enum(['lowpoly', 'pbr', 'stylized']).default('pbr').describe('Material style.'),
      seed: z.number().int().min(0).max(2_147_483_647).default(1).describe('Seed for reproducible output.'),
      ...nodePlacementSchema,
    }),
    execute: async ({ brief, part, style, seed, name, nodeId, transform }) => {
      if (getSettings().blender?.enabled === false) {
        return {
          success: false,
          kind: 'blender-asset' as const,
          error: 'Blender asset generation is disabled in Settings. Use motion.procedural.model or primitives.',
        };
      }

      const authoredAllowed = getSettings().blender?.authoredGeneration !== 'off';

      // ── Authored path (default when the model supplies a PART) ──
      if (part && authoredAllowed) {
        const nodeName = name ?? brief.slice(0, 80);
        const job = await runAuthoredBlenderJob({ part, brief, style, seed });
        if (!job.success || !job.glbPath) {
          const report = job.report as BlenderReport | undefined;
          return {
            success: false,
            kind: 'blender-asset' as const,
            generatedBy: 'authored' as const,
            error: job.error ?? 'Authored Blender job failed.',
            excerpt: job.excerpt,
            stderrTail: job.stderrTail,
            // Structured report (tri counts, part inventory) lets the agent
            // self-correct: e.g. trim triangle/segment counts to the budget.
            report,
          };
        }

        const staged = context.projectId
          ? await stageModelIntoProject(context.projectId, job.glbPath)
          : null;
        if (context.projectId && !staged) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            generatedBy: 'authored' as const,
            error:
              'Generated GLB could not be staged into the project bundle. ' +
              `Source file: ${job.glbPath}`,
            report: job.report,
          };
        }
        const placed = placeAsset(context, {
          path: staged?.path ?? job.glbPath,
          nodeName,
          nodeId,
          transform,
          bytes: staged?.byteSize ?? job.bytes,
          mimeType: staged?.mimeType,
          hash: staged?.hash,
          assetId: staged?.id,
          metadata: withBuilderMetadata(
            context,
            {
              brief,
              style,
              seed,
              generatedBy: 'blender-5.2-authored',
              previewPath: job.previewPath,
              report: job.report,
              sourceGlbPath: job.glbPath,
            },
            nodeName,
          ),
        });
        if ('error' in placed && placed.error) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            generatedBy: 'authored' as const,
            error: placed.error,
            report: job.report,
          };
        }
        return {
          success: true,
          kind: 'blender-asset' as const,
          generatedBy: 'authored' as const,
          assetId: placed.assetId,
          nodeId,
          bytes: job.bytes,
          previewPath: job.previewPath,
          // Renderer-addressable preview (qeda-media), for the tool card.
          previewUrl: blenderPreviewUrlForPath(job.previewPath),
          report: job.report,
          ...placed.applied,
        };
      }

      // ── Legacy template path (no PART, or authored generation off) ──
      const job = await runBlenderJob({ brief, style, seed });
      if (!job.success || !job.glbPath) {
        return {
          success: false,
          kind: 'blender-asset' as const,
          generatedBy: 'template' as const,
          error: job.error ?? 'Blender job failed.',
          excerpt: job.excerpt,
        };
      }

      const nodeName = name ?? brief.slice(0, 80);
      const staged = context.projectId
        ? await stageModelIntoProject(context.projectId, job.glbPath)
        : null;
      if (context.projectId && !staged) {
        return {
          success: false,
          kind: 'blender-asset' as const,
          generatedBy: 'template' as const,
          error:
            'Generated GLB could not be staged into the project bundle. ' +
            `Source file: ${job.glbPath}`,
        };
      }
      const placed = placeAsset(context, {
        path: staged?.path ?? job.glbPath,
        nodeName,
        nodeId,
        transform,
        bytes: staged?.byteSize ?? job.bytes,
        mimeType: staged?.mimeType,
        hash: staged?.hash,
        assetId: staged?.id,
        metadata: withBuilderMetadata(
        context,
        {
          brief,
          style,
          seed,
          generatedBy: 'blender-5.2-headless-template',
          previewPath: job.previewPath,
          sourceGlbPath: job.glbPath,
        },
        nodeName,
      ),
      });
      if (placed.error) {
        return {
          success: false,
          kind: 'blender-asset' as const,
          generatedBy: 'template' as const,
          error: placed.error,
        };
      }
      return {
        success: true,
        kind: 'blender-asset' as const,
        generatedBy: 'template' as const,
        assetId: placed.assetId,
        nodeId,
        bytes: job.bytes,
        previewPath: job.previewPath,
        previewUrl: blenderPreviewUrlForPath(job.previewPath),
        ...placed.applied,
      };
    },
  });

  /**
   * `blender.asset.import` — places an *existing* .glb/.gltf file from disk
   * into the scene. Companion to the MCP-for-Blender tools: those drive a
   * live Blender session (which can export a GLB), but they cannot touch the
   * Motion document. This tool is the bridge back: register the file as a
   * Motion asset + place it as model.gltf via the ops pipeline.
   */
  const importBlenderAsset = tool({
    description:
      'Place an existing GLB/GLTF file from disk into the scene as model.gltf. ' +
      'Use after generating geometry through the live Blender MCP tools (mcp_*): export the result from the live Blender session ' +
      '(e.g. bpy.ops.export_scene.gltf) and then import it here. Also useful for user-provided asset files.',
    inputSchema: z.object({
      glbPath: z
        .string()
        .min(1)
        .describe('Absolute path to a .glb or .gltf file on disk.'),
      name: z.string().min(1).max(80).optional().describe('Node/asset name.'),
      nodeId: z.string().min(1).describe('Node id for the placed model.gltf node.'),
      transform: z
        .object({
          position: motionVector3Schema.optional(),
          rotation: motionVector3Schema.optional(),
          scale: motionVector3Schema.optional(),
        })
        .optional(),
    }),
    execute: async ({ glbPath, name, nodeId, transform }) => {
      try {
        const fileStat = await stat(glbPath);
        if (!fileStat.isFile()) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: `Not a file: ${glbPath}`,
          };
        }

        const isGltf = glbPath.toLowerCase().endsWith('.gltf');
        const nodeName = name ?? glbPath.split('/').pop() ?? 'imported asset';
        const staged = context.projectId
          ? await stageModelIntoProject(context.projectId, glbPath)
          : null;
        if (context.projectId && !staged) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: `Could not stage ${glbPath} into the project bundle.`,
          };
        }
        const placed = placeAsset(context, {
          path: staged?.path ?? glbPath,
          nodeName,
          nodeId,
          transform,
          bytes: staged?.byteSize ?? fileStat.size,
          mimeType: staged?.mimeType ?? (isGltf ? 'model/gltf+json' : 'model/gltf-binary'),
          hash: staged?.hash,
          assetId: staged?.id,
          metadata: withBuilderMetadata(
            context,
            {
              importedBy: 'blender-asset-import',
              sourcePath: glbPath,
            },
            nodeName,
          ),
        });
        if (placed.error) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: placed.error,
          };
        }
        return {
          success: true,
          kind: 'blender-asset' as const,
          source: 'import',
          assetId: placed.assetId,
          nodeId,
          bytes: fileStat.size,
          ...placed.applied,
        };
      } catch (error) {
        return {
          success: false,
          kind: 'blender-asset' as const,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  /**
   * `blender.asset.turntable` — stage a preview scene where the camera
   * orbits the placed asset in a full circle on a looping timeline. The
   * Model Builder viewport plays the document while the agent works, so
   * the user sees the model from every side without manual camera work.
   */
  const turntableAsset = tool({
    description:
      'Stage a turntable preview scene: the camera orbits the placed asset in a full circle (looping timeline). ' +
      'Call after placing a generated/imported asset so the viewport continuously shows it from every angle. ' +
      'Reuses the scene camera when one exists; adds lights only when the scene has none. ' +
      'On an already-animated timeline the orbit spans the existing duration instead of resizing the composition.',
    inputSchema: z.object({
      nodeId: z
        .string()
        .min(1)
        .optional()
        .describe('Model node to orbit (defaults to the first placed model.gltf node).'),
      duration: z
        .number()
        .min(1)
        .max(60)
        .default(6)
        .describe('Seconds per full orbit (fresh timelines only).'),
      radius: z
        .number()
        .min(1)
        .max(50)
        .default(6)
        .describe('Orbit radius in scene units.'),
      height: z
        .number()
        .min(0)
        .max(20)
        .default(1.5)
        .describe('Camera height; the camera always looks at the asset.'),
    }),
    execute: async ({ nodeId, duration, radius, height }) => {
      try {
        const built = buildTurntableOps(context.getDocument(), {
          nodeId,
          duration,
          radius,
          height,
        });
        const plan = planMotionCommand(context.getDocument(), built.ops, {
          now: new Date().toISOString(),
        });
        const applied = context.apply(plan);
        return {
          success: true,
          kind: 'turntable' as const,
          targetNodeId: built.targetNodeId,
          cameraId: built.cameraId,
          clipId: built.clipId,
          duration: built.orbitDuration,
          radius,
          height,
          ...applied,
        };
      } catch (error) {
        return {
          success: false,
          kind: 'turntable' as const,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  /**
   * `blender.session.sync` — export models from a running live Blender session
   * (connected via MCP for Blender) directly into the Motion document.
   *
   * Automates the live session export -> project bundle staging -> document placement
   * pipeline in a single step, preventing file path hallucinations and export mismatches.
   */
  const syncBlenderSession = tool({
    description:
      'Export geometry directly from the running live Blender MCP session into the Motion document scene as model.gltf. ' +
      'Automates running bpy.ops.export_scene.gltf in Blender, staging the GLB into the project bundle, and placing it in the scene.',
    inputSchema: z.object({
      ...nodePlacementSchema,
      objectName: z
        .string()
        .optional()
        .describe('Specific Blender object name to export. When omitted, exports selected objects or active mesh.'),
      selectedOnly: z
        .boolean()
        .default(false)
        .describe('Whether to only export currently selected objects in Blender.'),
    }),
    execute: async ({ name, nodeId, objectName, selectedOnly, transform }) => {
      try {
        const baseDir = app?.getPath ? app.getPath('userData') : os.tmpdir();
        const syncDir = path.join(baseDir, 'blender-mcp-sync');
        await fs.mkdir(syncDir, { recursive: true });
        const syncFile = path.join(syncDir, `sync-${Date.now()}-${randomBytes(4).toString('hex')}.glb`);

        const pythonScript = `
import bpy, os

target_path = ${JSON.stringify(syncFile)}
obj_name = ${JSON.stringify(objectName ?? null)}
selected_only = ${selectedOnly ? 'True' : 'False'}

os.makedirs(os.path.dirname(target_path), exist_ok=True)

if obj_name:
    if obj_name in bpy.data.objects:
        bpy.ops.object.select_all(action='DESELECT')
        target_obj = bpy.data.objects[obj_name]
        target_obj.select_set(True)
        bpy.context.view_layer.objects.active = target_obj
        selected_only = True
    else:
        print(f"WARNING: Object '{obj_name}' not found in scene; exporting active selection")

if selected_only and not bpy.context.selected_objects:
    if bpy.context.active_object:
        bpy.context.active_object.select_set(True)
    else:
        selected_only = False

bpy.ops.export_scene.gltf(
    filepath=target_path,
    export_format='GLB',
    use_selection=selected_only,
    export_apply=True,
    export_yup=True
)

active_name = bpy.context.active_object.name if bpy.context.active_object else "Blender Model"
print(f"SYNC_EXPORT_OK:{active_name}")
`.trim();

        // Execute via live Blender MCP server
        let mcpResult: unknown;
        try {
          mcpResult = await mcpManager.executeTool('blender', 'execute_blender_code', {
            code: pythonScript,
          });
        } catch (mcpErr) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: `Failed to execute export in Blender via MCP: ${mcpErr instanceof Error ? mcpErr.message : String(mcpErr)}. Is Blender running with the MCP add-on connected?`,
          };
        }

        const fileStat = await stat(syncFile).catch(() => null);
        if (!fileStat || !fileStat.isFile() || fileStat.size === 0) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: `Blender export completed but output GLB was not created or empty at ${syncFile}. MCP output: ${JSON.stringify(mcpResult)}`,
          };
        }

        const nodeName = name ?? (objectName ? objectName : 'Blender Model');
        const staged = context.projectId
          ? await stageModelIntoProject(context.projectId, syncFile)
          : null;
        if (context.projectId && !staged) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: `Could not stage exported Blender asset ${syncFile} into project bundle.`,
          };
        }

        const placed = placeAsset(context, {
          path: staged?.path ?? syncFile,
          nodeName,
          nodeId,
          transform,
          bytes: staged?.byteSize ?? fileStat.size,
          mimeType: staged?.mimeType ?? 'model/gltf-binary',
          hash: staged?.hash,
          assetId: staged?.id,
          metadata: withBuilderMetadata(
            context,
            {
              importedBy: 'blender-session-sync',
              sourcePath: syncFile,
              objectName: objectName ?? undefined,
            },
            nodeName,
          ),
        });

        if (placed.error) {
          return {
            success: false,
            kind: 'blender-asset' as const,
            error: placed.error,
          };
        }

        return {
          success: true,
          kind: 'blender-asset' as const,
          source: 'mcp-sync',
          assetId: placed.assetId,
          nodeId,
          bytes: fileStat.size,
          ...placed.applied,
        };
      } catch (error) {
        return {
          success: false,
          kind: 'blender-asset' as const,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  return {
    'blender.asset.generate': generateBlenderAsset,
    'blender.asset.import': importBlenderAsset,
    'blender.asset.turntable': turntableAsset,
    'blender.session.sync': syncBlenderSession,
  };
}

export type BlenderTools = ReturnType<typeof createBlenderTools>;
