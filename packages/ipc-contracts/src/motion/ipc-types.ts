/**
 * Motion IPC payload types shared by the desktop app, Studio, and Motion.
 * Runtime stores stay in `@qeda/system-motion`; this file is the contract surface.
 */

import type { MotionAsset, MotionAssetKind, MotionDocument } from './types.js';
import type {
  WorldBuildOptions,
  WorldDemGrid,
  WorldOsmDataset,
} from './worldbuilder-types.js';

export type MotionStagedAsset = {
  importId: string;
  name: string;
  sourceName: string;
  probeUrl: string;
  kind: MotionAssetKind | 'unknown';
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  frameCount?: number;
  fps?: number;
  warnings: string[];
};

export type MotionImportError = {
  name: string;
  code:
    | 'MOTION_IMPORT_UNSUPPORTED'
    | 'MOTION_IMPORT_TOO_LARGE'
    | 'MOTION_IMPORT_UNREADABLE'
    | 'MOTION_IMPORT_PROBE_FAILED'
    | 'MOTION_IMPORT_SEQUENCE_GAP'
    | 'MOTION_IMPORT_LIMIT';
  message: string;
};

export type MotionAssetCommit = {
  importId: string;
  kind: MotionAssetKind;
  fps?: number;
  frameCount?: number;
  metadata?: Record<string, unknown>;
};

export type MotionProjectSummary = {
  id: string;
  name: string;
  path: string;
  sceneCount: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  revision?: number;
  thumbnailUrl: string | null;
  createdAt: string;
  updatedAt: string;
  missing: boolean;
  lastOpenedAt: string | null;
  latestRender: { filePath: string; createdAt: string } | null;
};

export type MotionOpenResult = {
  document: MotionDocument;
  path: string;
  dirty: boolean;
  readOnly: boolean;
  recovery: null | {
    savedAt: string;
    revision: number;
    canonicalRevision: number | null;
    canonicalDamaged: boolean;
    canonicalError?: string;
  };
  warnings: string[];
};

export type MotionBackupSummary = {
  revision: number;
  bytes: number;
  modifiedAt: string;
};

export type MotionLocalModelEntry = {
  id: string;
  name: string;
  source: string;
  relativePath: string;
  byteSize: number;
  hasAnimations: boolean;
  animationCount: number;
  animationNames: string[];
  hasSkin: boolean;
  skinCount: number;
  boneCount: number;
  nodeCount: number;
  nodeNames: string[];
  meshCount: number;
  materialCount: number;
  materialNames: string[];
  cameraCount: number;
  textureCount: number;
  generator?: string;
  boundsMin?: [number, number, number];
  boundsMax?: [number, number, number];
};

export type MotionRemoteProviderId = 'polyhaven' | 'sketchfab';
export type MotionRemoteAssetKind = 'model' | 'environment';

export type MotionRemoteAssetHit = {
  provider: MotionRemoteProviderId;
  id: string;
  name: string;
  kind: MotionRemoteAssetKind;
  creator?: string;
  license: string;
  attribution?: string;
  thumbnailUrl?: string;
  pageUrl: string;
  description?: string;
  popularity?: number;
};

export type MotionRemoteVariant = {
  id: string;
  label: string;
  format: 'hdr' | 'exr' | 'glb';
  byteSize?: number;
  resolution?: number;
};

export type MotionRemoteProvenance = {
  source: MotionRemoteProviderId;
  sourceAssetId: string;
  sourceUrl: string;
  license: string;
  creator?: string;
  attribution?: string;
  providerCredit: string;
  retrievedAt: string;
  variant: string;
  upstreamUrl: string;
};

export type MotionRemoteProgress = {
  requestId?: string;
  assetId: string;
  receivedBytes: number;
  totalBytes?: number;
};

export type MotionRemoteImportResult = {
  items: MotionStagedAsset[];
  errors: MotionImportError[];
  provenance: Record<string, MotionRemoteProvenance>;
};

export type MotionExportContainer = 'mp4' | 'webm';
export type MotionExportPresetId =
  | 'launch-1080p'
  | 'launch-4k'
  | 'social-vertical'
  | 'social-square'
  | 'webm-vp9'
  | 'webm-av1';

export type MotionExportSettings = {
  presetId: MotionExportPresetId;
  container: MotionExportContainer;
  codecs: readonly string[];
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  extension: '.mp4' | '.webm';
};

export type MotionRenderPhase =
  | 'snapshot'
  | 'preflight'
  | 'prepare'
  | 'render'
  | 'finalize'
  | 'done'
  | 'failed'
  | 'cancelled';

export type MotionRenderProgress = {
  jobId: string;
  phase: MotionRenderPhase;
  frame: number;
  frameCount: number;
  fraction: number;
  error?: string;
};

export type MotionRenderRange = { start: number; end: number; sequence?: boolean };

export type MotionRenderJobPayload = {
  jobId: string;
  mode?: 'video' | 'still';
  stillTime?: number;
  document: MotionDocument;
  settings: Pick<MotionExportSettings, 'width' | 'height' | 'fps' | 'bitrate' | 'extension'> & {
    container: MotionExportContainer;
    codecs: readonly string[];
  };
  range: MotionRenderRange;
  frameCount: number;
};

export type MotionWorldBounds = {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  width: number;
  depth: number;
  minY: number;
  maxY: number;
};

export type MotionWorldStats = {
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

export type WorldbuilderBuildInput = WorldBuildOptions & {
  projectId: string;
  draftId?: string;
  customFeatures?: Array<{
    id: string;
    assetId: string;
    name: string;
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
  }>;
  localGeoJsonPath?: string;
  localDemJsonPath?: string;
  mapboxToken?: string;
  preloadedDataset?: WorldOsmDataset;
  preloadedDem?: WorldDemGrid | null;
  preloadedDataSource?: 'overpass' | 'demo' | 'local-file';
  preloadedFallbackMessage?: string;
  includeSky?: boolean;
  timeOfDay?: number;
  replaceExistingWorld?: boolean;
};

export type WorldbuilderBuildOutput = {
  ops: Array<{ op: string } & Record<string, unknown>>;
  assets: MotionAsset[];
  stats: MotionWorldStats;
  bounds: MotionWorldBounds;
  datumMeters: number;
  worldGroupId: string;
  dataSource: 'overpass' | 'demo' | 'local-file' | 'provided';
  fallbackMessage?: string;
};

export type WorldbuilderPreviewOutput = {
  draftId: string;
  bounds: MotionWorldBounds;
  stats: MotionWorldStats;
  datumMeters: number;
  preview: {
    roads: Array<Array<[number, number]>>;
    footprints: Array<Array<[number, number]>>;
    terrain: { cols: number; rows: number; heights: number[] };
    props: Array<{
      x: number;
      z: number;
      category: 'house' | 'apartment' | 'commercial' | 'foliage' | 'vehicle';
    }>;
  };
  offline: boolean;
  dataSource: 'overpass' | 'demo' | 'local-file';
  message?: string;
};
