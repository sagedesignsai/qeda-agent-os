/**
 * main/motion/worldbuilder/sources.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Hybrid map & elevation data ingestion for Worldbuilder:
 *   1. OpenStreetMap Overpass API + GeoJSON parser
 *   2. Public AWS/Mapzen Terrarium RGB & Mapbox Terrain-RGB PNG tile decoder
 *   3. Local GeoJSON + DEM JSON/heightmap loader
 *
 * All network fetches support custom `fetch` injection for tests and never
 * write ephemeral URLs into the Motion document.
 */

import { promises as fs } from 'node:fs';
import { inflateSync } from 'node:zlib';

import type {
  GeoBBox,
  GeoPoint,
  OsmBuildingFeature,
  OsmBuildingKind,
  OsmLanduseFeature,
  OsmPoiFeature,
  OsmRoadFeature,
  OsmRoadKind,
  OsmTreeFeature,
  WorldDataProvider,
  WorldDemGrid,
  WorldOsmDataset,
} from '../../../lib/motion/worldbuilder/types';

export type WorldFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

const DEFAULT_OVERPASS_URL = 'https://overpass.kumi.systems/api/interpreter';
const FALLBACK_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const AFRICA_OVERPASS_URL = 'https://ovp.dresel.systems/api-af/interpreter';
const OVERPASS_REQUEST_TIMEOUT_MS = 23_000; // Align with 25s advertised timeout for safety margin
const TERRARIUM_TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const MAPBOX_TERRAIN_TILE_URL = 'https://api.mapbox.com/v4/mapbox.terrain-rgb/{z}/{x}/{y}.pngraw?access_token={token}';

