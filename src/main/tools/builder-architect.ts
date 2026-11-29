/**
 * main/tools/builder-architect.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Architect-mode tools: reference inspection, camera matching, preview/compare,
 * audit and collection-separated export.
 *
 * The tools are deliberately op-only on the Motion side. They never create
 * final cameras, lights, environment or timeline content. The reference camera
 * lives in `__BUILDER_REFERENCE__` and is excluded from every export.
 */

import { tool } from 'ai';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';

import type { MotionToolContext } from './motion';
import { planMotionCommand } from '../../lib/motion/engine-contract.js';
import { createMotionId } from '../../lib/motion/ids';
import { parseGlbMeta } from '../blender/glb-meta';
import { builderLiveService } from '../blender/live/service';
import { ARCHITECTURE_HELPERS_DOC } from '../blender/architecture/toolkit';
import { stageModelIntoProject } from './blender';
import { critiqueReference } from '../builder/reference-critic';
import { getBuilderModeConfig } from '../builder/modes/index.js';
import type { BuilderReference } from '../../lib/builder/references';
import { motionVector3Schema } from '../../lib/motion/nodes/definition';

const REFERENCE_COLLECTION = '__BUILDER_REFERENCE__';
const REFERENCE_CAMERA = '__BuilderReferenceCamera';

const vector = motionVector3Schema;

function jsonMarker<T>(output: string, marker: string): T | null {
  const pattern = new RegExp(`${marker}(\\{[\\s\\S]*\\})`);
  const match = pattern.exec(output);
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as T;
  } catch {
    return null;
  }
}

async function runJson<T>(
  code: string,
  marker: string,
  timeoutMs = 60_000,
): Promise<T> {
  const result = await builderLiveService.execute(code, timeoutMs);
  const parsed = jsonMarker<T>(result.result, marker);
  if (!parsed) {
    throw new Error(
      `Blender did not return ${marker} JSON. Output: ${result.result.slice(-1200)}`,
    );
  }
  return parsed;
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'collection';
}

const LIST_COLLECTIONS_SCRIPT = `import bpy, json
ref_name = ${JSON.stringify(REFERENCE_COLLECTION)}
export_types = {"MESH", "CURVE", "FONT", "SURFACE", "META"}
root = bpy.data.collections.get("QEDA_BUILD")
candidates = []
if root is not None:
    def walk(collection):
        for child in collection.children:
            candidates.append(child)
            walk(child)
    walk(root)
collections = []
seen_objects = set()
for col in candidates:
    if col.name == ref_name:
        continue
    objects = []
    for obj in col.all_objects:
        if obj.type not in export_types:
            continue
        if obj.hide_render:
            continue
        if obj.name in seen_objects:
            continue
        seen_objects.add(obj.name)
        objects.append(obj.name)
    if not objects:
        continue
    collections.append({
        "name": col.name,
        "objects": objects,
        "textObjects": sum(1 for name in objects if bpy.data.objects[name].type == "FONT"),
    })
print("QEDA_COLLECTIONS:" + json.dumps(collections))
`;

