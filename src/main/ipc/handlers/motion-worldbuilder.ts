/**
 * main/ipc/handlers/motion-worldbuilder.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC façade for Motion Worldbuilder:
 *   - Build map world into an existing project (returns ops for MotionStore)
 *   - Create a brand-new project directly from a map selection ("Start from Map")
 *   - Pick local GeoJSON/OSM/DEM files
 *   - Proxy/cache OpenStreetMap raster tiles & Nominatim geocoding for the map UI
 */

import { dialog, ipcMain, type BrowserWindow } from 'electron';

import { createBlankMotionDocument } from '../../../lib/motion/defaults.js';
import { applyMotionOps } from '../../../lib/motion/ops.js';
import {
  compileWorldScene,
  type WorldBuildOptions,
} from '../../../lib/motion/worldbuilder/index.js';
import type { GeoBBox } from '../../../lib/motion/worldbuilder/types.js';
import { getMotionAssetStore, getMotionProjectStore } from '../../motion/service.js';
import {
  WorldbuilderService,
  type WorldbuilderBuildInput,
} from '../../motion/worldbuilder/service.js';
import {
  fetchDemGrid,
  fetchOverpassDataset,
  loadLocalGeoDataset,
} from '../../motion/worldbuilder/sources.js';

const TILE_CACHE_LIMIT = 400;
const tileCache = new Map<string, string>();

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
      return service.buildWorld(req);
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
        { ...req, projectId: created.id },
        opened.document,
      );
      const nextDoc = applyMotionOps(opened.document, built.ops, {
        now: new Date().toISOString(),
      });
      await store.saveProject(created.id, nextDoc, { forceBackup: true });
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('motion:changed');
      }
      return { projectId: created.id, path: created.path, stats: built.stats };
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
          const oldest = tileCache.keys().next().value;
          if (oldest !== undefined) tileCache.delete(oldest);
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

        if (req.provider === 'local-file') {
          if (!req.localGeoJsonPath) {
            throw new Error('Choose a GeoJSON or OSM file for local-file Worldbuilder mode.');
          }
          const loaded = await loadLocalGeoDataset(req.localGeoJsonPath, req.localDemJsonPath);
          dataset = loaded.dataset;
          dem = loaded.dem;
        } else {
          dataset = await fetchOverpassDataset(req.bbox);
          try {
            dem = await fetchDemGrid(req.bbox, {
              provider: req.provider,
              mapboxToken: req.mapboxToken,
            });
          } catch {
            // Fall back gracefully to flat datum if elevation tiles unreachable
            dem = null;
          }
        }

        // Compile world without storing assets
        const compiled = await compileWorldScene(dataset, dem, {
          ...req,
          pools: req.pools || {},
        });

        return {
          bounds: compiled.bounds,
          stats: compiled.stats,
          datumMeters: compiled.datumMeters,
        };
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : 'Preview generation failed');
      }
    },
  );
}