// ── PNG decoder (8-bit RGB/RGBA for Terrarium & Mapbox Terrain-RGB tiles) ───

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodeRgbPng(buffer: Uint8Array): { width: number; height: number; channels: 3 | 4; data: Uint8Array } {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (
    buffer.byteLength < 8 ||
    buffer[0] !== 137 || buffer[1] !== 80 || buffer[2] !== 78 || buffer[3] !== 71
  ) {
    throw new Error('Invalid PNG signature in terrain tile.');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Uint8Array[] = [];

  while (offset + 8 <= buffer.byteLength) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      buffer[offset + 4],
      buffer[offset + 5],
      buffer[offset + 6],
      buffer[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buffer.byteLength) break;

    if (type === 'IHDR') {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = buffer[dataStart + 8];
      colorType = buffer[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4; // skip CRC
  }

  if (width <= 0 || height <= 0 || bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported terrain PNG format (width=${width}, height=${height}, depth=${bitDepth}, color=${colorType}).`);
  }

  const channels: 3 | 4 = colorType === 6 ? 4 : 3;
  const compressed = Buffer.concat(idatChunks);
  const raw = inflateSync(compressed);
  const stride = width * channels;
  const out = new Uint8Array(height * stride);

  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    const rowIn = row * (stride + 1) + 1;
    const rowOut = row * stride;
    for (let x = 0; x < stride; x += 1) {
      const val = raw[rowIn + x];
      const a = x >= channels ? out[rowOut + x - channels] : 0;
      const b = row > 0 ? out[rowOut - stride + x] : 0;
      const c = row > 0 && x >= channels ? out[rowOut - stride + x - channels] : 0;

      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      out[rowOut + x] = recon;
    }
  }

  return { width, height, channels, data: out };
}

// ── OSM Overpass & GeoJSON Parsing ──────────────────────────────────────────

const ROAD_KINDS = new Set<OsmRoadKind>([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'residential', 'service', 'footway', 'cycleway', 'track',
]);

function mapRoadKind(highway?: string): OsmRoadKind | null {
  if (!highway) return null;
  if (ROAD_KINDS.has(highway as OsmRoadKind)) return highway as OsmRoadKind;
  if (highway === 'unclassified' || highway === 'living_street') return 'residential';
  if (highway === 'pedestrian' || highway === 'path' || highway === 'steps') return 'footway';
  if (highway === 'primary_link') return 'primary';
  if (highway === 'secondary_link') return 'secondary';
  if (highway === 'tertiary_link') return 'tertiary';
  return null;
}

function mapBuildingKind(tags: Record<string, string>): OsmBuildingKind {
  const b = (tags.building ?? '').toLowerCase();
  if (b === 'apartments' || b === 'dormitory' || b === 'hotel') return 'apartments';
  if (b === 'commercial' || b === 'retail' || b === 'office' || b === 'supermarket') return 'commercial';
  if (b === 'industrial' || b === 'warehouse') return 'industrial';
  if (b === 'stadium' || b === 'grandstand' || b === 'sports_hall' || b === 'pavilion') return 'sports';
  if (b === 'house' || b === 'detached' || b === 'semidetached_house' || b === 'terrace' || b === 'residential' || b === 'bungalow' || b === 'yes') {
    return 'residential';
  }
  return 'other';
}

function mapLanduseKind(tags: Record<string, string>): OsmLanduseFeature['kind'] | null {
  if (tags.leisure === 'pitch') return 'pitch';
  if (tags.leisure === 'track') return 'track';
  if (tags.leisure === 'swimming_pool') return 'pool';
  if (tags.natural === 'water' || tags.waterway === 'riverbank') return 'water';
  if (tags.leisure === 'park' || tags.landuse === 'grass' || tags.landuse === 'meadow' || tags.leisure === 'recreation_ground') return 'park';
  if (tags.amenity === 'parking') return 'parking';
  if (tags.landuse === 'residential') return 'residential';
  if (tags.landuse === 'commercial' || tags.landuse === 'retail') return 'commercial';
  return null;
}

function parseNumericTag(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export type OverpassJson = {
  elements?: Array<{
    type: 'node' | 'way' | 'relation';
    id: number;
    lat?: number;
    lon?: number;
    tags?: Record<string, string>;
    nodes?: number[];
    geometry?: Array<{ lat: number; lon: number }>;
  }>;
};

export function parseOverpassDataset(json: OverpassJson): WorldOsmDataset {
  const roads: OsmRoadFeature[] = [];
  const buildings: OsmBuildingFeature[] = [];
  const landuse: OsmLanduseFeature[] = [];
  const trees: OsmTreeFeature[] = [];
  const pois: OsmPoiFeature[] = [];

  const elements = json.elements ?? [];
  const nodeLookup = new Map<number, GeoPoint>();
  for (const el of elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodeLookup.set(el.id, { lat: el.lat, lon: el.lon });
    }
  }

  for (const el of elements) {
    const tags = el.tags ?? {};
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      if (tags.natural === 'tree') {
        trees.push({ id: `node_${el.id}`, point: { lat: el.lat, lon: el.lon } });
      } else if (tags.name && (tags.amenity || tags.leisure || tags.tourism || tags.sport)) {
        pois.push({
          id: `poi_${el.id}`,
          name: tags.name,
          category: tags.leisure || tags.sport ? 'sports' : tags.amenity === 'park' ? 'park' : 'landmark',
          point: { lat: el.lat, lon: el.lon },
        });
      }
      continue;
    }

    if (el.type !== 'way') continue;
    const pts: GeoPoint[] =
      el.geometry?.map((g) => ({ lat: g.lat, lon: g.lon })) ??
      (el.nodes ?? []).flatMap((id) => {
        const pt = nodeLookup.get(id);
        return pt ? [pt] : [];
      });
    if (pts.length < 2) continue;

    const roadKind = mapRoadKind(tags.highway);
    if (roadKind) {
      roads.push({
        id: `way_${el.id}`,
        name: tags.name,
        kind: roadKind,
        points: pts,
        lanes: parseNumericTag(tags.lanes),
        oneway: tags.oneway === 'yes',
      });
      continue;
    }

    if (tags.building && pts.length >= 3) {
      buildings.push({
        id: `bld_${el.id}`,
        name: tags.name,
        kind: mapBuildingKind(tags),
        polygon: pts,
        levels: parseNumericTag(tags['building:levels']),
        heightMeters: parseNumericTag(tags.height),
      });
      if (tags.name) {
        const c = pts.reduce(
          (acc, p) => ({ lat: acc.lat + p.lat / pts.length, lon: acc.lon + p.lon / pts.length }),
          { lat: 0, lon: 0 },
        );
        pois.push({ id: `poi_${el.id}`, name: tags.name, category: 'building', point: c });
      }
      continue;
    }

    const landKind = mapLanduseKind(tags);
    if (landKind && pts.length >= 3) {
      landuse.push({
        id: `land_${el.id}`,
        name: tags.name,
        kind: landKind,
        polygon: pts,
      });
      if (tags.name && (landKind === 'park' || landKind === 'pitch' || landKind === 'track' || landKind === 'pool')) {
        const c = pts.reduce(
          (acc, p) => ({ lat: acc.lat + p.lat / pts.length, lon: acc.lon + p.lon / pts.length }),
          { lat: 0, lon: 0 },
        );
        pois.push({
          id: `poi_${el.id}`,
          name: tags.name,
          category: landKind === 'park' ? 'park' : 'sports',
          point: c,
        });
      }
    }
  }

  return { roads, buildings, landuse, trees, pois };
}

export function parseGeoJsonDataset(geojson: {
  features?: Array<{
    id?: string | number;
    properties?: Record<string, unknown>;
    geometry?: { type?: string; coordinates?: unknown };
  }>;
}): WorldOsmDataset {
  const roads: OsmRoadFeature[] = [];
  const buildings: OsmBuildingFeature[] = [];
  const landuse: OsmLanduseFeature[] = [];
  const trees: OsmTreeFeature[] = [];
  const pois: OsmPoiFeature[] = [];

  const features = geojson.features ?? [];
  features.forEach((feat, index) => {
    const props = Object.fromEntries(
      Object.entries(feat.properties ?? {}).map(([k, v]) => [k, String(v ?? '')]),
    );
    const id = String(feat.id ?? index);
    const geom = feat.geometry;
    if (!geom || !geom.coordinates) return;

    if (geom.type === 'Point') {
      const [lon, lat] = geom.coordinates as [number, number];
      if (props.natural === 'tree') trees.push({ id: `tree_${id}`, point: { lat, lon } });
      else if (props.name) {
        pois.push({
          id: `poi_${id}`,
          name: props.name,
          category: props.leisure ? 'sports' : 'landmark',
          point: { lat, lon },
        });
      }
    } else if (geom.type === 'LineString') {
      const coords = geom.coordinates as Array<[number, number]>;
      const roadKind = mapRoadKind(props.highway);
      if (roadKind && coords.length >= 2) {
        roads.push({
          id: `road_${id}`,
          name: props.name || undefined,
          kind: roadKind,
          points: coords.map(([lon, lat]) => ({ lat, lon })),
          lanes: parseNumericTag(props.lanes),
        });
      }
    } else if (geom.type === 'Polygon') {
      const rings = geom.coordinates as Array<Array<[number, number]>>;
      const outer = rings[0] ?? [];
      if (outer.length < 3) return;
      const pts = outer.map(([lon, lat]) => ({ lat, lon }));
      if (props.building) {
        buildings.push({
          id: `bld_${id}`,
          name: props.name || undefined,
          kind: mapBuildingKind(props),
          polygon: pts,
          levels: parseNumericTag(props['building:levels']),
          heightMeters: parseNumericTag(props.height),
        });
      } else {
        const landKind = mapLanduseKind(props);
        if (landKind) {
          landuse.push({ id: `land_${id}`, name: props.name || undefined, kind: landKind, polygon: pts });
        }
      }
    } else if (geom.type === 'MultiPolygon') {
      // Handle MultiPolygon (e.g., buildings with holes, track rings)
      const polys = geom.coordinates as Array<Array<Array<[number, number]>>>;
      for (let idx = 0; idx < polys.length; idx++) {
        const rings = polys[idx];
        const outer = rings[0] ?? [];
        if (outer.length < 3) continue;
        const pts = outer.map(([lon, lat]) => ({ lat, lon }));
        if (props.building) {
          buildings.push({
            id: `bld_${id}_${idx}`,
            name: idx === 0 ? props.name : undefined,
            kind: mapBuildingKind(props),
            polygon: pts,
            levels: parseNumericTag(props['building:levels']),
            heightMeters: parseNumericTag(props.height),
          });
        } else {
          const landKind = mapLanduseKind(props);
          if (landKind) {
            landuse.push({
              id: `land_${id}_${idx}`,
              name: idx === 0 ? props.name : undefined,
              kind: landKind,
              polygon: pts,
            });
          }
        }
      }
    }
  });

  return { roads, buildings, landuse, trees, pois };
}

export async function fetchOverpassDataset(
  bbox: GeoBBox,
  options: { fetchImpl?: WorldFetch; endpoint?: string; timeoutSeconds?: number } = {},
): Promise<WorldOsmDataset> {
  const fetchFn = options.fetchImpl ?? (fetch as unknown as WorldFetch);
  const timeout = options.timeoutSeconds ?? 25;
  const endpoints = options.endpoint
    ? [options.endpoint]
    : [
        ...(isWithinAfrica(bbox) ? [AFRICA_OVERPASS_URL] : []),
        DEFAULT_OVERPASS_URL,
        FALLBACK_OVERPASS_URL,
      ];
  const box = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  const query = `[out:json][timeout:${timeout}];(
    way["highway"](${box});
    way["building"](${box});
    way["landuse"](${box});
    way["leisure"](${box});
    way["natural"="water"](${box});
    node["natural"="tree"](${box});
    node["name"]["amenity"](${box});
    node["name"]["leisure"](${box});
  );out geom;`;

  const failures: string[] = [];
  for (const endpoint of endpoints) {
    const host = endpoint.replace(/^https?:\/\//, '').split('/')[0];
    let response: Awaited<ReturnType<WorldFetch>>;
    try {
      response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'QedaMotionWorldbuilder/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(OVERPASS_REQUEST_TIMEOUT_MS),
      });
    } catch {
      failures.push(`${host}: network request failed or timed out`);
      continue;
    }

    if (!response.ok) {
      failures.push(`${host}: HTTP ${response.status}`);
      const retryable =
        response.status === 406 ||
        response.status === 408 ||
        response.status === 425 ||
        response.status === 429 ||
        response.status >= 500;
      if (!retryable) {
        throw new Error(`Overpass rejected the map query (${host}: HTTP ${response.status}).`);
      }
      continue;
    }

    try {
      const json = (await response.json()) as OverpassJson;
      return parseOverpassDataset(json);
    } catch (error) {
      failures.push(
        `${host}: invalid response (${error instanceof Error ? error.message : 'unknown error'})`,
      );
    }
  }

  throw new Error(
    `OpenStreetMap data is unavailable from the Overpass services (${failures.join('; ')}). Check your connection or choose a local GeoJSON/OSM file.`,
  );
}

function isWithinAfrica(bbox: GeoBBox): boolean {
  const latitude = (bbox.south + bbox.north) / 2;
  const longitude = (bbox.west + bbox.east) / 2;
  return latitude >= -35 && latitude <= 38 && longitude >= -18 && longitude <= 52;
}

// ── Slippy Tile Elevation (Terrarium / Mapbox Terrain-RGB) ──────────────────

function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * Math.pow(2, zoom);
}

function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    Math.pow(2, zoom)
  );
}

export function decodeTerrariumElevation(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export function decodeMapboxElevation(r: number, g: number, b: number): number {
  return -10000 + (r * 256 * 256 + g * 256 + b) * 0.1;
}

export async function fetchDemGrid(
  bbox: GeoBBox,
  options: {
    provider?: WorldDataProvider;
    mapboxToken?: string;
    zoom?: number;
    sampleCols?: number;
    sampleRows?: number;
    fetchImpl?: WorldFetch;
  } = {},
): Promise<WorldDemGrid> {
  const zoom = options.zoom ?? 14;
  const cols = options.sampleCols ?? 65;
  const rows = options.sampleRows ?? 65;
  const fetchFn = options.fetchImpl ?? (fetch as unknown as WorldFetch);
  const useMapbox = options.provider === 'mapbox';
  if (useMapbox && !options.mapboxToken?.trim()) {
    throw new Error('Mapbox Terrain-RGB requires an access token. Add a Mapbox token or choose Terrarium.');
  }

  const txMin = Math.floor(lonToTileX(bbox.west, zoom));
  const txMax = Math.floor(lonToTileX(bbox.east, zoom));
  const tyMin = Math.floor(latToTileY(bbox.north, zoom));
  const tyMax = Math.floor(latToTileY(bbox.south, zoom));

  const tileCache = new Map<string, ReturnType<typeof decodeRgbPng>>();
  for (let ty = tyMin; ty <= tyMax; ty += 1) {
    for (let tx = txMin; tx <= txMax; tx += 1) {
      const url = useMapbox
        ? MAPBOX_TERRAIN_TILE_URL
            .replace('{z}', String(zoom))
            .replace('{x}', String(tx))
            .replace('{y}', String(ty))
            .replace('{token}', encodeURIComponent(options.mapboxToken!))
        : TERRARIUM_TILE_URL
            .replace('{z}', String(zoom))
            .replace('{x}', String(tx))
            .replace('{y}', String(ty));

      const res = await fetchFn(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) {
        if (useMapbox) {
          let responseDetail = '';
          try {
            const payload = (await res.json()) as { message?: unknown };
            if (typeof payload.message === 'string') responseDetail = ` ${payload.message}`;
          } catch {
            // Keep the status-based guidance below when the service returns non-JSON.
          }
          const detail = res.status === 401
            ? 'Mapbox rejected the token. Check that it is valid and can access raster tiles.'
            : res.status === 403
              ? 'Mapbox denied access. Check account access and token URL restrictions.'
              : res.status === 429
                ? 'Mapbox rate limit reached. Wait a moment and retry.'
                : `Mapbox returned HTTP ${res.status}.`;
          throw new Error(`Mapbox Terrain-RGB request failed: ${detail}${responseDetail}`);
        }
        throw new Error(`DEM tile fetch failed (${res.status}) for ${zoom}/${tx}/${ty}.`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      tileCache.set(`${tx}:${ty}`, decodeRgbPng(bytes));
    }
  }

  const elevations = new Array<number>(cols * rows).fill(0);
  for (let row = 0; row < rows; row += 1) {
    const lat = bbox.north - (row / Math.max(1, rows - 1)) * (bbox.north - bbox.south);
    const fy = latToTileY(lat, zoom);
    const ty = Math.floor(fy);
    for (let col = 0; col < cols; col += 1) {
      const lon = bbox.west + (col / Math.max(1, cols - 1)) * (bbox.east - bbox.west);
      const fx = lonToTileX(lon, zoom);
      const tx = Math.floor(fx);
      const tile = tileCache.get(`${tx}:${ty}`);
      if (!tile) continue;

      const px = Math.max(0, Math.min(tile.width - 1, Math.floor((fx - tx) * tile.width)));
      const py = Math.max(0, Math.min(tile.height - 1, Math.floor((fy - ty) * tile.height)));
      const idx = (py * tile.width + px) * tile.channels;
      const r = tile.data[idx];
      const g = tile.data[idx + 1];
      const b = tile.data[idx + 2];
      elevations[row * cols + col] = useMapbox
        ? decodeMapboxElevation(r, g, b)
        : decodeTerrariumElevation(r, g, b);
    }
  }

  return { bbox, cols, rows, elevations };
}

export async function fetchWorldDemGrid(
  bbox: GeoBBox,
  options: {
    provider?: WorldDataProvider;
    mapboxToken?: string;
    fetchImpl?: WorldFetch;
  } = {},
): Promise<{ dem: WorldDemGrid | null; warning?: string }> {
  if (options.provider === 'mapbox' && !options.mapboxToken?.trim()) {
    throw new Error('Mapbox Terrain-RGB requires an access token. Add a Mapbox token or choose Terrarium.');
  }

  try {
    return {
      dem: await fetchDemGrid(bbox, options),
    };
  } catch (mapboxError) {
    if (options.provider !== 'mapbox') {
      return {
        dem: null,
        warning: 'Elevation data could not be reached. Terrain will use a flat surface.',
      };
    }

    try {
      const dem = await fetchDemGrid(bbox, {
        provider: 'osm-terrarium',
        fetchImpl: options.fetchImpl,
      });
      const detail = mapboxError instanceof Error ? mapboxError.message : 'Mapbox request failed.';
      return {
        dem,
        warning: `${detail} Using free Terrarium elevation for this build.`,
      };
    } catch {
      const detail = mapboxError instanceof Error ? mapboxError.message : 'Mapbox request failed.';
      return {
        dem: null,
        warning: `${detail} Terrarium is also unavailable, so terrain will be flat.`,
      };
    }
  }
}

export async function loadLocalGeoDataset(
  geoJsonPath: string,
  demJsonPath?: string,
): Promise<{ dataset: WorldOsmDataset; dem: WorldDemGrid | null }> {
  const rawGeo = JSON.parse(await fs.readFile(geoJsonPath, 'utf8')) as {
    elements?: OverpassJson['elements'];
    features?: Array<{
      id?: string | number;
      properties?: Record<string, unknown>;
      geometry?: { type?: string; coordinates?: unknown };
    }>;
  };
  const dataset = Array.isArray(rawGeo.elements)
    ? parseOverpassDataset(rawGeo as OverpassJson)
    : parseGeoJsonDataset(rawGeo);

  let dem: WorldDemGrid | null = null;
  if (demJsonPath) {
    dem = JSON.parse(await fs.readFile(demJsonPath, 'utf8')) as WorldDemGrid;
  }
  return { dataset, dem };
}
