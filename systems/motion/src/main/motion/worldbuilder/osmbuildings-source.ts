/**
 * main/motion/worldbuilder/osmbuildings-source.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * OSMBuildings API integration for reliable building + street data.
 * Falls back when Overpass is unavailable or times out.
 * 
 * API: https://data.osmbuildings.org/
 * - Fast responses
 * - Specialized for 3D building data with heights
 * - GeoJSON output
 * - No authentication required
 */

import type {
  GeoBBox,
  OsmBuildingFeature,
  OsmRoadFeature,
  WorldOsmDataset,
} from '../../../lib/motion/worldbuilder/types';

const OSMBUILDINGS_API = 'https://data.osmbuildings.org/api/v2/';

interface OSMBuildingsGeoJSON {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Polygon' | 'MultiPolygon';
      coordinates: number[][][];
    };
    properties: Record<string, unknown>;
  }>;
}

interface OSMBuildingsStreets {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'LineString';
      coordinates: number[][];
    };
    properties: Record<string, unknown>;
  }>;
}

export type WorldFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

function coordsToGeoPoint(coord: number[]): { lat: number; lon: number } {
  return { lat: coord[1], lon: coord[0] };
}

function polygonToCoords(polygon: number[][]): { lat: number; lon: number }[] {
  return polygon.map((coord) => coordsToGeoPoint(coord));
}

/**
 * Fetch buildings from OSMBuildings API for a bounding box.
 * Returns building footprints with height estimates.
 */
export async function fetchOSMBuildingsData(
  bbox: GeoBBox,
  fetchImpl?: WorldFetch,
): Promise<OsmBuildingFeature[]> {
  const fetch_ = fetchImpl || fetch;

  try {
    // OSMBuildings expects: left,bottom,right,top (west,south,east,north)
    const url = new URL(`${OSMBUILDINGS_API}buildings`);
    url.searchParams.set('bbox', `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`);

    const res = await fetch_(url.toString(), { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) {
      throw new Error(`OSMBuildings API error: ${res.status}`);
    }

    const json = (await res.json()) as OSMBuildingsGeoJSON;
    const buildings: OsmBuildingFeature[] = [];

    for (const feature of json.features) {
      if (feature.geometry.type !== 'Polygon') continue; // Skip MultiPolygons for now

      const polygon = polygonToCoords(feature.geometry.coordinates[0]);
      if (polygon.length < 3) continue;

      const props = feature.properties || {};
      const height = typeof props.height === 'number' ? props.height : undefined;
      const levels = typeof props.levels === 'number' ? props.levels : height ? Math.ceil(height / 3.5) : 2;

      buildings.push({
        id: `osmb_${props.id ?? Math.random().toString(36).slice(2)}`,
        name: typeof props.name === 'string' ? props.name : undefined,
        kind: 'other', // OSMBuildings doesn't classify as well
        polygon,
        levels,
        heightMeters: height,
      });
    }

    return buildings;
  } catch (error) {
    console.warn('OSMBuildings fetch failed:', error);
    return [];
  }
}

/**
 * Fetch streets from OSMBuildings API.
 * Returns road networks as LineStrings.
 */
export async function fetchOSMBuildingsStreets(
  bbox: GeoBBox,
  fetchImpl?: WorldFetch,
): Promise<OsmRoadFeature[]> {
  const fetch_ = fetchImpl || fetch;

  try {
    const url = new URL(`${OSMBUILDINGS_API}streets`);
    url.searchParams.set('bbox', `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`);

    const res = await fetch_(url.toString(), { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) {
      throw new Error(`OSMBuildings streets API error: ${res.status}`);
    }

    const json = (await res.json()) as OSMBuildingsStreets;
    const roads: OsmRoadFeature[] = [];

    for (const feature of json.features) {
      if (feature.geometry.type !== 'LineString') continue;

      const points = feature.geometry.coordinates.map((coord) => coordsToGeoPoint(coord));
      if (points.length < 2) continue;

      const props = feature.properties || {};
      const highway = typeof props.highway === 'string' ? props.highway : 'residential';

      // Map OSM highway tags to road kinds
      let kind: 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'residential' | 'service' | 'footway' | 'cycleway' | 'track' =
        'residential';
      if (highway === 'motorway' || highway === 'motorway_link') kind = 'motorway';
      else if (highway === 'trunk' || highway === 'trunk_link') kind = 'trunk';
      else if (highway === 'primary' || highway === 'primary_link') kind = 'primary';
      else if (highway === 'secondary' || highway === 'secondary_link') kind = 'secondary';
      else if (highway === 'tertiary' || highway === 'tertiary_link') kind = 'tertiary';
      else if (highway === 'service') kind = 'service';
      else if (highway === 'footway') kind = 'footway';
      else if (highway === 'cycleway') kind = 'cycleway';
      else if (highway === 'track') kind = 'track';

      roads.push({
        id: `street_${props.id ?? Math.random().toString(36).slice(2)}`,
        name: typeof props.name === 'string' ? props.name : undefined,
        kind,
        points,
        lanes: typeof props.lanes === 'number' ? props.lanes : undefined,
        oneway: props.oneway === true,
      });
    }

    return roads;
  } catch (error) {
    console.warn('OSMBuildings streets fetch failed:', error);
    return [];
  }
}

/**
 * Fetch combined OSM dataset from OSMBuildings API.
 * Returns buildings and roads; other features are empty.
 */
export async function fetchOSMBuildingsDataset(
  bbox: GeoBBox,
  fetchImpl?: WorldFetch,
): Promise<WorldOsmDataset> {
  const [buildings, roads] = await Promise.all([
    fetchOSMBuildingsData(bbox, fetchImpl),
    fetchOSMBuildingsStreets(bbox, fetchImpl),
  ]);

  return {
    roads,
    buildings,
    landuse: [],
    trees: [],
    pois: [],
  };
}
