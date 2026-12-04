/**
 * lib/motion/worldbuilder/roads.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Road ribbon geometry (asphalt, raised sidewalks, dashed centerlines) and
 * 3D vehicle / pedestrian spline extraction snapped to graded terrain.
 */

import type { LocalProjection } from './projection';
import { distanceToPolyline2D } from './projection';
import type { TerrainSampler } from './terrain';
import type {
  CompiledMeshData,
  CompiledRoadNetwork,
  OsmRoadFeature,
  OsmRoadKind,
  Point2D,
  WorldSplinePath,
} from './types';

export function defaultRoadWidth(kind: OsmRoadKind, lanes?: number): number {
  // Modern lane widths: 3.75m standard (US: 3.66-3.75m, Europe: 3.5-3.75m)
  if (lanes && lanes > 0) return Math.max(3.75, Math.min(32, lanes * 3.75));
  switch (kind) {
    case 'motorway':
    case 'trunk':
      return 15; // 4 lanes × 3.75m
    case 'primary':
      return 11; // 2 lanes + center, typical arterial
    case 'secondary':
      return 9.5; // 2 lanes, state highway
    case 'tertiary':
      return 7.5; // 2 lanes, local
    case 'residential':
      return 6.5; // 2 lanes, tight residential
    case 'service':
      return 4.5; // 1.5 lanes
    case 'cycleway':
      return 2.4; // Single bike lane
    case 'footway':
    case 'track':
      return 2.0; // Pedestrian/dirt
  }
}

function isVehicleRoad(kind: OsmRoadKind): boolean {
  return kind !== 'footway' && kind !== 'cycleway' && kind !== 'track';
}

class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

  addQuad(
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    u0 = 0,
    v0 = 0,
    u1 = 1,
    v1 = 1,
    normal: [number, number, number] = [0, 1, 0],
  ): void {
    const base = this.pos.length / 3;
    this.pos.push(...p0, ...p1, ...p2, ...p3);
    this.nrm.push(...normal, ...normal, ...normal, ...normal);
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  build(
    name: string,
    baseColorFactor: [number, number, number, number],
    roughnessFactor: number,
    metallicFactor = 0,
  ): CompiledMeshData {
    return {
      name,
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      indices: new Uint32Array(this.idx),
      baseColorFactor,
      roughnessFactor,
      metallicFactor,
    };
  }
}

function polylineNormals2D(points: readonly Point2D[]): Point2D[] {
  const result: Point2D[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    // Perpendicular in XZ plane
    result.push([-dz / len, dx / len]);
  }
  return result;
}

/**
 * Subdivide polyline segments adaptively based on distance and slope.
 * Shorter steps (4m) on steep terrain, longer (8m) on flat.
 * This ensures roads hug sloped terrain without excessive vertices.
 */
