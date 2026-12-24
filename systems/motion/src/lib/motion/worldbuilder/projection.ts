/**
 * lib/motion/worldbuilder/projection.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Local meter tangent-plane projection and 2D computational geometry helpers
 * (point-in-polygon, polyline distance, oriented bounding box, polygon area).
 *
 * Coordinate convention (matching Three.js Y-up):
 *   +X = East (meters)
 *   +Z = South (meters)
 *   +Y = Up (meters)
 */

import type { GeoBBox, GeoPoint, Point2D } from './types';

const EARTH_RADIUS_M = 6_378_137;
const DEG_TO_RAD = Math.PI / 180;

export type LocalProjection = {
  origin: GeoPoint;
  cosOriginLat: number;
  /** Bounds in local meters [minX, minZ, maxX, maxZ]. */
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number; width: number; depth: number };
  project: (point: GeoPoint) => Point2D;
  unproject: (point: Point2D) => GeoPoint;
};

export function createLocalProjection(bbox: GeoBBox): LocalProjection {
  const origin: GeoPoint = {
    lat: (bbox.south + bbox.north) * 0.5,
    lon: (bbox.west + bbox.east) * 0.5,
  };
  const cosOriginLat = Math.cos(origin.lat * DEG_TO_RAD);

  const project = (point: GeoPoint): Point2D => {
    const x = (point.lon - origin.lon) * DEG_TO_RAD * EARTH_RADIUS_M * cosOriginLat;
    const z = -(point.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M;
    return [x, z];
  };

  const unproject = ([x, z]: Point2D): GeoPoint => ({
    lon: origin.lon + x / (DEG_TO_RAD * EARTH_RADIUS_M * Math.max(1e-6, cosOriginLat)),
    lat: origin.lat - z / (DEG_TO_RAD * EARTH_RADIUS_M),
  });

  const [minX, maxZ] = project({ lat: bbox.south, lon: bbox.west });
  const [maxX, minZ] = project({ lat: bbox.north, lon: bbox.east });

  return {
    origin,
    cosOriginLat,
    bounds: {
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minZ: Math.min(minZ, maxZ),
      maxZ: Math.max(minZ, maxZ),
      width: Math.abs(maxX - minX),
      depth: Math.abs(maxZ - minZ),
    },
    project,
    unproject,
  };
}

export function pointInPolygon2D(point: Point2D, polygon: readonly Point2D[]): boolean {
  if (polygon.length < 3) return false;
  const [px, pz] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    const intersects =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function polygonSignedArea2D(polygon: readonly Point2D[]): number {
  if (polygon.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    area += x1 * z2 - x2 * z1;
  }
  return area * 0.5;
}

export function polygonCentroid2D(polygon: readonly Point2D[]): Point2D {
  if (polygon.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (const [x, z] of polygon) {
    sx += x;
    sz += z;
  }
  return [sx / polygon.length, sz / polygon.length];
}

export function distanceToSegment2D(
  point: Point2D,
  a: Point2D,
  b: Point2D,
): { distance: number; closest: Point2D; t: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-12) {
    const d = Math.hypot(point[0] - a[0], point[1] - a[1]);
    return { distance: d, closest: a, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lenSq));
  const cx = a[0] + dx * t;
  const cz = a[1] + dz * t;
  return {
    distance: Math.hypot(point[0] - cx, point[1] - cz),
    closest: [cx, cz],
    t,
  };
}

export function distanceToPolyline2D(point: Point2D, polyline: readonly Point2D[]): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) return Math.hypot(point[0] - polyline[0][0], point[1] - polyline[0][1]);
  let best = Infinity;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const { distance } = distanceToSegment2D(point, polyline[i], polyline[i + 1]);
    if (distance < best) best = distance;
  }
  return best;
}

export function distanceToPolygonEdge2D(point: Point2D, polygon: readonly Point2D[]): number {
  if (polygon.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const { distance } = distanceToSegment2D(point, a, b);
    if (distance < best) best = distance;
  }
  return best;
}

export type OrientedBoundingBox2D = {
  center: Point2D;
  /** Width along the box's local X axis (the longer edge by default). */
  width: number;
  /** Depth along the box's local Z axis. */
  depth: number;
  /** Yaw rotation in radians around Y axis (for Three.js rotation.y). */
  angle: number;
  /** Ratio of polygon area to OBB area (1.0 = exact rectangle). */
  rectangularity: number;
};

/**
 * Compute minimum-area oriented bounding box by testing every polygon edge's
 * orientation. Building polygons are small (typically 4–24 vertices), so testing
 * each edge is exact, fast, and guarantees axis alignment with rectangular walls.
 */
export function computeMinimumOrientedBox2D(polygon: readonly Point2D[]): OrientedBoundingBox2D {
  if (polygon.length < 3) {
    const c = polygonCentroid2D(polygon);
    return { center: c, width: 1, depth: 1, angle: 0, rectangularity: 0 };
  }

  const polyArea = Math.abs(polygonSignedArea2D(polygon));
  let bestArea = Infinity;
  let bestAngle = 0;
  let bestMinU = 0;
  let bestMaxU = 0;
  let bestMinV = 0;
  let bestMaxV = 0;

  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const len = Math.hypot(ex, ez);
    if (len < 1e-6) continue;
    const ux = ex / len;
    const uz = ez / len;
    const vx = -uz;
    const vz = ux;

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [px, pz] of polygon) {
      const u = px * ux + pz * uz;
      const v = px * vx + pz * vz;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const spanU = maxU - minU;
    const spanV = maxV - minV;
    const area = spanU * spanV;
    if (area < bestArea) {
      bestArea = area;
      bestMinU = minU;
      bestMaxU = maxU;
      bestMinV = minV;
      bestMaxV = maxV;
      // Three.js rotation.y rotates +X toward -Z, so angle = -atan2(uz, ux)
      bestAngle = -Math.atan2(uz, ux);
    }
  }

  let width = Math.max(0.5, bestMaxU - bestMinU);
  let depth = Math.max(0.5, bestMaxV - bestMinV);
  const midU = (bestMinU + bestMaxU) * 0.5;
  const midV = (bestMinV + bestMaxV) * 0.5;

  // Recover world center from bestAngle
  const cosA = Math.cos(-bestAngle);
  const sinA = Math.sin(-bestAngle);
  const cx = midU * cosA - midV * sinA;
  const cz = midU * sinA + midV * cosA;

  let angle = bestAngle;
  if (depth > width) {
    [width, depth] = [depth, width];
    angle += Math.PI * 0.5;
  }

  return {
    center: [cx, cz],
    width,
    depth,
    angle,
    rectangularity: bestArea > 1e-6 ? Math.min(1, polyArea / bestArea) : 0,
  };
}
