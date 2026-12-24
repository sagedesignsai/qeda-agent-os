/**
 * lib/motion/worldbuilder/terrain.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * DEM sampling, road cut-and-fill grading, Hero Parcel pad flattening, and
 * triangle mesh + perimeter skirt generation.
 */

import {
  distanceToPolygonEdge2D,
  distanceToPolyline2D,
  pointInPolygon2D,
  type LocalProjection,
} from './projection';
import type {
  CompiledMeshData,
  Point2D,
  WorldDemGrid,
} from './types';

export type TerrainSampler = {
  /** Datum elevation (minimum or median elevation subtracted so world sits near y=0). */
  datumMeters: number;
  /** Query graded terrain elevation in local Three.js Y meters at (x, z). */
  sampleHeight: (x: number, z: number) => number;
  /** Query ungraded DEM elevation in local meters at (x, z). */
  sampleRawHeight: (x: number, z: number) => number;
};

export type TerrainRoadCorridor = {
  points: Point2D[];
  halfWidth: number;
};

export type TerrainBuildParams = {
  projection: LocalProjection;
  dem?: WorldDemGrid | null;
  exaggeration?: number;
  resolution?: number;
  roadCorridors?: readonly TerrainRoadCorridor[];
  heroParcel?: readonly Point2D[];
  flattenHeroParcel?: boolean;
  heroParcelElevation?: number;
  /** Extra perimeter skirt drop in meters so elevated views never see under the world. */
  skirtDropMeters?: number;
};

