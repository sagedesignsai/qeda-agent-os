/**
 * lib/motion/worldbuilder/parcels.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Building footprint extraction, Hero Parcel exclusion, hybrid GLB instancing
 * vs. procedural extruded fallback, sparse residential lot synthesis, sports /
 * water landuse surfaces, and street/park foliage scattering.
 */

import { mulberry32, seededRange } from '../random';
import {
  computeMinimumOrientedBox2D,
  distanceToPolyline2D,
  pointInPolygon2D,
  polygonCentroid2D,
  polygonSignedArea2D,
  type LocalProjection,
} from './projection';
import type { TerrainSampler } from './terrain';
import type {
  CompiledMeshData,
  CompiledParcelsResult,
  CompiledRoadNetwork,
  OsmBuildingFeature,
  OsmLanduseFeature,
  OsmTreeFeature,
  Point2D,
  WorldModelPoolEntry,
  WorldPropInstance,
  WorldPropertyPools,
} from './types';

const DEFAULT_NOMINAL_HOUSE: [number, number, number] = [10, 6, 8];
const DEFAULT_NOMINAL_APARTMENT: [number, number, number] = [22, 16, 14];
const DEFAULT_NOMINAL_COMMERCIAL: [number, number, number] = [18, 8, 14];

const HOUSE_TINTS = ['#f4efe6', '#ede2d5', '#e4d9cc', '#f0ece4', '#dde3e8'];
const TREE_TINTS = ['#4e7d3c', '#5b8a42', '#446f35', '#659448'];

function pickWeightedIndex(rng: () => number, pool: readonly WorldModelPoolEntry[]): number {
  if (pool.length <= 1) return 0;
  let total = 0;
  for (const item of pool) total += Math.max(0.01, item.weight ?? 1);
  let target = rng() * total;
  for (let i = 0; i < pool.length; i += 1) {
    target -= Math.max(0.01, pool[i].weight ?? 1);
    if (target <= 0) return i;
  }
  return pool.length - 1;
}

/**
 * Estimate building height with accuracy hierarchy:
 * 1. Explicit height tag (meters) - most accurate
 * 2. Building levels * 3.5m (better than 3.2m, accounts for first floor height)
 * 3. Building type defaults
 * 4. Add ±0.5m variance for realistic roofline variation
 */
function defaultEstimatedHeight(building: OsmBuildingFeature, seed: number): number {
  let baseHeight: number;

  // Priority 1: Explicit height tag
  if (building.heightMeters && building.heightMeters > 0) {
    baseHeight = building.heightMeters;
  }
  // Priority 2: Building levels (3.5m per level = 4m floor-to-floor - 0.5m slab)
  else if (building.levels && building.levels > 0) {
    baseHeight = building.levels * 3.5;
  }
  // Priority 3: Type-based defaults (updated with better estimates)
  else {
    switch (building.kind) {
      case 'apartments':
        baseHeight = 15;
        break;
      case 'commercial':
      case 'industrial':
        baseHeight = 9.2;
        break;
      case 'sports':
        baseHeight = 11;
        break;
      case 'residential':
        baseHeight = 6.5;
        break;
      default:
        baseHeight = 5.8;
    }
  }

  // Priority 4: Add realistic roofline variance (±0.5m) using seeded RNG
  const rng = mulberry32(seed);
  const variance = (rng() - 0.5) * 1.0; // ±0.5m
  return Math.max(1.5, baseHeight + variance);
}

function insideHeroParcel(point: Point2D, heroParcel: readonly Point2D[] | null): boolean {
  if (!heroParcel || heroParcel.length < 3) return false;
  return pointInPolygon2D(point, heroParcel);
}