const AUDIT_SCRIPT = `import bpy, json, math, bmesh
from mathutils import Vector

ref_name = ${JSON.stringify(REFERENCE_COLLECTION)}
depsgraph = bpy.context.evaluated_depsgraph_get()
export_types = {"MESH", "CURVE", "FONT", "SURFACE", "META"}
collections = []
total_tris = 0
non_manifold = 0
loose_vertices = 0
mesh_objects = 0
text_objects = 0
materials = set()
seen_objects = set()
bbox_min = [float("inf"), float("inf"), float("inf")]
bbox_max = [float("-inf"), float("-inf"), float("-inf")]

def include_point(point):
    for i in range(3):
        bbox_min[i] = min(bbox_min[i], point[i])
        bbox_max[i] = max(bbox_max[i], point[i])

root = bpy.data.collections.get("QEDA_BUILD")
candidates = []
if root is not None:
    def walk(collection):
        for child in collection.children:
            candidates.append(child)
            walk(child)
    walk(root)

for col in candidates:
    if col.name == ref_name:
        continue
    objects = [o for o in col.all_objects if o.type in export_types and not o.hide_render and o.name not in seen_objects]
    if not objects:
        continue
    for obj in objects:
        seen_objects.add(obj.name)
    col_tris = 0
    col_meshes = 0
    col_text = 0
    for obj in objects:
        for corner in obj.bound_box:
            include_point(obj.matrix_world @ Vector(corner))
        for slot in getattr(obj, "material_slots", []) or []:
            if slot.material:
                materials.add(slot.material.name)
        if obj.type == "FONT":
            col_text += 1
            text_objects += 1
        if obj.type != "MESH":
            continue
        mesh_objects += 1
        col_meshes += 1
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            mesh.calc_loop_triangles()
            tris = len(mesh.loop_triangles)
            col_tris += tris
            total_tris += tris
            bm = bmesh.new()
            bm.from_mesh(mesh)
            non_manifold += sum(1 for edge in bm.edges if not edge.is_manifold)
            bm.free()
            used = set()
            for edge in mesh.edges:
                used.update(edge.vertices)
            loose_vertices += max(0, len(mesh.vertices) - len(used))
        finally:
            eval_obj.to_mesh_clear()
    collections.append({
        "name": col.name,
        "objects": [o.name for o in objects],
        "meshes": col_meshes,
        "textObjects": col_text,
        "triangles": col_tris,
        "forbidden": [o.name for o in col.all_objects if o.type in {"CAMERA", "LIGHT"}],
    })

def finite(value):
    return value if math.isfinite(value) else 0.0

payload = {
    "scene": bpy.context.scene.name,
    "units": {
        "system": bpy.context.scene.unit_settings.system,
        "scaleLength": bpy.context.scene.unit_settings.scale_length,
    },
    "frameStart": bpy.context.scene.frame_start,
    "frameEnd": bpy.context.scene.frame_end,
    "fps": bpy.context.scene.render.fps / bpy.context.scene.render.fps_base,
    "collections": collections,
    "totals": {
        "triangles": total_tris,
        "nonManifoldEdges": non_manifold,
        "looseVertices": loose_vertices,
        "meshObjects": mesh_objects,
        "textObjects": text_objects,
        "materials": sorted(materials),
    },
    "bbox": {
        "min": [finite(v) for v in bbox_min],
        "max": [finite(v) for v in bbox_max],
        "dimensions": [
            finite(bbox_max[0] - bbox_min[0]),
            finite(bbox_max[1] - bbox_min[1]),
            finite(bbox_max[2] - bbox_min[2]),
        ],
    },
}
print("QEDA_AUDIT:" + json.dumps(payload))
`;

type AuditPayload = {
  scene: string;
  units: { system: string; scaleLength: number };
  frameStart: number;
  frameEnd: number;
  fps: number;
  collections: Array<{
    name: string;
    objects: string[];
    meshes: number;
    textObjects: number;
    triangles: number;
    forbidden: string[];
  }>;
  totals: {
    triangles: number;
    nonManifoldEdges: number;
    looseVertices: number;
    meshObjects: number;
    textObjects: number;
    materials: string[];
  };
  bbox: {
    min: [number, number, number];
    max: [number, number, number];
    dimensions: [number, number, number];
  };
};

type CollectionList = Array<{
  name: string;
  objects: string[];
  textObjects: number;
}>;