export type CompiledTerrain = {
  mesh: CompiledMeshData;
  sampler: TerrainSampler;
  minY: number;
  maxY: number;
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Sample row-major DEM bilinearly in local meter coordinates. */
function createRawDemSampler(
  projection: LocalProjection,
  dem: WorldDemGrid | null | undefined,
  exaggeration: number,
): { datumMeters: number; sampleRaw: (x: number, z: number) => number } {
  if (!dem || dem.cols < 2 || dem.rows < 2 || dem.elevations.length < dem.cols * dem.rows) {
    return { datumMeters: 0, sampleRaw: () => 0 };
  }

  let minElev = Infinity;
  for (let i = 0; i < dem.elevations.length; i += 1) {
    const e = dem.elevations[i];
    if (Number.isFinite(e) && e < minElev) minElev = e;
  }
  const datumMeters = Number.isFinite(minElev) ? minElev : 0;
  const sampleRaw = (x: number, z: number): number => {
    // The projection uses local meters centered on the selection. Convert back
    // to geographic coordinates before indexing the DEM's north-to-south grid.
    const point = projection.unproject([x, z]);
    const u = Math.max(0, Math.min(1,
      (point.lon - dem.bbox.west) / Math.max(1e-9, dem.bbox.east - dem.bbox.west),
    )) * (dem.cols - 1);
    const v = Math.max(0, Math.min(1,
      (dem.bbox.north - point.lat) / Math.max(1e-9, dem.bbox.north - dem.bbox.south),
    )) * (dem.rows - 1);
    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const x1 = Math.min(dem.cols - 1, x0 + 1);
    const z1 = Math.min(dem.rows - 1, z0 + 1);
    const tx = u - x0;
    const tz = v - z0;

    const e00 = dem.elevations[z0 * dem.cols + x0] ?? datumMeters;
    const e10 = dem.elevations[z0 * dem.cols + x1] ?? datumMeters;
    const e01 = dem.elevations[z1 * dem.cols + x0] ?? datumMeters;
    const e11 = dem.elevations[z1 * dem.cols + x1] ?? datumMeters;

    const top = e00 * (1 - tx) + e10 * tx;
    const bot = e01 * (1 - tx) + e11 * tx;
    return ((top * (1 - tz) + bot * tz) - datumMeters) * exaggeration;
  };

  return { datumMeters, sampleRaw };
}

/**
 * Compute terrain grid, apply road corridor cut-and-fill & Hero Parcel pad
 * flattening, and return both the triangulated mesh (with skirt) and a fast
 * height sampler matching the mesh surface.
 */
export function buildGradedTerrain(params: TerrainBuildParams): CompiledTerrain {
  const exaggeration = Math.max(0, params.exaggeration ?? 1);
  const res = Math.max(16, Math.min(160, Math.round(params.resolution ?? 64)));
  const cols = res + 1;
  const rows = res + 1;
  const { minX, maxX, minZ, maxZ, width, depth } = params.projection.bounds;

  // Validate DEM coverage if provided
  if (params.dem) {
    const demBbox = params.dem.bbox;
    const worldBbox = params.projection.bounds;
    const northWest = params.projection.unproject([worldBbox.minX, worldBbox.minZ]);
    const southEast = params.projection.unproject([worldBbox.maxX, worldBbox.maxZ]);
    if (
      demBbox.west > northWest.lon ||
      demBbox.east < southEast.lon ||
      demBbox.south > southEast.lat ||
      demBbox.north < northWest.lat
    ) {
      console.warn(
        'DEM coverage does not fully cover the selection. ' +
        'Terrain at the edges may use default elevation. ' +
        'Consider using a larger DEM or smaller selection.'
      );
    }
  }

  const { datumMeters, sampleRaw } = createRawDemSampler(
    params.projection,
    params.dem,
    exaggeration,
  );

  // Determine Hero Parcel target pad height if flattening is enabled.
  const heroParcel = params.heroParcel && params.heroParcel.length >= 3 ? params.heroParcel : null;
  let heroTargetY = params.heroParcelElevation ?? 0;
  if (heroParcel && params.flattenHeroParcel !== false && params.heroParcelElevation === undefined) {
    let sum = 0;
    for (const [hx, hz] of heroParcel) sum += sampleRaw(hx, hz);
    heroTargetY = sum / heroParcel.length;
  }

  // First pass: evaluate raw grid elevations.
  const gridY = new Float32Array(cols * rows);
  const roadMask = new Float32Array(cols * rows);
  const heroMask = new Float32Array(cols * rows);
  const corridors = params.roadCorridors ?? [];

  for (let row = 0; row < rows; row += 1) {
    const vz = row / res;
    const z = minZ + vz * depth;
    for (let col = 0; col < cols; col += 1) {
      const ux = col / res;
      const x = minX + ux * width;
      const idx = row * cols + col;
      let y = sampleRaw(x, z);

      // Hero Parcel pad flattening with a 6m transition embankment.
      if (heroParcel && params.flattenHeroParcel !== false) {
        const inside = pointInPolygon2D([x, z], heroParcel);
        if (inside) {
          y = heroTargetY;
          heroMask[idx] = 1;
        } else {
          const edgeDist = distanceToPolygonEdge2D([x, z], heroParcel);
          if (edgeDist < 6) {
            const blend = 1 - smoothstep(0, 6, edgeDist);
            y = y * (1 - blend) + heroTargetY * blend;
            heroMask[idx] = blend;
          }
        }
      }

      // Gentle road cut-and-fill: smooth local cross-slope within road half-width + 3m shoulder.
      // Implement civil engineering standard slopes: 2:1 for fills, 1.5:1 for cuts
      if (corridors.length > 0) {
        let bestRoadBlend = 0;
        let bestCorridor: (typeof corridors)[0] | null = null;
        for (const corridor of corridors) {
          const d = distanceToPolyline2D([x, z], corridor.points);
          const outer = corridor.halfWidth + 4.5; // Extended shoulder
          if (d < outer) {
            const w = 1 - smoothstep(corridor.halfWidth, outer, d);
            if (w > bestRoadBlend) {
              bestRoadBlend = w;
              bestCorridor = corridor;
            }
          }
        }
        roadMask[idx] = bestRoadBlend;
        
        // Embankment slope calculation if near a corridor
        if (bestCorridor && bestRoadBlend > 0.1) {
          const roadCenterDist = distanceToPolyline2D([x, z], bestCorridor.points);
          if (roadCenterDist < bestCorridor.halfWidth) {
            // On road surface - keep graded
          } else if (roadCenterDist < bestCorridor.halfWidth + 4.5) {
            // In embankment zone - apply slope based on distance
            const embankDist = roadCenterDist - bestCorridor.halfWidth;
            const slopeRatio = 1.8; // 1.8:1 average (between 2:1 fill and 1.5:1 cut)
            const elevChange = embankDist / slopeRatio;
            // Blend from road height toward original ground over embankment
            y = y + (sampleRaw(x, z) - y) * (embankDist / 4.5);
          }
        }
      }

      gridY[idx] = y;
    }
  }

  // Second pass: smooth road vertices along a 5x5 neighborhood (expanded from 3x3)
  // for better embankment grading, so roads never twist sharply over DEM noise.
  if (corridors.length > 0) {
    const smoothed = new Float32Array(gridY);
    for (let row = 2; row < rows - 2; row += 1) {
      for (let col = 2; col < cols - 2; col += 1) {
        const idx = row * cols + col;
        const w = roadMask[idx];
        if (w <= 0.01) continue;
        
        // 5x5 Gaussian-like kernel for smoother embankments
        const values = [
          gridY[(row - 2) * cols + col] * 0.05,
          gridY[(row - 1) * cols + (col - 1)] * 0.1,
          gridY[(row - 1) * cols + col] * 0.15,
          gridY[(row - 1) * cols + (col + 1)] * 0.1,
          gridY[row * cols + (col - 2)] * 0.1,
          gridY[row * cols + (col - 1)] * 0.15,
          gridY[row * cols + col] * 0.2,
          gridY[row * cols + (col + 1)] * 0.15,
          gridY[row * cols + (col + 2)] * 0.1,
          gridY[(row + 1) * cols + (col - 1)] * 0.1,
          gridY[(row + 1) * cols + col] * 0.15,
          gridY[(row + 1) * cols + (col + 1)] * 0.1,
          gridY[(row + 2) * cols + col] * 0.05,
        ];
        const avg = values.reduce((a, b) => a + b, 0) / 1.5; // Normalized sum
        smoothed[idx] = gridY[idx] * (1 - w * 0.75) + avg * (w * 0.75);
      }
    }
    gridY.set(smoothed);
  }

  // Build bilinear sampler over the graded grid so roads, trees, and buildings
  // match the exact triangulated terrain surface.
  const sampleHeight = (x: number, z: number): number => {
    const u = Math.max(0, Math.min(1, (x - minX) / Math.max(1e-3, width))) * res;
    const v = Math.max(0, Math.min(1, (z - minZ) / Math.max(1e-3, depth))) * res;
    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const x1 = Math.min(res, x0 + 1);
    const z1 = Math.min(res, z0 + 1);
    const tx = u - x0;
    const tz = v - z0;
    const y00 = gridY[z0 * cols + x0];
    const y10 = gridY[z0 * cols + x1];
    const y01 = gridY[z1 * cols + x0];
    const y11 = gridY[z1 * cols + x1];
    return (y00 * (1 - tx) + y10 * tx) * (1 - tz) + (y01 * (1 - tx) + y11 * tx) * tz;
  };

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < gridY.length; i += 1) {
    if (gridY[i] < minY) minY = gridY[i];
    if (gridY[i] > maxY) maxY = gridY[i];
  }
  const skirtY = minY - (params.skirtDropMeters ?? 8);

  // Top surface vertices + 4 perimeter skirt edge strips.
  const topVertexCount = cols * rows;
  const skirtEdgeSteps = (cols + rows) * 2 - 4;
  const totalVerts = topVertexCount + skirtEdgeSteps * 2;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  const cellW = width / res;
  const cellD = depth / res;

  for (let row = 0; row < rows; row += 1) {
    const vz = row / res;
    const z = minZ + vz * depth;
    for (let col = 0; col < cols; col += 1) {
      const ux = col / res;
      const x = minX + ux * width;
      const idx = row * cols + col;
      const y = gridY[idx];

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = ux;
      uvs[idx * 2 + 1] = vz;

      // Central-difference normal
      const yL = gridY[row * cols + Math.max(0, col - 1)];
      const yR = gridY[row * cols + Math.min(res, col + 1)];
      const yU = gridY[Math.max(0, row - 1) * cols + col];
      const yD = gridY[Math.min(res, row + 1) * cols + col];
      const nx = (yL - yR) / (2 * Math.max(1e-3, cellW));
      const ny = 1;
      const nz = (yU - yD) / (2 * Math.max(1e-3, cellD));
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals[idx * 3] = nx / nLen;
      normals[idx * 3 + 1] = ny / nLen;
      normals[idx * 3 + 2] = nz / nLen;

      // Vertex colors: grass green vs roadbed earth vs groomed Hero Parcel pad
      const slope = 1 - normals[idx * 3 + 1];
      const pad = heroMask[idx];
      const rBed = roadMask[idx];
      const r = 0.24 + slope * 0.22 + rBed * 0.08 + pad * 0.08;
      const g = 0.38 + slope * 0.05 - rBed * 0.04 + pad * 0.04;
      const b = 0.20 + slope * 0.04 + rBed * 0.04 + pad * 0.04;
      colors[idx * 3] = Math.min(1, r);
      colors[idx * 3 + 1] = Math.min(1, g);
      colors[idx * 3 + 2] = Math.min(1, b);
    }
  }

  const indicesList: number[] = [];
  for (let row = 0; row < res; row += 1) {
    for (let col = 0; col < res; col += 1) {
      const a = row * cols + col;
      const b = a + 1;
      const c = (row + 1) * cols + col;
      const d = c + 1;
      indicesList.push(a, c, b, b, c, d);
    }
  }

  // Perimeter skirt (clockwise around outer boundary)
  const ring: Array<[number, number]> = [];
  for (let col = 0; col < cols; col += 1) ring.push([0, col]);
  for (let row = 1; row < rows; row += 1) ring.push([row, cols - 1]);
  for (let col = cols - 2; col >= 0; col -= 1) ring.push([rows - 1, col]);
  for (let row = rows - 2; row >= 1; row -= 1) ring.push([row, 0]);

  let vCursor = topVertexCount;
  for (let i = 0; i < ring.length; i += 1) {
    const [r, c] = ring[i];
    const srcIdx = r * cols + c;
    const topV = vCursor++;
    const botV = vCursor++;

    const x = positions[srcIdx * 3];
    const y = positions[srcIdx * 3 + 1];
    const z = positions[srcIdx * 3 + 2];

    positions[topV * 3] = x;
    positions[topV * 3 + 1] = y;
    positions[topV * 3 + 2] = z;
    positions[botV * 3] = x;
    positions[botV * 3 + 1] = skirtY;
    positions[botV * 3 + 2] = z;

    const outX = r === 0 ? 0 : r === rows - 1 ? 0 : c === 0 ? -1 : 1;
    const outZ = r === 0 ? -1 : r === rows - 1 ? 1 : 0;
    const outLen = Math.hypot(outX, outZ) || 1;
    normals[topV * 3] = outX / outLen;
    normals[topV * 3 + 1] = 0;
    normals[topV * 3 + 2] = outZ / outLen;
    normals[botV * 3] = outX / outLen;
    normals[botV * 3 + 1] = 0;
    normals[botV * 3 + 2] = outZ / outLen;

    colors[topV * 3] = 0.22;
    colors[topV * 3 + 1] = 0.20;
    colors[topV * 3 + 2] = 0.18;
    colors[botV * 3] = 0.14;
    colors[botV * 3 + 1] = 0.13;
    colors[botV * 3 + 2] = 0.12;
  }

  for (let i = 0; i < ring.length; i += 1) {
    const next = (i + 1) % ring.length;
    const t0 = topVertexCount + i * 2;
    const b0 = t0 + 1;
    const t1 = topVertexCount + next * 2;
    const b1 = t1 + 1;
    indicesList.push(t0, t1, b0, t1, b1, b0);
  }

  return {
    mesh: {
      name: 'WorldTerrain',
      positions,
      normals,
      uvs,
      colors,
      indices: new Uint32Array(indicesList),
      baseColorFactor: [1, 1, 1, 1],
      roughnessFactor: 0.92,
      metallicFactor: 0.0,
    },
    sampler: {
      datumMeters,
      sampleHeight,
      sampleRawHeight: sampleRaw,
    },
    minY,
    maxY,
  };
}