/** Fan-triangulate simple polygons + extrude side walls for fallback/landuse meshes. */
class PolygonExtruder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /**
   * Add extruded polygon with optional depth offset to prevent z-fighting.
   * @param depthOffset - vertical offset to prevent z-fighting (0.12 for buildings)
   */
  addExtrudedPolygon(
    polygon: readonly Point2D[],
    baseY: number,
    height: number,
    color: [number, number, number],
    depthOffset = 0,
  ): void {
    if (polygon.length < 3) return;
    // Ensure consistent CCW winding in XZ
    const pts = polygonSignedArea2D(polygon) < 0 ? [...polygon].reverse() : [...polygon];
    const topY = baseY + height + depthOffset;
    const centroid = polygonCentroid2D(pts);

    // Roof / top cap: use ear clipping for concave polygons to avoid overlaps
    // For now, fan triangulation from centroid (acceptable for most building footprints)
    // TODO: integrate earcut for strictly correct concave/multi-hole polygons
    const centerIdx = this.pos.length / 3;
    this.pos.push(centroid[0], topY, centroid[1]);
    this.nrm.push(0, 1, 0);
    this.uv.push(0.5, 0.5);
    this.col.push(...color);

    const ringStart = this.pos.length / 3;
    for (const [x, z] of pts) {
      this.pos.push(x, topY, z);
      this.nrm.push(0, 1, 0);
      this.uv.push(x * 0.05, z * 0.05);
      this.col.push(...color);
    }
    for (let i = 0; i < pts.length; i += 1) {
      const next = (i + 1) % pts.length;
      this.idx.push(centerIdx, ringStart + next, ringStart + i);
    }

    if (height <= 0.01) return;

    // Side walls (slightly darker shade for depth readability)
    const wallColor: [number, number, number] = [
      color[0] * 0.85,
      color[1] * 0.85,
      color[2] * 0.85,
    ];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const ex = b[0] - a[0];
      const ez = b[1] - a[1];
      const len = Math.hypot(ex, ez) || 1;
      const nx = ez / len;
      const nz = -ex / len;

      const vBase = this.pos.length / 3;
      this.pos.push(
        a[0], baseY, a[1],
        b[0], baseY, b[1],
        b[0], topY, b[1],
        a[0], topY, a[1],
      );
      for (let k = 0; k < 4; k += 1) {
        this.nrm.push(nx, 0, nz);
        this.col.push(...wallColor);
      }
      this.uv.push(0, 0, len * 0.1, 0, len * 0.1, height * 0.1, 0, height * 0.1);
      this.idx.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    }
  }

  get hasGeometry(): boolean {
    return this.idx.length > 0;
  }

  build(name: string, roughnessFactor: number): CompiledMeshData | null {
    if (!this.hasGeometry) return null;
    return {
      name,
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      colors: new Float32Array(this.col),
      indices: new Uint32Array(this.idx),
      baseColorFactor: [1, 1, 1, 1],
      roughnessFactor,
      metallicFactor: 0.02,
    };
  }
}

