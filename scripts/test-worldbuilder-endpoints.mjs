#!/usr/bin/env node
/**
 * Probe the external data endpoints used by Motion Worldbuilder.
 *
 * Usage:
 *   node scripts/test-worldbuilder-endpoints.mjs
 *   MAPBOX_ACCESS_TOKEN=pk... node scripts/test-worldbuilder-endpoints.mjs
 *   bun --env-file=.env.local run worldbuilder:endpoints
 *   WB_SOUTH=-26.24 WB_WEST=27.94 WB_NORTH=-26.23 WB_EAST=27.95 node scripts/test-worldbuilder-endpoints.mjs
 *
 * This only makes small read-only requests. It never prints the Mapbox token.
 */

const DEFAULT_BBOX = {
  south: -26.237,
  west: 27.941,
  north: -26.233,
  east: 27.946,
};

const bbox = Object.fromEntries(
  Object.entries(DEFAULT_BBOX).map(([key, fallback]) => [
    key,
    Number(process.env[`WB_${key.toUpperCase()}`] ?? fallback),
  ]),
);
const mapboxToken = (process.env.MAPBOX_ACCESS_TOKEN ?? process.env.MAPBOX_API_KEY)?.trim();
const timeoutMs = Number(process.env.WB_ENDPOINT_TIMEOUT_MS ?? 12_000);
const mapboxZoom = Math.max(0, Math.min(22, Number(process.env.WB_MAPBOX_ZOOM ?? 14)));
const centerLat = (bbox.south + bbox.north) / 2;
const centerLon = (bbox.west + bbox.east) / 2;
const bboxIsInAfrica = centerLat >= -35 && centerLat <= 38 && centerLon >= -18 && centerLon <= 52;

if (
  !Object.values(bbox).every(Number.isFinite) ||
  bbox.south < -90 || bbox.north > 90 || bbox.west < -180 || bbox.east > 180 ||
  bbox.north <= bbox.south || bbox.east <= bbox.west
) {
  console.error('Invalid bounding box. Set WB_SOUTH, WB_WEST, WB_NORTH, and WB_EAST.');
  process.exit(2);
}

const checks = [];
const overpassQuery = `[out:json][timeout:15];(way["highway"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});way["building"](${bbox.south},${bbox.west},${bbox.north},${bbox.east}););out geom;`;

function addCheck(name, run) {
  checks.push({ name, run });
}

async function fetchWithTimeout(url, init = {}) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

function tileAt(lon, lat, zoom) {
  const scale = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * scale);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * scale);
  return { x, y };
}

function describeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return mapboxToken ? message.split(mapboxToken).join('[redacted]') : message;
}

async function report(name, run) {
  const started = performance.now();
  try {
    const detail = await run();
    console.log(`PASS  ${name} (${Math.round(performance.now() - started)} ms)${detail ? ` — ${detail}` : ''}`);
    return true;
  } catch (error) {
    console.log(`FAIL  ${name} (${Math.round(performance.now() - started)} ms) — ${describeError(error)}`);
    return false;
  }
}

async function requireOk(response) {
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 240);
    throw new Error(
      `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}${body ? ` — ${body}` : ''}`,
    );
  }
  return response;
}

function validatePng(bytes, service) {
  if (
    bytes.byteLength < 24 || bytes[0] !== 137 || bytes[1] !== 80 ||
    bytes[2] !== 78 || bytes[3] !== 71
  ) {
    throw new Error(`${service} response is not a PNG image`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (!width || !height) throw new Error(`${service} returned an invalid PNG size`);
  return `${width}×${height} PNG`;
}

const overpassEndpoints = [
  ['Overpass primary', 'https://overpass.kumi.systems/api/interpreter'],
  ['Overpass fallback', 'https://overpass-api.de/api/interpreter'],
];
if (bboxIsInAfrica) {
  overpassEndpoints.unshift(['Overpass Africa regional', 'https://ovp.dresel.systems/api-af/interpreter']);
}

for (const [name, endpoint] of overpassEndpoints) {
  addCheck(name, async () => {
    const response = await requireOk(await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'QedaMotionWorldbuilderEndpointCheck/1.0',
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    }));
    const result = await response.json();
    if (!Array.isArray(result.elements)) throw new Error('response JSON has no elements array');
    return `${result.elements.length} OSM elements`;
  });
}

const center = {
  lon: centerLon,
  lat: centerLat,
};
const terrariumTile = tileAt(center.lon, center.lat, 14);
addCheck('AWS Terrarium elevation tile', async () => {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/${terrariumTile.x}/${terrariumTile.y}.png`;
  const response = await requireOk(await fetchWithTimeout(url));
  return validatePng(new Uint8Array(await response.arrayBuffer()), 'Terrarium');
});

if (mapboxToken) {
  const mapboxTile = tileAt(center.lon, center.lat, mapboxZoom);
  addCheck('Mapbox Terrain-RGB tile', async () => {
    const url = new URL(`https://api.mapbox.com/v4/mapbox.terrain-rgb/${mapboxZoom}/${mapboxTile.x}/${mapboxTile.y}.pngraw`);
    url.searchParams.set('access_token', mapboxToken);
    const response = await requireOk(await fetchWithTimeout(url));
    return validatePng(new Uint8Array(await response.arrayBuffer()), 'Mapbox Terrain-RGB');
  });
} else {
  console.log('SKIP  Mapbox Terrain-RGB tile — set MAPBOX_ACCESS_TOKEN to check it');
}

console.log(`Checking World Builder endpoints for ${bbox.south},${bbox.west},${bbox.north},${bbox.east}`);
let passed = true;
for (const check of checks) {
  passed = (await report(check.name, check.run)) && passed;
}
if (!passed) process.exitCode = 1;