export function createBuilderArchitectTools(context: MotionToolContext) {
  // The panel captures at panel resolution; compare should use the higher
  // quality frame the agent asked for, not whichever poll landed last.
  let lastPreviewPath: string | undefined;

  const referenceList = tool({
    description:
      'List the reference images attached to this Architect session. Call this before modelling; if it is empty, stop and ask the user to attach one.',
    inputSchema: z.object({}),
    execute: async () => {
      const references = (context.builderReferences ?? []).map((reference) => ({
        id: reference.id,
        name: reference.name,
        width: reference.width,
        height: reference.height,
      }));
      return {
        count: references.length,
        references,
        hint:
          references.length === 0
            ? 'No reference attached. Ask the user to attach a reference image from the Architect toolbar.'
            : 'Use builder.architect.compare with a reference id to get a vision critique.',
      };
    },
  });

  const helpers = tool({
    description:
      'Read the architecture helper signatures available inside builder.live.execute for Architect mode. Call once before authoring the building script.',
    inputSchema: z.object({}),
    execute: async () => ({
      documentation: ARCHITECTURE_HELPERS_DOC,
    }),
  });

  const reset = tool({
    description:
      'Clear the QEDA_BUILD collection tree (building layers only) so a rebuild starts clean. Never touches __BUILDER_REFERENCE__ or unrelated user collections.',
    inputSchema: z.object({}),
    execute: async () => {
      const result = await builderLiveService.execute(
        `import bpy
root = bpy.data.collections.get("QEDA_BUILD")
removed_objects = 0
removed_collections = 0
if root is not None:
    for col in list(root.children):
        for obj in list(col.all_objects):
            if obj.name in bpy.data.objects:
                bpy.data.objects.remove(obj, do_unlink=True)
                removed_objects += 1
        if col.name in bpy.data.collections:
            bpy.data.collections.remove(col)
            removed_collections += 1
print("QEDA_RESET:" + str(removed_objects) + ":" + str(removed_collections))
`,
        30_000,
      );
      return {
        success: result.result.includes('QEDA_RESET:'),
        output: result.result,
      };
    },
  });

  const camera = tool({
    description:
      'Create or update the reference camera in __BUILDER_REFERENCE__. Position and rotation are Blender world-space; rotation is in degrees. The camera is verification-only and is excluded from export.',
    inputSchema: z.object({
      position: vector.describe('Camera location in Blender meters [x, y, z].'),
      rotation: vector.describe('Camera Euler rotation in degrees [x, y, z].'),
      lens: z
        .number()
        .min(1)
        .max(300)
        .default(50)
        .describe('Focal length in mm.'),
      sensorWidth: z.number().min(1).max(100).default(36),
      name: z.string().min(1).max(80).optional(),
    }),
    execute: async ({ position, rotation, lens, sensorWidth, name }) => {
      const cameraName = (name ?? REFERENCE_CAMERA).replace(/"/g, '');
      const code = `import bpy, json, math
from mathutils import Vector

ref_col_name = ${JSON.stringify(REFERENCE_COLLECTION)}
camera_name = ${JSON.stringify(cameraName)}
position = ${JSON.stringify(position)}
rotation = ${JSON.stringify(rotation)}
lens = ${lens}
sensor_width = ${sensorWidth}

scene = bpy.context.scene
ref_col = bpy.data.collections.get(ref_col_name)
if ref_col is None:
    ref_col = bpy.data.collections.new(ref_col_name)
    scene.collection.children.link(ref_col)

cam_obj = bpy.data.objects.get(camera_name)
if cam_obj is None:
    cam_data = bpy.data.cameras.new(camera_name)
    cam_obj = bpy.data.objects.new(camera_name, cam_data)
    ref_col.objects.link(cam_obj)
else:
    for col in list(cam_obj.users_collection):
        if col != ref_col:
            col.objects.unlink(cam_obj)
    if ref_col not in cam_obj.users_collection:
        ref_col.objects.link(cam_obj)

cam_obj.location = position
cam_obj.rotation_mode = "XYZ"
cam_obj.rotation_euler = tuple(math.radians(angle) for angle in rotation)
cam_obj.data.lens = lens
cam_obj.data.sensor_width = sensor_width
cam_obj.data.clip_start = 0.1
cam_obj.data.clip_end = 5000.0
scene.camera = cam_obj
scene.frame_set(scene.frame_start)

print("QEDA_CAMERA:" + json.dumps({
    "name": cam_obj.name,
    "location": list(cam_obj.location),
    "rotation": list(cam_obj.rotation_euler),
    "lens": cam_obj.data.lens,
    "sensorWidth": cam_obj.data.sensor_width,
    "collection": ref_col.name,
}))
`;
      const result = await runJson<{
        name: string;
        location: number[];
        rotation: number[];
        lens: number;
        sensorWidth: number;
        collection: string;
      }>(code, 'QEDA_CAMERA:');
      return { success: true as const, camera: result };
    },
  });

  const cameraView = tool({
    description:
      'Switch the live Blender 3D viewport to the active reference camera so the next preview matches the reference. Verification only.',
    inputSchema: z.object({}),
    execute: async () => {
      const result = await builderLiveService.execute(
        `import bpy
switched = 0
for area in bpy.context.screen.areas:
    if area.type != "VIEW_3D":
        continue
    for space in area.spaces:
        if space.type == "VIEW_3D":
            space.region_3d.view_perspective = "CAMERA"
            switched += 1
print("QEDA_CAMERA_VIEW:" + str(switched))
`,
        15_000,
      );
      return {
        success: true as const,
        switched:
          result.result.includes('QEDA_CAMERA_VIEW:') &&
          !result.result.includes('QEDA_CAMERA_VIEW:0'),
      };
    },
  });

  const preview = tool({
    description:
      'Capture a camera-matched preview from the live Blender viewport. Use after each modelling layer to compare against the reference. Returns a URL for the user; compare uses the same capture file.',
    inputSchema: z.object({
      sessionId: z.string().max(120).optional(),
      maxSize: z.number().int().min(320).max(1600).default(1100),
      cameraView: z.boolean().default(true),
      shading: z
        .enum(['solid', 'material', 'rendered', 'wireframe'])
        .default('material')
        .describe('Viewport shading for the capture.'),
    }),
    execute: async ({
      sessionId,
      maxSize,
      cameraView: useCameraView,
      shading,
    }) => {
      if (useCameraView) {
        const shadingType = shading.toUpperCase();
        await builderLiveService.execute(
          `import bpy
for area in bpy.context.screen.areas:
    if area.type != "VIEW_3D":
        continue
    for space in area.spaces:
        if space.type == "VIEW_3D":
            space.region_3d.view_perspective = "CAMERA"
            try:
                space.shading.type = ${JSON.stringify(shadingType)}
            except Exception:
                pass
print("QEDA_CAMERA_VIEW_OK")
`,
          15_000,
        );
      }
      const capture = await builderLiveService.viewport({
        sessionId: sessionId ?? context.projectId ?? 'architect',
        maxSize,
      });
      if (capture.url) {
        lastPreviewPath = builderLiveService.getLastCapturePath();
      }
      return {
        success: Boolean(capture.url) && !capture.error,
        ...capture,
        hasReference: (context.builderReferences ?? []).length > 0,
      };
    },
  });

  const compare = tool({
    description:
      'Compare the latest camera-matched preview against an attached reference using the configured vision critic. Returns a match score and specific geometry issues. Does not change the model.',
    inputSchema: z.object({
      referenceId: z.string().max(120).optional(),
      brief: z
        .string()
        .min(3)
        .max(500)
        .describe(
          'What the building is supposed to be, in one or two sentences.',
        ),
      checklist: z
        .string()
        .max(1000)
        .optional()
        .describe(
          'Specific elements to verify, e.g. "roof, stone volume, glazing, canopy, sign".',
        ),
    }),
    execute: async ({ referenceId, brief, checklist }) => {
      const references = context.builderReferences ?? [];
      const reference: BuilderReference | undefined = referenceId
        ? references.find((item) => item.id === referenceId)
        : references[0];
      if (!reference) {
        return {
          skipped: true as const,
          reason:
            'No reference image attached. Attach one in the Architect toolbar and retry.',
        };
      }
      const renderPath =
        lastPreviewPath ?? builderLiveService.getLastCapturePath();
      if (!renderPath) {
        return {
          skipped: true as const,
          reason:
            'No preview capture yet. Call builder.architect.preview first so there is a render to compare.',
        };
      }
      const critique = await critiqueReference({
        referencePath: reference.path,
        renderPath,
        brief,
        checklist,
      });
      return {
        ...critique,
        reference: { id: reference.id, name: reference.name },
      };
    },
  });

  const audit = tool({
    description:
      'Audit the live building geometry: units, bounding box, collections, triangles, non-manifold edges, loose vertices, text and materials. Use before export.',
    inputSchema: z.object({}),
    execute: async () => {
      const payload = await runJson<AuditPayload>(
        AUDIT_SCRIPT,
        'QEDA_AUDIT:',
        120_000,
      );
      const issues: string[] = [];
      if (payload.units.system !== 'METRIC') {
        issues.push(
          'Scene units are not metric; set the unit system to METRIC.',
        );
      }
      if (Math.abs(payload.units.scaleLength - 1) > 1e-6) {
        issues.push(
          `Unit scale is ${payload.units.scaleLength}; expected 1.0 for meters.`,
        );
      }
      if (payload.bbox.dimensions.some((value) => value <= 0)) {
        issues.push(
          'The export collections have an empty or degenerate bounding box.',
        );
      }
      if (Math.abs(payload.bbox.min[2]) > 0.05) {
        issues.push(
          `The model base is at Z=${payload.bbox.min[2].toFixed(2)}; expected ground at Z=0.`,
        );
      }
      const centerX = (payload.bbox.min[0] + payload.bbox.max[0]) / 2;
      const centerY = (payload.bbox.min[1] + payload.bbox.max[1]) / 2;
      if (Math.abs(centerX) > 0.5 || Math.abs(centerY) > 0.5) {
        issues.push(
          `The footprint centre is offset (${centerX.toFixed(2)}, ${centerY.toFixed(2)}); expected near origin.`,
        );
      }
      if (payload.totals.nonManifoldEdges > 0) {
        issues.push(
          `${payload.totals.nonManifoldEdges} non-manifold edges. Fix open boundaries and interior faces before export.`,
        );
      }
      if (payload.totals.meshObjects === 0) {
        issues.push('No mesh objects in export collections.');
      }
      for (const collection of payload.collections) {
        if (collection.forbidden.length > 0) {
          issues.push(
            `Collection "${collection.name}" contains cameras/lights (${collection.forbidden.join(', ')}). Move them to __BUILDER_REFERENCE__ or remove them before export.`,
          );
        }
        if (
          collection.name.toLowerCase().includes('sign') &&
          collection.textObjects === 0
        ) {
          issues.push(
            `Collection "${collection.name}" has no text objects. Signage must be real 3D text, not a texture.`,
          );
        }
      }
      return {
        success: issues.length === 0,
        ...payload,
        issues,
      };
    },
  });

  const exportCollections = tool({
    description:
      'Export the building collections to GLB, stage them into the project bundle, tag them as one Model Builder package, and add them to the preview. One GLB per collection. The __BUILDER_REFERENCE__ collection is excluded. After this call, the user can Import to Motion.',
    inputSchema: z.object({
      collections: z
        .array(z.string().min(1).max(120))
        .max(40)
        .optional()
        .describe(
          'Collection names to export. Defaults to every non-empty export collection.',
        ),
      packageName: z
        .string()
        .min(1)
        .max(80)
        .optional()
        .describe('Display name for the imported group.'),
    }),
    execute: async ({ collections: requested, packageName }) => {
      if (!context.projectId) {
        return {
          success: false as const,
          error:
            'Architect export needs a saved Motion project so GLBs can be staged into its bundle.',
        };
      }
      const available = await runJson<CollectionList>(
        LIST_COLLECTIONS_SCRIPT,
        'QEDA_COLLECTIONS:',
        30_000,
      );
      const selected = requested?.length
        ? available.filter((collection) => requested.includes(collection.name))
        : available;
      if (selected.length === 0) {
        return {
          success: false as const,
          error:
            'No exportable collections found under QEDA_BUILD. Build at least one mesh/text collection outside __BUILDER_REFERENCE__ using the architecture helpers.',
        };
      }
      const missing = (requested ?? []).filter(
        (name) => !available.some((collection) => collection.name === name),
      );
      if (missing.length > 0) {
        return {
          success: false as const,
          error: `Collections not found: ${missing.join(', ')}`,
        };
      }

      const packageId =
        context.builderPackage?.packageId ?? `builder-architect-${Date.now()}`;
      const name =
        packageName ?? context.builderPackage?.name ?? 'Architect model';
      const createdAt = new Date().toISOString();
      const directory = path.join(
        app.getPath('userData'),
        'builder-live',
        'architect-exports',
        packageId.replace(/[^a-zA-Z0-9._-]/g, '_'),
      );
      await fs.mkdir(directory, { recursive: true });

      const operations: Array<{
        op: string;
        [key: string]: unknown;
      }> = [];
      const exported: Array<{
        name: string;
        objects: number;
        bytes: number;
        triangles: number | null;
        assetId: string;
      }> = [];

      // Replace the previous preview nodes for this package so repeated exports
      // do not stack duplicates in the preview document.
      const doc = context.getDocument();
      const assetsById = new Map(doc.assets.map((asset) => [asset.id, asset]));
      for (const node of doc.scene.nodes) {
        if (node.type !== 'model.gltf') continue;
        const assetId =
          typeof node.props.assetId === 'string' ? node.props.assetId : '';
        const asset = assetsById.get(assetId);
        const meta = asset?.metadata?.builderPackage as
          { packageId?: string } | undefined;
        if (meta?.packageId === packageId) {
          operations.push({ op: 'scene.node.remove', nodeId: node.id });
        }
      }

      for (const collection of selected) {
        const filename = `${safeName(collection.name)}-${randomBytes(3).toString('hex')}.glb`;
        const target = path.join(directory, filename);
        const result = await builderLiveService.exportScene({
          filepath: target,
          objectNames: collection.objects,
          selectionOnly: false,
        });
        const buffer = await fs.readFile(target).catch(() => null);
        if (
          !buffer ||
          buffer.length === 0 ||
          buffer.subarray(0, 4).toString('ascii') !== 'glTF'
        ) {
          return {
            success: false as const,
            error: `Blender exported an invalid GLB for collection "${collection.name}".`,
          };
        }
        const meta = parseGlbMeta(buffer);
        const staged = await stageModelIntoProject(context.projectId, target);
        if (!staged) {
          return {
            success: false as const,
            error: `Could not stage "${collection.name}" into the project bundle.`,
          };
        }
        const metadata = {
          ...(staged.metadata ?? {}),
          builderPackage: {
            packageId,
            name,
            mode: 'architect',
            collection: collection.name,
            createdAt,
          },
          report: {
            tri_count: meta?.triangles ?? 0,
            part_count: collection.objects.length,
            parts: [],
            source: 'builder-architect',
          },
          stats: {
            triangles: meta?.triangles ?? 0,
            objects: collection.objects.length,
            meshes: meta?.meshes ?? 0,
            textObjects: collection.textObjects,
          },
          sourceGlbPath: target,
        };
        const existingAsset = doc.assets.find(
          (asset) => asset.id === staged.id,
        );
        if (existingAsset) {
          operations.push({
            op: 'asset.update-metadata',
            assetId: staged.id,
            metadata,
          });
        } else {
          operations.push({
            op: 'asset.add',
            id: staged.id,
            name: collection.name,
            kind: 'model',
            mimeType: staged.mimeType,
            path: staged.path,
            hash: staged.hash,
            byteSize: staged.byteSize,
            createdAt,
            metadata,
          });
        }
        const nodeId = createMotionId('scene');
        operations.push({
          op: 'scene.node.add',
          nodeId,
          type: 'model.gltf',
          name: collection.name,
          parentId: null,
          props: {
            assetId: staged.id,
            castShadow: true,
            receiveShadow: true,
          },
        });
        exported.push({
          name: collection.name,
          objects: collection.objects.length,
          bytes: staged.byteSize,
          triangles: meta?.triangles ?? null,
          assetId: staged.id,
        });
      }

      const totalBytes = exported.reduce((sum, item) => sum + item.bytes, 0);
      const totalTriangles = exported.reduce(
        (sum, item) => sum + (item.triangles ?? 0),
        0,
      );
      const modeConfig = getBuilderModeConfig('architect');
      if (totalBytes > modeConfig.packageByteBudget) {
        return {
          success: false as const,
          error: `Architect package is ${(totalBytes / 1024 / 1024).toFixed(1)} MB; budget is ${(modeConfig.packageByteBudget / 1024 / 1024).toFixed(0)} MB. Split the building into fewer/lighter collections.`,
          collections: exported,
        };
      }
      if (totalTriangles > modeConfig.triangleBudget) {
        return {
          success: false as const,
          error: `Architect package has ${totalTriangles.toLocaleString()} triangles; budget is ${modeConfig.triangleBudget.toLocaleString()}. Simplify roof slats/mullions or use textures for repetition.`,
          collections: exported,
        };
      }

      const plan = planMotionCommand(doc, operations as never, {
        now: createdAt,
      });
      const applied = context.apply(plan);
      return {
        success: true as const,
        packageId,
        name,
        collections: exported,
        count: exported.length,
        bytes: totalBytes,
        triangles: totalTriangles,
        ...applied,
      };
    },
  });

  return {
    'builder.architect.reference.list': referenceList,
    'builder.architect.helpers': helpers,
    'builder.architect.reset': reset,
    'builder.architect.camera': camera,
    'builder.architect.camera_view': cameraView,
    'builder.architect.preview': preview,
    'builder.architect.compare': compare,
    'builder.architect.audit': audit,
    'builder.architect.export': exportCollections,
  };
}