export function compileParcelsAndProps(params: {
  projection: LocalProjection;
  sampler: TerrainSampler;
  roads: CompiledRoadNetwork;
  buildings: readonly OsmBuildingFeature[];
  landuse: readonly OsmLanduseFeature[];
  trees: readonly OsmTreeFeature[];
  heroParcel?: readonly Point2D[] | null;
  pools: Partial<WorldPropertyPools>;
  synthesizeSparseLots?: boolean;
  syntheticLotDensity?: number;
  foliageDensity?: number;
  seed?: number;
}): CompiledParcelsResult {
  const rng = mulberry32(params.seed ?? 1337);
  const hero = params.heroParcel && params.heroParcel.length >= 3 ? params.heroParcel : null;

  // Build landuse exclusion zones (water, pitch, track, park, parking)
  const exclusionZones = params.landuse
    .filter((lu) => ['water', 'pitch', 'track', 'park', 'parking', 'pool'].includes(lu.kind))
    .map((lu) => ({
      polygon: lu.polygon.map((pt) => params.projection.project(pt)),
      kind: lu.kind,
    }));

  /**
   * Check if a point should be excluded (in water, park, pitch, etc.)
   */
  const shouldExcludePoint = (pt: Point2D): boolean => {
    for (const zone of exclusionZones) {
      if (pointInPolygon2D(pt, zone.polygon)) {
        return true;
      }
    }
    return false;
  };

  const residentialInstances: WorldPropInstance[] = [];
  const apartmentInstances: WorldPropInstance[] = [];
  const commercialInstances: WorldPropInstance[] = [];
  const foliageInstances: WorldPropInstance[] = [];

  const fallbackExtruder = new PolygonExtruder();
  const sportsExtruder = new PolygonExtruder();
  const waterExtruder = new PolygonExtruder();

  const placedFootprints: Array<{ center: Point2D; radius: number }> = [];
  let excludedCount = 0;

  const residentialPool = params.pools.residential ?? [];
  const apartmentPool = params.pools.apartments ?? [];
  const commercialPool = params.pools.commercial ?? [];
  const foliagePool = params.pools.foliage ?? [];

  for (const building of params.buildings) {
    if (building.polygon.length < 3) continue;
    const poly = building.polygon.map((pt) => params.projection.project(pt));
    const obb = computeMinimumOrientedBox2D(poly);

    if (insideHeroParcel(obb.center, hero) || poly.some((pt) => insideHeroParcel(pt, hero))) {
      excludedCount += 1;
      continue;
    }

    const groundY = params.sampler.sampleHeight(obb.center[0], obb.center[1]);
    // Create deterministic seed from building center coordinates for consistent variance
    const buildingSeed = Math.floor((obb.center[0] * 73856093) ^ (obb.center[1] * 19349663)) >>> 0;
    const height = defaultEstimatedHeight(building, buildingSeed);
    placedFootprints.push({ center: obb.center, radius: Math.max(obb.width, obb.depth) * 0.55 });

    // Decide whether to instance a GLB from the pool or fall back to extruded geometry.
    const isComplexShape = obb.rectangularity < 0.65 || obb.width > 42 || obb.depth > 32;
    const categoryPool =
      building.kind === 'apartments'
        ? (apartmentPool.length > 0 ? apartmentPool : residentialPool)
        : building.kind === 'commercial' || building.kind === 'industrial' || building.kind === 'sports'
          ? (commercialPool.length > 0 ? commercialPool : apartmentPool)
          : residentialPool;

    if (!isComplexShape && categoryPool.length > 0) {
      const variant = pickWeightedIndex(rng, categoryPool);
      const entry = categoryPool[variant];
      const nominal =
        entry.nominalSize ??
        (building.kind === 'apartments'
          ? DEFAULT_NOMINAL_APARTMENT
          : building.kind === 'commercial' || building.kind === 'industrial'
            ? DEFAULT_NOMINAL_COMMERCIAL
            : DEFAULT_NOMINAL_HOUSE);

      const sx = Math.max(0.45, Math.min(2.6, obb.width / Math.max(1, nominal[0])));
      const sy = Math.max(0.5, Math.min(3.5, height / Math.max(1, nominal[1])));
      const sz = Math.max(0.45, Math.min(2.6, obb.depth / Math.max(1, nominal[2])));
      const tint = HOUSE_TINTS[Math.floor(rng() * HOUSE_TINTS.length)];

      const instance: WorldPropInstance = {
        x: obb.center[0],
        y: groundY,
        z: obb.center[1],
        ry: obb.angle,
        sx,
        sy,
        sz,
        variant,
        tint,
      };

      if (building.kind === 'apartments') apartmentInstances.push(instance);
      else if (building.kind === 'commercial' || building.kind === 'industrial' || building.kind === 'sports') {
        commercialInstances.push(instance);
      } else {
        residentialInstances.push(instance);
      }
    } else {
      const tint =
        building.kind === 'commercial' || building.kind === 'industrial'
          ? ([0.72, 0.74, 0.77] as [number, number, number])
          : ([0.84, 0.78, 0.71] as [number, number, number]);
      // 0.12m depth offset prevents z-fighting with terrain
      fallbackExtruder.addExtrudedPolygon(poly, groundY - 0.5, height + 0.5, tint, 0.12);
    }
  }

  // Synthesize residential lots along residential streets if OSM footprints are sparse.
  let synthesizedCount = 0;
  const shouldSynthesize = params.synthesizeSparseLots !== false;
  const lotDensity = Math.max(0.1, Math.min(1, params.syntheticLotDensity ?? 0.65));
  if (shouldSynthesize && residentialPool.length > 0) {
    const residentialRoads = params.roads.localRoads.filter(
      (road) => road.kind === 'residential' || road.kind === 'tertiary',
    );
    const totalRoadLen = residentialRoads.reduce((sum, road) => {
      let l = 0;
      for (let i = 0; i < road.points.length - 1; i += 1) {
        l += Math.hypot(
          road.points[i + 1][0] - road.points[i][0],
          road.points[i + 1][1] - road.points[i][1],
        );
      }
      return sum + l;
    }, 0);

    // Sparse heuristic: fewer than 1 mapped building per 55m of residential street
    if (totalRoadLen > 30 && residentialInstances.length < totalRoadLen / 55) {
      const lotSpacing = 18 / lotDensity;
      const setback = 13.5;

      for (const road of residentialRoads) {
        for (let i = 0; i < road.points.length - 1; i += 1) {
          const a = road.points[i];
          const b = road.points[i + 1];
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const segLen = Math.hypot(dx, dz);
          if (segLen < lotSpacing * 0.6) continue;

          const dirX = dx / segLen;
          const dirZ = dz / segLen;
          const perpX = -dirZ;
          const perpZ = dirX;
          const roadYaw = -Math.atan2(dirZ, dirX);
          const steps = Math.max(1, Math.floor(segLen / lotSpacing));

          for (let s = 0; s < steps; s += 1) {
            const t = (s + 0.5) / steps;
            const bx = a[0] + dx * t;
            const bz = a[1] + dz * t;

            for (const side of [-1, 1] as const) {
              if (rng() > lotDensity) continue;
              const px = bx + perpX * side * (road.width * 0.5 + setback + seededRange(rng, -1.2, 1.8));
              const pz = bz + perpZ * side * (road.width * 0.5 + setback + seededRange(rng, -1.2, 1.8));

              if (
                px < params.projection.bounds.minX + 10 ||
                px > params.projection.bounds.maxX - 10 ||
                pz < params.projection.bounds.minZ + 10 ||
                pz > params.projection.bounds.maxZ - 10
              ) {
                continue;
              }
              if (insideHeroParcel([px, pz], hero)) continue;
              if (shouldExcludePoint([px, pz])) continue;

              // Do not overlap any road or existing building
              const nearRoad = params.roads.localRoads.some(
                (other) => distanceToPolyline2D([px, pz], other.points) < other.width * 0.5 + 6,
              );
              if (nearRoad) continue;
              const nearExisting = placedFootprints.some(
                (fp) => Math.hypot(fp.center[0] - px, fp.center[1] - pz) < fp.radius + 7,
              );
              if (nearExisting) continue;

              const variant = pickWeightedIndex(rng, residentialPool);
              const groundY = params.sampler.sampleHeight(px, pz);
              const facingYaw = side > 0 ? roadYaw : roadYaw + Math.PI;
              const scaleJitter = seededRange(rng, 0.88, 1.16);
              residentialInstances.push({
                x: px,
                y: groundY,
                z: pz,
                ry: facingYaw + seededRange(rng, -0.05, 0.05),
                sx: scaleJitter,
                sy: seededRange(rng, 0.9, 1.15),
                sz: scaleJitter,
                variant,
                tint: HOUSE_TINTS[Math.floor(rng() * HOUSE_TINTS.length)],
              });
              placedFootprints.push({ center: [px, pz], radius: 7.5 });
              synthesizedCount += 1;
            }
          }
        }
      }
    }
  }

  // Landuse surfaces (sports pitches, running tracks, pools/water)
  for (const land of params.landuse) {
    if (land.polygon.length < 3) continue;
    const poly = land.polygon.map((pt) => params.projection.project(pt));
    const centroid = polygonCentroid2D(poly);
    if (insideHeroParcel(centroid, hero)) continue;
    const y = params.sampler.sampleHeight(centroid[0], centroid[1]) + 0.05;

    // Add small depth offset (0.03m) to prevent z-fighting with terrain
    const depthOffset = 0.03;
    if (land.kind === 'pitch') {
      sportsExtruder.addExtrudedPolygon(poly, y, 0.05, [0.22, 0.52, 0.22], depthOffset);
    } else if (land.kind === 'track') {
      sportsExtruder.addExtrudedPolygon(poly, y, 0.04, [0.68, 0.28, 0.22], depthOffset);
    } else if (land.kind === 'water' || land.kind === 'pool') {
      waterExtruder.addExtrudedPolygon(
        poly,
        y,
        0.03,
        land.kind === 'pool' ? [0.14, 0.62, 0.90] : [0.12, 0.42, 0.64],
        depthOffset,
      );
    }
  }

  // Explicit OSM trees + street-side tree scatter
  const canPlaceTree = (px: number, pz: number): boolean => {
    if (insideHeroParcel([px, pz], hero)) return false;
    if (shouldExcludePoint([px, pz])) return false;
    if (
      params.roads.localRoads.some(
        (road) => distanceToPolyline2D([px, pz], road.points) < road.width * 0.5 + 1.4,
      )
    ) {
      return false;
    }
    if (
      placedFootprints.some(
        (fp) => Math.hypot(fp.center[0] - px, fp.center[1] - pz) < fp.radius + 2.2,
      )
    ) {
      return false;
    }
    return true;
  };

  if (foliagePool.length > 0) {
    for (const tree of params.trees) {
      const pt = params.projection.project(tree.point);
      if (!canPlaceTree(pt[0], pt[1])) continue;
      const scale = seededRange(rng, 0.8, 1.35);
      foliageInstances.push({
        x: pt[0],
        y: params.sampler.sampleHeight(pt[0], pt[1]),
        z: pt[1],
        ry: seededRange(rng, 0, Math.PI * 2),
        sx: scale,
        sy: scale * seededRange(rng, 0.9, 1.15),
        sz: scale,
        variant: pickWeightedIndex(rng, foliagePool),
        tint: TREE_TINTS[Math.floor(rng() * TREE_TINTS.length)],
      });
    }

    const fDensity = Math.max(0, Math.min(1, params.foliageDensity ?? 0.5));
    if (fDensity > 0) {
      const treeSpacing = 26 / Math.max(0.2, fDensity);
      for (const road of params.roads.localRoads) {
        if (road.kind === 'service') continue;
        for (let i = 0; i < road.points.length - 1; i += 1) {
          const a = road.points[i];
          const b = road.points[i + 1];
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const len = Math.hypot(dx, dz);
          if (len < treeSpacing * 0.6) continue;
          const perpX = -dz / len;
          const perpZ = dx / len;
          const count = Math.floor(len / treeSpacing);
          for (let k = 0; k < count; k += 1) {
            if (rng() > fDensity * 0.75) continue;
            const t = (k + 0.5) / Math.max(1, count);
            const side = rng() < 0.5 ? -1 : 1;
            const px = a[0] + dx * t + perpX * side * (road.width * 0.5 + 2.6);
            const pz = a[1] + dz * t + perpZ * side * (road.width * 0.5 + 2.6);
            if (!canPlaceTree(px, pz)) continue;
            const scale = seededRange(rng, 0.75, 1.3);
            foliageInstances.push({
              x: px,
              y: params.sampler.sampleHeight(px, pz),
              z: pz,
              ry: seededRange(rng, 0, Math.PI * 2),
              sx: scale,
              sy: scale * seededRange(rng, 0.9, 1.2),
              sz: scale,
              variant: pickWeightedIndex(rng, foliagePool),
              tint: TREE_TINTS[Math.floor(rng() * TREE_TINTS.length)],
            });
          }
        }
      }
    }
  }

  return {
    residentialInstances,
    apartmentInstances,
    commercialInstances,
    foliageInstances,
    fallbackBuildingsMesh: fallbackExtruder.build('WorldFallbackBuildings', 0.85),
    sportsFeaturesMesh: sportsExtruder.build('WorldSportsSurfaces', 0.85),
    waterMesh: waterExtruder.build('WorldWaterSurfaces', 0.15),
    synthesizedCount,
    excludedCount,
  };
}
