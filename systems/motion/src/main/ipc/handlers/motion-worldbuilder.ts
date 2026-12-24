/**
 * main/ipc/handlers/motion-worldbuilder.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC façade for Motion Worldbuilder:
 *   - Build map world into an existing project (returns ops for MotionStore)
 *   - Create a brand-new project directly from a map selection ("Start from Map")
 *   - Pick local GeoJSON/OSM/DEM files
 *   - Proxy/cache OpenStreetMap raster tiles & Nominatim geocoding for the map UI
 */

import { dialog, ipcMain, type BrowserWindow } from '../../runtime';

import { createBlankMotionDocument } from '../../../lib/motion/defaults.js';
import { applyMotionOps } from '../../../lib/motion/ops.js';
import {
  compileWorldScene,
  type WorldBuildOptions,
} from '../../../lib/motion/worldbuilder/index.js';
import { createLocalProjection } from '../../../lib/motion/worldbuilder/projection.js';
import type { GeoBBox } from '../../../lib/motion/worldbuilder/types.js';
import { getMotionAssetStore, getMotionProjectStore } from '../../motion/service.js';
import {
  resolveWorldbuilderDataset,
  WorldbuilderService,
  type WorldbuilderBuildInput,
} from '../../motion/worldbuilder/service.js';
import {
  fetchWorldDemGrid,
  loadLocalGeoDataset,
} from '../../motion/worldbuilder/sources.js';

const TILE_CACHE_LIMIT = 400;
const tileCache = new Map<string, string>();
const WORLD_DRAFT_CACHE_LIMIT = 4;
const WORLD_DRAFT_TTL_MS = 15 * 60 * 1000;
const worldDrafts = new Map<string, {
  dataset: import('../../../lib/motion/worldbuilder/types.js').WorldOsmDataset;
  dem: import('../../../lib/motion/worldbuilder/types.js').WorldDemGrid | null;
  dataSource: 'overpass' | 'demo' | 'local-file' | 'provided';
  fallbackMessage?: string;
  createdAt: number;
}>();

function takeDraftInput<T extends { draftId?: string }>(input: T) {
  const { draftId, ...options } = input;
  if (!draftId) return options;
  const draft = worldDrafts.get(draftId);
  if (!draft || Date.now() - draft.createdAt > WORLD_DRAFT_TTL_MS) {
    worldDrafts.delete(draftId);
    throw new Error('This world draft has expired. Generate the foundation again to continue.');
  }
  worldDrafts.delete(draftId);
  return {
    ...options,
    preloadedDataset: draft.dataset,
    preloadedDem: draft.dem,
    preloadedDataSource: draft.dataSource,
    preloadedFallbackMessage: draft.fallbackMessage,
  };
}

/**
 * Simple LRU eviction: when cache exceeds limit, remove oldest entry.
 * Keys are accessed in insertion order, so .keys().next() gives the oldest.
 */
function evictOldestTile() {
  const oldest = tileCache.keys().next().value;
  if (oldest !== undefined) {
    tileCache.delete(oldest);
  }
}

/**
 * Resolve pools for preview: return user-selected pools without generating starter kits.
 * Empty pools mean that category won't be instanced—the compiler will fall back to procedural.
 */
function getPreviewPools(requested: Partial<import('../../../lib/motion/worldbuilder/types').WorldPropertyPools>): import('../../../lib/motion/worldbuilder/types').WorldPropertyPools {
  return {
    residential: requested.residential ?? [],
    apartments: requested.apartments ?? [],
    commercial: requested.commercial ?? [],
    foliage: requested.foliage ?? [],
    vehicles: requested.vehicles ?? [],
    pedestrians: requested.pedestrians ?? [],
  };
}