function densifyPolyline2D(
  points: readonly Point2D[],
  sampler?: { sampleHeight: (x: number, z: number) => number },
  maxStep = 8,
): Point2D[] {
  if (points.length < 2) return [...points];
  const out: Point2D[] = [points[0]];
  
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    
    // Adaptive step size: check terrain slope if sampler provided
    let adaptiveStep = maxStep;
    if (sampler) {
      const aElev = sampler.sampleHeight(a[0], a[1]);
      const bElev = sampler.sampleHeight(b[0], b[1]);
      const elevChange = Math.abs(bElev - aElev);
      const slope = elevChange / Math.max(0.1, dist);
      // Steeper slopes (>0.15 grade ~8.5°) → use 4m steps, flat → 8m
      adaptiveStep = Math.max(3, Math.min(maxStep, maxStep - slope * 30));
    }
    
    const steps = Math.max(1, Math.ceil(dist / adaptiveStep));
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function compileRoadNetwork(params: {
  roads: readonly OsmRoadFeature[];
  projection: LocalProjection;
  sampler: TerrainSampler;
  trafficDensity?: number;
}): CompiledRoadNetwork {
  const asphalt = new MeshBuilder();
  const sidewalk = new MeshBuilder();
  const marking = new MeshBuilder();

  const roadSplines: WorldSplinePath[] = [];
  const pedestrianSplines: WorldSplinePath[] = [];
  const localRoads: CompiledRoadNetwork['localRoads'] = [];
  const density = Math.max(0, Math.min(1, params.trafficDensity ?? 0.6));

  /**
   * Detect road intersections and generate intersection quads.
   * Returns map of intersection points for blending at road junctions.
   */
  const findIntersections = (
    roads: CompiledRoadNetwork['localRoads'],
  ): Map<string, { x: number; z: number; roads: string[] }> => {
    const intersections = new Map<string, { x: number; z: number; roads: string[] }>();
    for (let i = 0; i < roads.length; i += 1) {
      for (let j = i + 1; j < roads.length; j += 1) {
        const r1 = roads[i];
        const r2 = roads[j];
        // Check for line intersection with tolerance of road width
        for (let p1 = 0; p1 < r1.points.length - 1; p1 += 1) {
          for (let p2 = 0; p2 < r2.points.length - 1; p2 += 1) {
            const a1 = r1.points[p1];
            const a2 = r1.points[p1 + 1];
            const b1 = r2.points[p2];
            const b2 = r2.points[p2 + 1];
            // Simple AABB proximity check for intersections
            const minDist = Math.min(
              distanceToPolyline2D(a1, [b1, b2]),
              distanceToPolyline2D(a2, [b1, b2]),
              distanceToPolyline2D(b1, [a1, a2]),
              distanceToPolyline2D(b2, [a1, a2]),
            );
            // If roads within 1.5m, likely an intersection
            if (minDist < 1.5 && minDist > 0.1) {
              const intKey = `${i}_${j}_${p1}_${p2}`;
              const ix = (a1[0] + a2[0] + b1[0] + b2[0]) * 0.25;
              const iz = (a1[1] + a2[1] + b1[1] + b2[1]) * 0.25;
              if (!intersections.has(intKey)) {
                intersections.set(intKey, { x: ix, z: iz, roads: [r1.id, r2.id] });
              }
            }
          }
        }
      }
    }
    return intersections;
  };

  for (const road of params.roads) {
    if (road.points.length < 2) continue;
    const projected = road.points.map((pt) => params.projection.project(pt));
    // Pass terrain sampler for adaptive slope-based densification
    const dense = densifyPolyline2D(projected, params.sampler, 8);
    const width = defaultRoadWidth(road.kind, road.lanes);
    const halfW = width * 0.5;
    const isVehicle = isVehicleRoad(road.kind);
    const norms = polylineNormals2D(dense);

    localRoads.push({
      id: road.id,
      name: road.name,
      kind: road.kind,
      width,
      points: dense,
    });

    const targetMesh = isVehicle ? asphalt : sidewalk;
    const yOffset = isVehicle ? 0.06 : 0.09;
    let accumDist = 0;

    for (let i = 0; i < dense.length - 1; i += 1) {
      const a = dense[i];
      const b = dense[i + 1];
      const na = norms[i];
      const nb = norms[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.05) continue;

      // Sample each ribbon edge against the graded terrain independently. A
      // single centerline height across the road width makes roads float or
      // cut through the ground on cross-slopes.
      // Add small depth offset (0.06m for asphalt) to prevent z-fighting with terrain
      const aLx = a[0] - na[0] * halfW;
      const aLz = a[1] - na[1] * halfW;
      const aRx = a[0] + na[0] * halfW;
      const aRz = a[1] + na[1] * halfW;
      const bLx = b[0] - nb[0] * halfW;
      const bLz = b[1] - nb[1] * halfW;
      const bRx = b[0] + nb[0] * halfW;
      const bRz = b[1] + nb[1] * halfW;
      const roadDepthOffset = isVehicle ? 0.06 : 0.09;
      const aLy = params.sampler.sampleHeight(aLx, aLz) + yOffset + roadDepthOffset;
      const aRy = params.sampler.sampleHeight(aRx, aRz) + yOffset + roadDepthOffset;
      const bLy = params.sampler.sampleHeight(bLx, bLz) + yOffset + roadDepthOffset;
      const bRy = params.sampler.sampleHeight(bRx, bRz) + yOffset + roadDepthOffset;

      const aL: [number, number, number] = [aLx, aLy, aLz];
      const aR: [number, number, number] = [aRx, aRy, aRz];
      const bR: [number, number, number] = [bRx, bRy, bRz];
      const bL: [number, number, number] = [bLx, bLy, bLz];

      targetMesh.addQuad(aL, aR, bR, bL, 0, accumDist / 4, 1, (accumDist + segLen) / 4);

      if (isVehicle) {
        // Sidewalk strips flanking vehicle roads
        // Standard sidewalk width: 1.5-2.0m (service roads: 1.1m)
        const swWidth = road.kind === 'service' ? 1.1 : (road.kind === 'residential' ? 1.5 : 2.0);
        const outW = halfW + swWidth;
        
        // Sidewalks raised 0.15m above road (standard curb height in US/EU)
        const sidewalkRise = 0.15;
        const roadSurfaceY = yOffset + roadDepthOffset;
        
        const aOuterLeft: [number, number, number] = [
          a[0] - na[0] * outW,
          params.sampler.sampleHeight(a[0] - na[0] * outW, a[1] - na[1] * outW) + roadSurfaceY + sidewalkRise,
          a[1] - na[1] * outW,
        ];
        const aInnerLeft: [number, number, number] = [aLx, aLy + sidewalkRise, aLz];
        const bInnerLeft: [number, number, number] = [bLx, bLy + sidewalkRise, bLz];
        const bOuterLeft: [number, number, number] = [
          b[0] - nb[0] * outW,
          params.sampler.sampleHeight(b[0] - nb[0] * outW, b[1] - nb[1] * outW) + roadSurfaceY + sidewalkRise,
          b[1] - nb[1] * outW,
        ];
        const aInnerRight: [number, number, number] = [aRx, aRy + sidewalkRise, aRz];
        const aOuterRight: [number, number, number] = [
          a[0] + na[0] * outW,
          params.sampler.sampleHeight(a[0] + na[0] * outW, a[1] + na[1] * outW) + roadSurfaceY + sidewalkRise,
          a[1] + na[1] * outW,
        ];
        const bOuterRight: [number, number, number] = [
          b[0] + nb[0] * outW,
          params.sampler.sampleHeight(b[0] + nb[0] * outW, b[1] + nb[1] * outW) + roadSurfaceY + sidewalkRise,
          b[1] + nb[1] * outW,
        ];
        const bInnerRight: [number, number, number] = [bRx, bRy + sidewalkRise, bRz];

        sidewalk.addQuad(
          aOuterLeft,
          aInnerLeft,
          bInnerLeft,
          bOuterLeft,
        );
        sidewalk.addQuad(
          aInnerRight,
          aOuterRight,
          bOuterRight,
          bInnerRight,
        );

        // Road lane markings (dashed center, solid edges on highway)
        // Dashed center line on 2+ lane roads wider than 5.5m
        if (width >= 5.5 && Math.floor(accumDist / 6) % 2 === 0) {
          const markHalf = 0.09;
          const mYa = params.sampler.sampleHeight(a[0], a[1]) + yOffset + 0.02;
          const mYb = params.sampler.sampleHeight(b[0], b[1]) + yOffset + 0.02;
          marking.addQuad(
            [a[0] - na[0] * markHalf, mYa, a[1] - na[1] * markHalf],
            [a[0] + na[0] * markHalf, mYa, a[1] + na[1] * markHalf],
            [b[0] + nb[0] * markHalf, mYb, b[1] + nb[1] * markHalf],
            [b[0] - nb[0] * markHalf, mYb, b[1] - nb[1] * markHalf],
          );
        }
        
        // Edge markings on motorways/highways (solid white edge lines)
        if ((road.kind === 'motorway' || road.kind === 'trunk') && Math.floor(accumDist / 8) % 2 === 0) {
          const edgeOff = 0.05;
          const edgeY = params.sampler.sampleHeight(a[0], a[1]) + yOffset + 0.015;
          // Left edge
          marking.addQuad(
            [a[0] - na[0] * (halfW - edgeOff), edgeY, a[1] - na[1] * (halfW - edgeOff)],
            [a[0] - na[0] * (halfW + edgeOff), edgeY, a[1] - na[1] * (halfW + edgeOff)],
            [b[0] - nb[0] * (halfW + edgeOff), edgeY, b[1] - nb[1] * (halfW + edgeOff)],
            [b[0] - nb[0] * (halfW - edgeOff), edgeY, b[1] - nb[1] * (halfW - edgeOff)],
          );
          // Right edge
          marking.addQuad(
            [a[0] + na[0] * (halfW - edgeOff), edgeY, a[1] + na[1] * (halfW - edgeOff)],
            [a[0] + na[0] * (halfW + edgeOff), edgeY, a[1] + na[1] * (halfW + edgeOff)],
            [b[0] + nb[0] * (halfW + edgeOff), edgeY, b[1] + nb[1] * (halfW + edgeOff)],
            [b[0] + nb[0] * (halfW - edgeOff), edgeY, b[1] + nb[1] * (halfW - edgeOff)],
          );
        }
      }

      accumDist += segLen;
    }

    // Splines for traffic/pedestrians when long enough
    if (accumDist >= 25 && density > 0) {
      if (isVehicle) {
        const laneOffset = width >= 6 ? halfW * 0.42 : 0;
        const points3D = dense.map((pt, idx): [number, number, number] => {
          const n = norms[idx];
          const px = pt[0] + n[0] * laneOffset;
          const pz = pt[1] + n[1] * laneOffset;
          return [px, params.sampler.sampleHeight(px, pz) + 0.08, pz];
        });
        roadSplines.push({
          id: `spline_veh_${road.id}`,
          name: road.name ?? `Road ${road.id}`,
          kind: 'vehicle',
          points: points3D,
          speed: road.kind === 'primary' || road.kind === 'trunk' ? 11 : 7.5,
          count: Math.max(1, Math.round((accumDist / 45) * density)),
          closed: false,
        });
      } else {
        const points3D = dense.map((pt): [number, number, number] => [
          pt[0],
          params.sampler.sampleHeight(pt[0], pt[1]) + 0.1,
          pt[1],
        ]);
        pedestrianSplines.push({
          id: `spline_ped_${road.id}`,
          name: road.name ?? `Path ${road.id}`,
          kind: 'pedestrian',
          points: points3D,
          speed: 1.4,
          count: Math.max(1, Math.round((accumDist / 25) * density)),
          closed: false,
        });
      }
    }
  }

  // Generate intersection quads to blend roads cleanly at crossings
  // This prevents Y-junction gaps and smooths traffic flow
  const intersections = findIntersections(localRoads);
  for (const intData of intersections.values()) {
    // Create small intersection quad (3x3m) covering the crossing
    const intRadius = 1.5;
    const intY = params.sampler.sampleHeight(intData.x, intData.z) + 0.06;
    const intRise = 0.15; // Same as sidewalk for elevation continuity
    
    const intCorners: [number, number, number][] = [
      [intData.x - intRadius, intY + intRise, intData.z - intRadius],
      [intData.x + intRadius, intY + intRise, intData.z - intRadius],
      [intData.x + intRadius, intY + intRise, intData.z + intRadius],
      [intData.x - intRadius, intY + intRise, intData.z + intRadius],
    ];
    
    // Blend intersection with slightly lighter asphalt for visibility
    asphalt.addQuad(intCorners[0], intCorners[1], intCorners[2], intCorners[3], 0, 0, 1, 1);
  }

  return {
    asphaltMesh: asphalt.build('WorldRoadsAsphalt', [0.18, 0.19, 0.21, 1], 0.85),
    sidewalkMesh: sidewalk.build('WorldSidewalks', [0.64, 0.63, 0.60, 1], 0.9),
    markingMesh: marking.build('WorldRoadMarkings', [0.92, 0.90, 0.84, 1], 0.6),
    roadSplines,
    pedestrianSplines,
    localRoads,
  };
}
