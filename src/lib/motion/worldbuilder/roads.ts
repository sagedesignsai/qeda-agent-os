/**
 * lib/motion/worldbuilder/roads.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Road ribbon geometry (asphalt, raised sidewalks, dashed centerlines) and
 * 3D vehicle / pedestrian spline extraction snapped to graded terrain.
 */

import type { LocalProjection } from './projection';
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
  if (lanes && lanes > 0) return Math.max(3, Math.min(28, lanes * 3.4));
  switch (kind) {
    case 'motorway':
    case 'trunk':
      return 14;
    case 'primary':
      return 11;
    case 'secondary':
      return 9;
    case 'tertiary':
      return 7.5;
    case 'residential':
      return 6;
    case 'service':
      return 4.2;
    case 'cycleway':
      return 2.4;
    case 'footway':
    case 'track':
      return 2.0;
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

/** Subdivide polyline segments to max ~8m so ribbons hug sloped terrain cleanly. */
function densifyPolyline2D(points: readonly Point2D[], maxStep = 8): Point2D[] {
  if (points.length < 2) return [...points];
  const out: Point2D[] = [points[0]];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(dist / maxStep));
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

  for (const road of params.roads) {
    if (road.points.length < 2) continue;
    const projected = road.points.map((pt) => params.projection.project(pt));
    const dense = densifyPolyline2D(projected, 8);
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

      const ya = params.sampler.sampleHeight(a[0], a[1]) + yOffset;
      const yb = params.sampler.sampleHeight(b[0], b[1]) + yOffset;

      const aL: [number, number, number] = [a[0] - na[0] * halfW, ya, a[1] - na[1] * halfW];
      const aR: [number, number, number] = [a[0] + na[0] * halfW, ya, a[1] + na[1] * halfW];
      const bR: [number, number, number] = [b[0] + nb[0] * halfW, yb, b[1] + nb[1] * halfW];
      const bL: [number, number, number] = [b[0] - nb[0] * halfW, yb, b[1] - nb[1] * halfW];

      targetMesh.addQuad(aL, aR, bR, bL, 0, accumDist / 4, 1, (accumDist + segLen) / 4);

      if (isVehicle) {
        // Sidewalk strips flanking vehicle roads
        const swWidth = road.kind === 'service' ? 1.1 : 1.8;
        const swY_a = ya + 0.06;
        const swY_b = yb + 0.06;
        const outW = halfW + swWidth;

        sidewalk.addQuad(
          [a[0] - na[0] * outW, swY_a, a[1] - na[1] * outW],
          [a[0] - na[0] * halfW, swY_a, a[1] - na[1] * halfW],
          [b[0] - nb[0] * halfW, swY_b, b[1] - nb[1] * halfW],
          [b[0] - nb[0] * outW, swY_b, b[1] - nb[1] * outW],
        );
        sidewalk.addQuad(
          [a[0] + na[0] * halfW, swY_a, a[1] + na[1] * halfW],
          [a[0] + na[0] * outW, swY_a, a[1] + na[1] * outW],
          [b[0] + nb[0] * outW, swY_b, b[1] + nb[1] * outW],
          [b[0] + nb[0] * halfW, swY_b, b[1] + nb[1] * halfW],
        );

        // Dashed center line on roads wider than 5.5m
        if (width >= 5.5 && Math.floor(accumDist / 6) % 2 === 0) {
          const markHalf = 0.09;
          const mYa = ya + 0.02;
          const mYb = yb + 0.02;
          marking.addQuad(
            [a[0] - na[0] * markHalf, mYa, a[1] - na[1] * markHalf],
            [a[0] + na[0] * markHalf, mYa, a[1] + na[1] * markHalf],
            [b[0] + nb[0] * markHalf, mYb, b[1] + nb[1] * markHalf],
            [b[0] - nb[0] * markHalf, mYb, b[1] - nb[1] * markHalf],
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

  return {
    asphaltMesh: asphalt.build('WorldRoadsAsphalt', [0.18, 0.19, 0.21, 1], 0.85),
    sidewalkMesh: sidewalk.build('WorldSidewalks', [0.64, 0.63, 0.60, 1], 0.9),
    markingMesh: marking.build('WorldRoadMarkings', [0.92, 0.90, 0.84, 1], 0.6),
    roadSplines,
    pedestrianSplines,
    localRoads,
  };
}