export function registerMotionWorldbuilderHandlers({
  mainWindow,
}: {
  mainWindow: BrowserWindow;
}): void {
  const store = getMotionProjectStore();
  const assets = getMotionAssetStore();
  const service = new WorldbuilderService(store, assets);

  ipcMain.handle(
    'motion:worldbuilder-build',
    async (_event, req: WorldbuilderBuildInput) => {
      return service.buildWorld(takeDraftInput(req));
    },
  );

  ipcMain.handle(
    'motion:worldbuilder-create-project',
    async (
      _event,
      req: Omit<WorldbuilderBuildInput, 'projectId'> & { name: string },
    ) => {
      const cleanName = req.name.trim() || 'World Scene';
      const blank = createBlankMotionDocument({ name: cleanName });
      const created = await store.createProject({ name: cleanName, document: blank });
      const opened = await store.openProject(created.id);

      const built = await service.buildWorld(
        { ...takeDraftInput(req), projectId: created.id },
        opened.document,
      );
      const nextDoc = applyMotionOps(opened.document, built.ops, {
        now: new Date().toISOString(),
      });
      await store.saveProject(created.id, nextDoc, { forceBackup: true });
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('motion:changed');
      }
      return {
        projectId: created.id,
        path: created.path,
        stats: built.stats,
        dataSource: built.dataSource,
        fallbackMessage: built.fallbackMessage,
      };
    },
  );

  ipcMain.handle(
    'motion:worldbuilder-pick-file',
    async (_event, req: { kind: 'geo' | 'dem' }) => {
      const filters =
        req.kind === 'dem'
          ? [{ name: 'DEM JSON', extensions: ['json'] }]
          : [{ name: 'GeoJSON / OSM JSON', extensions: ['geojson', 'json'] }];
      const result = await dialog.showOpenDialog(mainWindow, {
        title: req.kind === 'dem' ? 'Select DEM Elevation JSON' : 'Select GeoJSON / OSM File',
        properties: ['openFile'],
        filters,
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      return { path: result.filePaths[0] };
    },
  );

  ipcMain.handle(
    'motion:worldbuilder-tile',
    async (_event, req: { z: number; x: number; y: number }) => {
      const z = Math.max(0, Math.min(19, Math.floor(req.z)));
      const maxTile = 1 << z;
      const x = ((Math.floor(req.x) % maxTile) + maxTile) % maxTile;
      const y = Math.floor(req.y);
      if (y < 0 || y >= maxTile) return null;

      const key = `${z}/${x}/${y}`;
      const cached = tileCache.get(key);
      if (cached) return cached;

      try {
        const res = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
          headers: { 'User-Agent': 'QedaMotionWorldbuilder/1.0' },
        });
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
        if (tileCache.size >= TILE_CACHE_LIMIT) {
          evictOldestTile();
        }
        tileCache.set(key, dataUrl);
        return dataUrl;
      } catch {
        return null;
      }
    },
  );

  ipcMain.handle(
    'motion:worldbuilder-geocode',
    async (_event, req: { query: string }) => {
      const q = req.query.trim();
      if (!q) return [];
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'QedaMotionWorldbuilder/1.0' },
        });
        if (!res.ok) return [];
        const rows = (await res.json()) as Array<{
          display_name: string;
          lat: string;
          lon: string;
          boundingbox?: [string, string, string, string];
        }>;
        return rows.map((row) => {
          const bbox: GeoBBox | undefined =
            row.boundingbox && row.boundingbox.length === 4
              ? {
                  south: parseFloat(row.boundingbox[0]),
                  north: parseFloat(row.boundingbox[1]),
                  west: parseFloat(row.boundingbox[2]),
                  east: parseFloat(row.boundingbox[3]),
                }
              : undefined;
          return {
            label: row.display_name,
            lat: parseFloat(row.lat),
            lon: parseFloat(row.lon),
            bbox,
          };
        });
      } catch {
        return [];
      }
    },
  );

  ipcMain.handle(
    'motion:worldbuilder-preview',
    async (_event, req: Omit<WorldbuilderBuildInput, 'projectId'>) => {
      try {
        // Fetch OSM + DEM data without storing to any project
        let dataset;
        let dem = null;
        let dataSource: 'overpass' | 'demo' | 'local-file' | 'provided';
        let fallbackMessage: string | undefined;
        const cachedDraft = req.draftId ? worldDrafts.get(req.draftId) : undefined;

        if (req.draftId && (!cachedDraft || Date.now() - cachedDraft.createdAt > WORLD_DRAFT_TTL_MS)) {
          worldDrafts.delete(req.draftId);
          throw new Error('This world draft has expired. Generate the foundation again to continue.');
        }

        if (cachedDraft) {
          dataset = cachedDraft.dataset;
          dem = cachedDraft.dem;
          dataSource = cachedDraft.dataSource;
          fallbackMessage = cachedDraft.fallbackMessage;
        } else if (req.provider === 'local-file') {
          if (!req.localGeoJsonPath) {
            throw new Error('Choose a GeoJSON or OSM file for local-file Worldbuilder mode.');
          }
          const loaded = await loadLocalGeoDataset(req.localGeoJsonPath, req.localDemJsonPath);
          dataset = loaded.dataset;
          dem = loaded.dem;
          dataSource = 'local-file';
        } else {
          const resolved = await resolveWorldbuilderDataset(req.bbox);
          dataset = resolved.dataset;
          dataSource = resolved.dataSource;
          fallbackMessage = resolved.fallbackMessage;
          const elevation = await fetchWorldDemGrid(req.bbox, {
            provider: req.provider,
            mapboxToken: req.mapboxToken,
          });
          dem = elevation.dem;
          fallbackMessage = [fallbackMessage, elevation.warning].filter(Boolean).join(' ') || undefined;
        }

        // Keep the exact source data for the final import so the review and
        // imported foundation remain consistent even if live OSM changes.
        const draftId = req.draftId ?? `world-draft-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        if (!cachedDraft) {
          worldDrafts.set(draftId, {
            dataset,
            dem,
            dataSource,
            fallbackMessage,
            createdAt: Date.now(),
          });
          while (worldDrafts.size > WORLD_DRAFT_CACHE_LIMIT) {
            const oldestDraftId = worldDrafts.keys().next().value;
            if (oldestDraftId === undefined) break;
            worldDrafts.delete(oldestDraftId);
          }
        }

        // Compile world without storing assets
        const compiled = await compileWorldScene(dataset, dem, {
          ...req,
          pools: getPreviewPools(req.pools),
        });

        const projection = createLocalProjection(req.bbox);
        const props = [
          ...compiled.residentialInstances.map((item) => ({ x: item.x, z: item.z, category: 'house' as const })),
          ...compiled.apartmentInstances.map((item) => ({ x: item.x, z: item.z, category: 'apartment' as const })),
          ...compiled.commercialInstances.map((item) => ({ x: item.x, z: item.z, category: 'commercial' as const })),
          ...compiled.foliageInstances.map((item) => ({ x: item.x, z: item.z, category: 'foliage' as const })),
          ...(req.pools?.vehicles?.length
            ? compiled.roadSplines.flatMap((spline) =>
                Array.from({ length: Math.min(spline.count, 12) }, (_, index) => {
                  const pointIndex = Math.floor((index / Math.max(1, spline.count)) * spline.points.length);
                  const point = spline.points[pointIndex];
                  return point ? { x: point[0], z: point[2], category: 'vehicle' as const } : null;
                }).filter((item): item is { x: number; z: number; category: 'vehicle' } => item !== null),
              )
            : []),
        ].slice(0, 2500);
        return {
          draftId,
          bounds: compiled.bounds,
          stats: compiled.stats,
          datumMeters: compiled.datumMeters,
          preview: {
            roads: dataset.roads.slice(0, 500).map((road) =>
              road.points.map((point) => projection.project(point)),
            ),
            footprints: dataset.buildings.slice(0, 1500).map((building) =>
              building.polygon.map((point) => projection.project(point)),
            ),
            terrain: compiled.terrainGrid,
            props,
          },
          offline: dataSource === 'demo',
          dataSource,
          message: fallbackMessage,
        };
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : 'Preview generation failed');
      }
    },
  );
}
