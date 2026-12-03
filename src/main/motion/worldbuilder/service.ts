/**
 * main/motion/worldbuilder/service.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Main-process Worldbuilder orchestrator:
 *   1. Fetches or loads OSM + DEM data (with local bundle caching)
 *   2. Stages starter kit GLB models if the user hasn't supplied custom pools
 *   3. Compiles terrain, roads, parcels, instanced props, splines & hotspots
 *   4. Commits generated GLBs into MotionAssetStore (bundle-relative paths)
 *   5. Emits a deterministic MotionOpRequest[] batch for the editor / Copilot
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createMotionId } from '../../../lib/motion/ids';
import type { MotionOpRequest } from '../../../lib/motion/ops';
import type { MotionAsset, MotionDocument } from '../../../lib/motion/types';
import {
  compileWorldScene,
  generateStarterKitGlb,
  type CompiledWorldScene,
  type StarterKitAssetId,
  type WorldBuildOptions,
  type WorldDemGrid,
  type WorldModelPoolEntry,
  type WorldOsmDataset,
  type WorldPropertyPools,
} from '../../../lib/motion/worldbuilder';
import type { MotionAssetStore } from '../asset-store';
import type { MotionProjectStore } from '../project-store';
import {
  fetchDemGrid,
  fetchOverpassDataset,
  loadLocalGeoDataset,
  type WorldFetch,
} from './sources';

export type WorldbuilderBuildInput = WorldBuildOptions & {
  projectId: string;
  /** Optional local GeoJSON/OSM path when provider === 'local-file'. */
  localGeoJsonPath?: string;
  /** Optional local DEM JSON path when provider === 'local-file'. */
  localDemJsonPath?: string;
  /** Optional Mapbox token when provider === 'mapbox'. */
  mapboxToken?: string;
  /** Optional preloaded dataset/DEM (useful for tests or cached rebuilds). */
  preloadedDataset?: WorldOsmDataset;
  preloadedDem?: WorldDemGrid | null;
  /** Whether to include a world.sky node (default true). */
  includeSky?: boolean;
  /** Initial time of day in hours (0..24). Default 15.5 (golden afternoon). */
  timeOfDay?: number;
  /** Replace any previous Worldbuilder root group in the active scene. */
  replaceExistingWorld?: boolean;
};

export type WorldbuilderBuildOutput = {
  ops: MotionOpRequest[];
  assets: MotionAsset[];
  stats: CompiledWorldScene['stats'];
  bounds: CompiledWorldScene['bounds'];
  datumMeters: number;
  worldGroupId: string;
};

const STARTER_KIT_SPECS: Record<
  StarterKitAssetId,
  { name: string; nominalSize: [number, number, number] }
> = {
  'starter-house-gable': { name: 'Starter House (Gable)', nominalSize: [10, 5.8, 8] },
  'starter-house-hip': { name: 'Starter House (Hip)', nominalSize: [10, 5.3, 8] },
  'starter-apartment-midrise': { name: 'Starter Apartment Block', nominalSize: [21, 15.6, 13] },
  'starter-commercial-pavilion': { name: 'Starter Commercial Pavilion', nominalSize: [17.5, 7.6, 13] },
  'starter-tree-broadleaf': { name: 'Starter Broadleaf Tree', nominalSize: [3.2, 6.5, 3.2] },
  'starter-car-sedan': { name: 'Starter Sedan', nominalSize: [4.3, 1.45, 1.85] },
  'starter-pedestrian': { name: 'Starter Pedestrian', nominalSize: [0.45, 1.85, 0.3] },
};

