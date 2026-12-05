/**
 * lib/motion/worldbuilder/compile.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure deterministic Worldbuilder compiler: takes an OSM dataset, DEM grid,
 * and build options and produces GLB byte buffers, prop instances, splines,
 * and hotspot specs centered in local meters.
 */

import { encodeMeshesToGlb } from './glb-writer';
import { compileParcelsAndProps } from './parcels';
import { createLocalProjection } from './projection';
import { compileRoadNetwork, defaultRoadWidth } from './roads';
import { buildGradedTerrain } from './terrain';
import type {
  WorldBuildOptions,
  WorldDemGrid,
  WorldHotspotSpec,
  WorldOsmDataset,
  WorldPropInstance,
  WorldSplinePath,
} from './types';

export type CompiledWorldScene = {
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number; width: number; depth: number; minY: number; maxY: number };
  datumMeters: number;
  terrainGrid: { cols: number; rows: number; heights: number[] };
  terrainGlb: Uint8Array;
  roadsGlb: Uint8Array | null;
  fallbackBuildingsGlb: Uint8Array | null;
  sportsGlb: Uint8Array | null;
  waterGlb: Uint8Array | null;
  residentialInstances: WorldPropInstance[];
  apartmentInstances: WorldPropInstance[];
  commercialInstances: WorldPropInstance[];
  foliageInstances: WorldPropInstance[];
  roadSplines: WorldSplinePath[];
  pedestrianSplines: WorldSplinePath[];
  hotspots: WorldHotspotSpec[];
  stats: {
    roadCount: number;
    buildingFootprints: number;
    residentialCount: number;
    apartmentCount: number;
    commercialCount: number;
    foliageCount: number;
    synthesizedLots: number;
    excludedHeroObjects: number;
    splineCount: number;
    hotspotCount: number;
  };
};

export async function compileWorldScene(
  dataset: WorldOsmDataset,
  dem: WorldDemGrid | null,
  options: WorldBuildOptions,
): Promise<CompiledWorldScene> {
  const projection = createLocalProjection(options.bbox);
  const heroParcel = options.heroParcel?.map((pt) => projection.project(pt));

  const roadCorridors = dataset.roads
    .filter((road) => road.points.length >= 2)
    .map((road) => ({
      points: road.points.map((pt) => projection.project(pt)),
      halfWidth: defaultRoadWidth(road.kind, road.lanes) * 0.5,
    }));

  const terrain = buildGradedTerrain({
    projection,
    dem,
    exaggeration: options.terrainExaggeration,
    resolution: options.terrainResolution,
    roadCorridors,
    heroParcel,
    flattenHeroParcel: options.flattenHeroParcel,
    heroParcelElevation: options.heroParcelElevation,
  });

  const roads = compileRoadNetwork({
    roads: dataset.roads,
    projection,
    sampler: terrain.sampler,
    trafficDensity: options.trafficDensity,
  });

  const parcels = compileParcelsAndProps({
    projection,
    sampler: terrain.sampler,
    roads,
    buildings: dataset.buildings,
    landuse: dataset.landuse,
    trees: dataset.trees,
    heroParcel,
    pools: options.pools,
    synthesizeSparseLots: options.synthesizeSparseLots,
    syntheticLotDensity: options.syntheticLotDensity,
    foliageDensity: options.foliageDensity,
    seed: options.seed,
  });

  const terrainGlb = await encodeMeshesToGlb([terrain.mesh]);
  const roadMeshes = [roads.asphaltMesh, roads.sidewalkMesh, roads.markingMesh].filter(
    (mesh) => mesh.indices.length > 0,
  );
  const roadsGlb = roadMeshes.length > 0 ? await encodeMeshesToGlb(roadMeshes) : null;
  const fallbackBuildingsGlb = parcels.fallbackBuildingsMesh
    ? await encodeMeshesToGlb([parcels.fallbackBuildingsMesh])
    : null;
  const sportsGlb = parcels.sportsFeaturesMesh
    ? await encodeMeshesToGlb([parcels.sportsFeaturesMesh])
    : null;
  const waterGlb = parcels.waterMesh ? await encodeMeshesToGlb([parcels.waterMesh]) : null;

  const terrainGridResolution = 32;
  const terrainGridHeights: number[] = [];
  for (let row = 0; row <= terrainGridResolution; row += 1) {
    for (let col = 0; col <= terrainGridResolution; col += 1) {
      const x = projection.bounds.minX + (col / terrainGridResolution) * projection.bounds.width;
      const z = projection.bounds.minZ + (row / terrainGridResolution) * projection.bounds.depth;
      terrainGridHeights.push(terrain.sampler.sampleHeight(x, z));
    }
  }

  // Build clickable POI hotspots from OSM POIs + Hero Parcel center
  const hotspots: WorldHotspotSpec[] = [];
  if (heroParcel && heroParcel.length >= 3) {
    let cx = 0;
    let cz = 0;
    for (const [x, z] of heroParcel) {
      cx += x;
      cz += z;
    }
    cx /= heroParcel.length;
    cz /= heroParcel.length;
    const cy = terrain.sampler.sampleHeight(cx, cz);
    hotspots.push({
      id: 'hotspot-hero-site',
      title: 'Hero Site',
      description: 'Primary architectural development parcel',
      category: 'landmark',
      position: [cx, cy + 8, cz],
      cameraPosition: [cx + 42, cy + 28, cz + 48],
      cameraTarget: [cx, cy + 4, cz],
    });
  }

  for (const poi of dataset.pois.slice(0, 12)) {
    const [px, pz] = projection.project(poi.point);
    const py = terrain.sampler.sampleHeight(px, pz);
    hotspots.push({
      id: `hotspot-${poi.id}`,
      title: poi.name,
      description: poi.description,
      category: poi.category,
      position: [px, py + 6, pz],
      cameraPosition: [px + 28, py + 18, pz + 32],
      cameraTarget: [px, py + 2, pz],
    });
  }

  return {
    bounds: {
      ...projection.bounds,
      minY: terrain.minY,
      maxY: terrain.maxY,
    },
    datumMeters: terrain.sampler.datumMeters,
    terrainGrid: {
      cols: terrainGridResolution + 1,
      rows: terrainGridResolution + 1,
      heights: terrainGridHeights,
    },
    terrainGlb,
    roadsGlb,
    fallbackBuildingsGlb,
    sportsGlb,
    waterGlb,
    residentialInstances: parcels.residentialInstances,
    apartmentInstances: parcels.apartmentInstances,
    commercialInstances: parcels.commercialInstances,
    foliageInstances: parcels.foliageInstances,
    roadSplines: roads.roadSplines,
    pedestrianSplines: roads.pedestrianSplines,
    hotspots,
    stats: {
      roadCount: dataset.roads.length,
      buildingFootprints: dataset.buildings.length,
      residentialCount: parcels.residentialInstances.length,
      apartmentCount: parcels.apartmentInstances.length,
      commercialCount: parcels.commercialInstances.length,
      foliageCount: parcels.foliageInstances.length,
      synthesizedLots: parcels.synthesizedCount,
      excludedHeroObjects: parcels.excludedCount,
      splineCount: roads.roadSplines.length + roads.pedestrianSplines.length,
      hotspotCount: hotspots.length,
    },
  };
}
