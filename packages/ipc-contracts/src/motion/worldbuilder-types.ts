/**
 * packages/ipc-contracts/src/motion/worldbuilder-types.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure data contracts for Motion Worldbuilder. Zero DOM, Electron, or WebGL
 * dependencies so the entire map-to-3D compiler is Jest-testable and portable.
 */

export type GeoPoint = {
  lat: number;
  lon: number;
};

export type GeoBBox = {
  south: number;
  west: number;
  north: number;
  east: number;
};

export type Point2D = [number, number]; // [x, z] in local meters (x=East, z=South)

export type WorldDataProvider = 'osm-terrarium' | 'mapbox' | 'local-file';

export type WorldModelPoolEntry = {
  assetId: string;
  /** Optional nominal footprint size [width, height, depth] in meters for scaling. */
  nominalSize?: [number, number, number];
  weight?: number;
};

export type WorldPropertyPools = {
  residential: WorldModelPoolEntry[];
  apartments: WorldModelPoolEntry[];
  commercial: WorldModelPoolEntry[];
  foliage: WorldModelPoolEntry[];
  vehicles: WorldModelPoolEntry[];
  pedestrians: WorldModelPoolEntry[];
};

export type WorldBuildOptions = {
  bbox: GeoBBox;
  /** Optional polygon in lat/lon defining the Hero Site to clear & grade. */
  heroParcel?: GeoPoint[];
  /** Flatten or terrace the Hero Parcel terrain pad. Default true. */
  flattenHeroParcel?: boolean;
  /** Optional explicit elevation override (meters above local datum) for Hero Parcel. */
  heroParcelElevation?: number;
  /** Terrain vertical scale multiplier. Default 1.0. */
  terrainExaggeration?: number;
  /** Grid resolution per axis for the terrain mesh (16..160). Default 64. */
  terrainResolution?: number;
  /** Synthesize residential lots along roads when OSM building footprints are sparse. */
  synthesizeSparseLots?: boolean;
  /** Threshold below which a block's footprints trigger synthetic lot generation. */
  syntheticLotDensity?: number; // 0..1
  /** Foliage scatter density along streets/parks (0..1). */
  foliageDensity?: number;
  /** Traffic/pedestrian density multiplier (0..1). */
  trafficDensity?: number;
  /** Deterministic seed for variant selection and synthetic lot jitter. */
  seed?: number;
  /** User-selected model pools per property/prop category. */
  pools: Partial<WorldPropertyPools>;
  provider?: WorldDataProvider;
};

export type OsmRoadKind =
  | 'motorway'
  | 'trunk'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'residential'
  | 'service'
  | 'footway'
  | 'cycleway'
  | 'track';

export type OsmBuildingKind =
  | 'residential'
  | 'apartments'
  | 'commercial'
  | 'industrial'
  | 'sports'
  | 'other';

export type OsmRoadFeature = {
  id: string;
  name?: string;
  kind: OsmRoadKind;
  points: GeoPoint[];
  lanes?: number;
  oneway?: boolean;
};

export type OsmBuildingFeature = {
  id: string;
  name?: string;
  kind: OsmBuildingKind;
  polygon: GeoPoint[];
  levels?: number;
  heightMeters?: number;
};

export type OsmLanduseFeature = {
  id: string;
  name?: string;
  kind: 'residential' | 'park' | 'pitch' | 'track' | 'water' | 'pool' | 'commercial' | 'parking';
  polygon: GeoPoint[];
};

export type OsmTreeFeature = {
  id: string;
  point: GeoPoint;
};

export type OsmPoiFeature = {
  id: string;
  name: string;
  category: 'building' | 'sports' | 'park' | 'road' | 'transit' | 'landmark';
  point: GeoPoint;
  description?: string;
};

export type WorldOsmDataset = {
  roads: OsmRoadFeature[];
  buildings: OsmBuildingFeature[];
  landuse: OsmLanduseFeature[];
  trees: OsmTreeFeature[];
  pois: OsmPoiFeature[];
};

export type WorldDemGrid = {
  bbox: GeoBBox;
  cols: number;
  rows: number;
  /** Row-major elevations in meters, north-to-south (row 0 = north). */
  elevations: number[];
};

export type WorldPropInstance = {
  x: number;
  y: number;
  z: number;
  ry: number;
  sx: number;
  sy: number;
  sz: number;
  variant: number;
  /** Optional subtle hex tint override for variation. */
  tint?: string;
};

export type WorldSplinePath = {
  id: string;
  name: string;
  kind: 'vehicle' | 'pedestrian';
  points: Array<[number, number, number]>;
  speed: number;
  count: number;
  closed: boolean;
};

export type WorldHotspotSpec = {
  id: string;
  title: string;
  description?: string;
  category: OsmPoiFeature['category'];
  position: [number, number, number];
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
};

export type CompiledMeshData = {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors?: Float32Array;
  indices: Uint32Array;
  baseColorFactor: [number, number, number, number];
  roughnessFactor: number;
  metallicFactor: number;
};

export type CompiledRoadNetwork = {
  asphaltMesh: CompiledMeshData;
  sidewalkMesh: CompiledMeshData;
  markingMesh: CompiledMeshData;
  roadSplines: WorldSplinePath[];
  pedestrianSplines: WorldSplinePath[];
  localRoads: Array<{
    id: string;
    name?: string;
    kind: OsmRoadKind;
    width: number;
    points: Point2D[];
  }>;
};

export type CompiledParcelsResult = {
  residentialInstances: WorldPropInstance[];
  apartmentInstances: WorldPropInstance[];
  commercialInstances: WorldPropInstance[];
  foliageInstances: WorldPropInstance[];
  fallbackBuildingsMesh: CompiledMeshData | null;
  sportsFeaturesMesh: CompiledMeshData | null;
  waterMesh: CompiledMeshData | null;
  synthesizedCount: number;
  excludedCount: number;
};