async function stageGlbBuffer(
  assets: Pick<MotionAssetStore, 'stageAssets' | 'commitAssets'>,
  projectId: string,
  fileName: string,
  bytes: Uint8Array,
): Promise<MotionAsset> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qeda-wb-'));
  try {
    const filePath = path.join(tempDir, fileName);
    await fs.writeFile(filePath, bytes);
    const staged = await assets.stageAssets(projectId, [filePath]);
    if (!staged.items.length || staged.errors.length) {
      throw new Error(
        staged.errors[0]?.message ?? `Failed to stage generated GLB "${fileName}".`,
      );
    }
    const committed = await assets.commitAssets(projectId, [
      { importId: staged.items[0].importId, kind: 'model' },
    ]);
    if (!committed.assets.length || committed.errors.length) {
      throw new Error(
        committed.errors[0]?.message ?? `Failed to commit generated GLB "${fileName}".`,
      );
    }
    return committed.assets[0];
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export class WorldbuilderService {
  constructor(
    private readonly projectStore: Pick<MotionProjectStore, 'getProjectDirectory' | 'openProject'>,
    private readonly assetStore: Pick<MotionAssetStore, 'stageAssets' | 'commitAssets'>,
    private readonly fetchImpl?: WorldFetch,
  ) {}

  private async ensureStarterAsset(
    projectId: string,
    starterId: StarterKitAssetId,
    existingAssets: readonly MotionAsset[],
    stagedPool: MotionAsset[],
  ): Promise<WorldModelPoolEntry> {
    const sourceName = `${starterId}.glb`;
    const existing =
      existingAssets.find((a) => a.sourceName === sourceName) ??
      stagedPool.find((a) => a.sourceName === sourceName);
    if (existing) {
      return {
        assetId: existing.id,
        nominalSize: STARTER_KIT_SPECS[starterId].nominalSize,
      };
    }

    const glbBytes = await generateStarterKitGlb(starterId);
    const committed = await stageGlbBuffer(this.assetStore, projectId, sourceName, glbBytes);
    const asset: MotionAsset = {
      ...committed,
      name: STARTER_KIT_SPECS[starterId].name,
      sourceName,
      metadata: { ...(committed.metadata ?? {}), worldbuilderStarterId: starterId },
    };
    stagedPool.push(asset);
    return {
      assetId: asset.id,
      nominalSize: STARTER_KIT_SPECS[starterId].nominalSize,
    };
  }

  private async resolvePools(
    projectId: string,
    requested: Partial<WorldPropertyPools>,
    existingAssets: readonly MotionAsset[],
    addedAssets: MotionAsset[],
  ): Promise<WorldPropertyPools> {
    const residential = requested.residential?.length
      ? requested.residential
      : [
          await this.ensureStarterAsset(projectId, 'starter-house-gable', existingAssets, addedAssets),
          await this.ensureStarterAsset(projectId, 'starter-house-hip', existingAssets, addedAssets),
        ];

    const apartments = requested.apartments?.length
      ? requested.apartments
      : [
          await this.ensureStarterAsset(projectId, 'starter-apartment-midrise', existingAssets, addedAssets),
        ];

    const commercial = requested.commercial?.length
      ? requested.commercial
      : [
          await this.ensureStarterAsset(projectId, 'starter-commercial-pavilion', existingAssets, addedAssets),
        ];

    const foliage = requested.foliage?.length
      ? requested.foliage
      : [
          await this.ensureStarterAsset(projectId, 'starter-tree-broadleaf', existingAssets, addedAssets),
        ];

    const vehicles = requested.vehicles?.length
      ? requested.vehicles
      : [
          await this.ensureStarterAsset(projectId, 'starter-car-sedan', existingAssets, addedAssets),
        ];

    const pedestrians = requested.pedestrians?.length
      ? requested.pedestrians
      : [
          await this.ensureStarterAsset(projectId, 'starter-pedestrian', existingAssets, addedAssets),
        ];

    return { residential, apartments, commercial, foliage, vehicles, pedestrians };
  }

  async buildWorld(
    input: WorldbuilderBuildInput,
    currentDocument?: MotionDocument,
  ): Promise<WorldbuilderBuildOutput> {
    const opened = currentDocument ? { document: currentDocument } : await this.projectStore.openProject(input.projectId);
    const doc = opened.document;
    const projectDir = this.projectStore.getProjectDirectory(input.projectId);
    const cacheDir = path.join(projectDir, '.worldbuilder');
    await fs.mkdir(cacheDir, { recursive: true });

    let dataset: WorldOsmDataset;
    let dem: WorldDemGrid | null = null;

    if (input.preloadedDataset) {
      dataset = input.preloadedDataset;
      dem = input.preloadedDem ?? null;
    } else if (input.provider === 'local-file') {
      if (!input.localGeoJsonPath) {
        throw new Error('Choose a GeoJSON or OSM file for local-file Worldbuilder mode.');
      }
      const loaded = await loadLocalGeoDataset(input.localGeoJsonPath, input.localDemJsonPath);
      dataset = loaded.dataset;
      dem = loaded.dem;
    } else {
      dataset = await fetchOverpassDataset(input.bbox, { fetchImpl: this.fetchImpl });
      try {
        dem = await fetchDemGrid(input.bbox, {
          provider: input.provider,
          mapboxToken: input.mapboxToken,
          fetchImpl: this.fetchImpl,
        });
      } catch {
        // Fall back gracefully to flat datum if elevation tiles are unreachable offline
        dem = null;
      }
    }

    // Cache raw GIS/DEM payload locally inside bundle for offline rebuilds
    await fs.writeFile(
      path.join(cacheDir, 'last-world-input.json'),
      JSON.stringify({ bbox: input.bbox, heroParcel: input.heroParcel, dataset, dem }),
      'utf8',
    );

    const addedAssets: MotionAsset[] = [];
    const pools = await this.resolvePools(
      input.projectId,
      input.pools,
      doc.assets,
      addedAssets,
    );

    const compiled = await compileWorldScene(dataset, dem, {
      ...input,
      pools,
    });

    const stageCompiledGlb = async (name: string, label: string, bytes: Uint8Array | null) => {
      if (!bytes) return null;
      const committed = await stageGlbBuffer(this.assetStore, input.projectId, name, bytes);
      const asset: MotionAsset = { ...committed, name: label };
      addedAssets.push(asset);
      return asset.id;
    };

    const terrainAssetId = await stageCompiledGlb('world-terrain.glb', 'World Terrain', compiled.terrainGlb);
    const roadsAssetId = await stageCompiledGlb('world-roads.glb', 'World Roads', compiled.roadsGlb);
    const fallbackAssetId = await stageCompiledGlb(
      'world-fallback-buildings.glb',
      'World Fallback Buildings',
      compiled.fallbackBuildingsGlb,
    );
    const sportsAssetId = await stageCompiledGlb('world-sports.glb', 'World Sports Surfaces', compiled.sportsGlb);
    const waterAssetId = await stageCompiledGlb('world-water.glb', 'World Water Surfaces', compiled.waterGlb);

    const ops: MotionOpRequest[] = [];

    // Optionally remove any previous Worldbuilder root group cleanly
    const activeScene = doc.scenes.find((s) => s.id === doc.activeSceneId) ?? doc.scenes[0];
    if (input.replaceExistingWorld && activeScene) {
      const existingRoots = activeScene.nodes.filter(
        (n) => n.parentId === null && n.props?.worldbuilderRoot === true,
      );
      for (const root of existingRoots) {
        ops.push({ op: 'scene.node.remove', nodeId: root.id });
      }
    }

    // Register all newly staged assets (starter kit + compiled world meshes)
    for (const asset of addedAssets) {
      ops.push({ op: 'asset.add', ...asset });
    }

    // Widen active camera clip & frame an overview when it's still at the starter pose.
    const camNode = activeScene?.nodes.find((n) => n.type.startsWith('camera.'));
    if (camNode) {
      const worldSpan = Math.max(120, compiled.bounds.width, compiled.bounds.depth);
      const isStarterPose =
        Math.hypot(
          camNode.transform.position[0] - 3.7,
          camNode.transform.position[1] - 2.7,
          camNode.transform.position[2] - 5.1,
        ) < 1.0;
      ops.push({
        op: 'scene.node.update',
        nodeId: camNode.id,
        ...(isStarterPose
          ? {
              transform: {
                position: [worldSpan * 0.32, Math.max(45, worldSpan * 0.22), worldSpan * 0.42],
              },
            }
          : {}),
        props: {
          far: Math.max(4000, Number(camNode.props.far ?? 60)),
        },
      });
    }

    const worldGroupId = createMotionId('scene');
    ops.push({
      op: 'scene.node.add',
      nodeId: worldGroupId,
      type: 'scene.group',
      name: 'World',
      props: { worldbuilderRoot: true },
    });

    if (input.includeSky !== false) {
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.sky',
        name: 'World Sky & Sun',
        parentId: worldGroupId,
        props: {
          timeOfDay: input.timeOfDay ?? 15.5,
          worldRadius: Math.max(compiled.bounds.width, compiled.bounds.depth) * 0.65,
        },
      });
    }

    if (terrainAssetId) {
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.terrain',
        name: 'Terrain',
        parentId: worldGroupId,
        props: {
          assetId: terrainAssetId,
          width: compiled.bounds.width,
          depth: compiled.bounds.depth,
          minY: compiled.bounds.minY,
          maxY: compiled.bounds.maxY,
          receiveShadow: true,
        },
      });
    }

    if (roadsAssetId) {
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.roads',
        name: 'Roads & Sidewalks',
        parentId: worldGroupId,
        props: {
          assetId: roadsAssetId,
          receiveShadow: true,
        },
      });
    }

    const addModelMesh = (assetId: string | null, name: string) => {
      if (!assetId) return;
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'model.gltf',
        name,
        parentId: worldGroupId,
        props: { assetId, castShadow: true, receiveShadow: true },
      });
    };

    addModelMesh(fallbackAssetId, 'Complex Buildings');
    addModelMesh(sportsAssetId, 'Sports Surfaces');
    addModelMesh(waterAssetId, 'Water Surfaces');

    const addInstancedLayer = (
      name: string,
      category: 'residential' | 'apartments' | 'commercial' | 'foliage',
      pool: WorldModelPoolEntry[],
      instances: CompiledWorldScene['residentialInstances'],
    ) => {
      if (instances.length === 0 || pool.length === 0) return;
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.instanced-props',
        name,
        parentId: worldGroupId,
        props: {
          category,
          poolAssetIds: pool.map((p) => p.assetId),
          instances,
          castShadow: true,
          receiveShadow: true,
        },
      });
    };

    addInstancedLayer('Residential Houses', 'residential', pools.residential, compiled.residentialInstances);
    addInstancedLayer('Apartments', 'apartments', pools.apartments, compiled.apartmentInstances);
    addInstancedLayer('Commercial Buildings', 'commercial', pools.commercial, compiled.commercialInstances);
    addInstancedLayer('Foliage & Trees', 'foliage', pools.foliage, compiled.foliageInstances);

    if (compiled.roadSplines.length > 0 && pools.vehicles.length > 0) {
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.traffic-spline',
        name: 'Road Traffic',
        parentId: worldGroupId,
        props: {
          kind: 'vehicle',
          poolAssetIds: pools.vehicles.map((p) => p.assetId),
          splines: compiled.roadSplines,
          speedScale: 1,
          timeOffset: 0,
        },
      });
    }

    if (compiled.pedestrianSplines.length > 0 && pools.pedestrians.length > 0) {
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.traffic-spline',
        name: 'Pedestrians',
        parentId: worldGroupId,
        props: {
          kind: 'pedestrian',
          poolAssetIds: pools.pedestrians.map((p) => p.assetId),
          splines: compiled.pedestrianSplines,
          speedScale: 1,
          timeOffset: 0,
        },
      });
    }

    for (const hotspot of compiled.hotspots) {
      ops.push({
        op: 'scene.node.add',
        nodeId: createMotionId('scene'),
        type: 'world.hotspot',
        name: hotspot.title,
        parentId: worldGroupId,
        transform: { position: hotspot.position },
        props: {
          title: hotspot.title,
          description: hotspot.description ?? '',
          category: hotspot.category,
          cameraPosition: hotspot.cameraPosition,
          cameraTarget: hotspot.cameraTarget,
        },
      });
    }

    return {
      ops,
      assets: addedAssets,
      stats: compiled.stats,
      bounds: compiled.bounds,
      datumMeters: compiled.datumMeters,
      worldGroupId,
    };
  }
}
