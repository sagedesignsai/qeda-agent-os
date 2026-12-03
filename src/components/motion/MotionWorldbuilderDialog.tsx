/**
 * components/motion/MotionWorldbuilderDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Interactive Map Picker & Worldbuilder configurator.
 *
 * Works in two modes:
 *   - 'editor': builds into the currently open Motion document via `motionStore.commit()`
 *   - 'create': creates a brand-new Motion project from the selected map region
 *
 * Tiles and geocoding go through main-process IPC so the renderer keeps a
 * strict CSP and works seamlessly with OSM headers and caching.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BoxSelectIcon,
  EyeIcon,
  GlobeIcon,
  Loader2Icon,
  MapIcon,
  MapPinIcon,
  MinusIcon,
  PentagonIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { motionStore } from '@/hooks/use-motion-store';
import type { MotionAsset } from '@/lib/motion/types';
import type {
  GeoBBox,
  GeoPoint,
  WorldDataProvider,
  WorldPropertyPools,
} from '@/lib/motion/worldbuilder/types';

type MapDrawTool = 'pan' | 'bbox' | 'hero';
type WorldbuilderPreview = {
  bounds: { width: number; depth: number };
  stats: {
    roadCount: number;
    buildingFootprints: number;
    residentialCount: number;
    foliageCount: number;
  };
  datumMeters: number;
};

interface MotionWorldbuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'editor' | 'create';
  projectId?: string;
  projectAssets?: readonly MotionAsset[];
  onProjectCreated?: (projectId: string) => void;
}

const TILE_SIZE = 256;
const TILE_CACHE_LIMIT = 64;
type CachedTile = HTMLImageElement | 'loading' | 'error';

function trimTileCache(cache: Map<string, CachedTile>) {
  while (cache.size > TILE_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) return;
    cache.delete(oldestKey);
  }
}

function lonToWorldX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * Math.pow(2, zoom) * TILE_SIZE;
}

function latToWorldY(lat: number, zoom: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    Math.pow(2, zoom) *
    TILE_SIZE
  );
}

function worldXToLon(wx: number, zoom: number): number {
  return (wx / (Math.pow(2, zoom) * TILE_SIZE)) * 360 - 180;
}

function worldYToLat(wy: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * wy) / (Math.pow(2, zoom) * TILE_SIZE);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function MotionWorldbuilderDialog({
  open,
  onOpenChange,
  mode,
  projectId,
  projectAssets = [],
  onProjectCreated,
}: MotionWorldbuilderDialogProps) {
  // Default view: Johannesburg / Soweto sports complex area (~400m bbox)
  const [center, setCenter] = useState<GeoPoint>({
    lat: -26.2355,
    lon: 27.9438,
  });
  const [zoom, setZoom] = useState(16);
  const [drawTool, setDrawTool] = useState<MapDrawTool>('bbox');
  const [bbox, setBbox] = useState<GeoBBox>({
    south: -26.2373,
    west: 27.9415,
    north: -26.2337,
    east: 27.9461,
  });
  const [heroParcel, setHeroParcel] = useState<GeoPoint[]>([]);

  // Search & provider state
  const [projectName, setProjectName] = useState('World Scene');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ label: string; lat: number; lon: number; bbox?: GeoBBox }>
  >([]);
  const [provider, setProvider] = useState<WorldDataProvider>('osm-terrarium');
  const [mapboxToken, setMapboxToken] = useState('');
  const [localGeoJsonPath, setLocalGeoJsonPath] = useState('');
  const [localDemJsonPath, setLocalDemJsonPath] = useState('');

  // Replacement pool & world parameters
  const [residentialAssetId, setResidentialAssetId] =
    useState<string>('starter');
  const [apartmentAssetId, setApartmentAssetId] = useState<string>('starter');
  const [commercialAssetId, setCommercialAssetId] = useState<string>('starter');
  const [foliageAssetId, setFoliageAssetId] = useState<string>('starter');
  const [vehicleAssetId, setVehicleAssetId] = useState<string>('starter');
  const [flattenHeroParcel, setFlattenHeroParcel] = useState(true);
  const [synthesizeSparseLots, setSynthesizeSparseLots] = useState(true);
  const [foliageDensity, setFoliageDensity] = useState(0.55);
  const [trafficDensity, setTrafficDensity] = useState(0.6);
  const [timeOfDay, setTimeOfDay] = useState(15.5);
  const [building, setBuilding] = useState(false);
  const [openSettingsSection, setOpenSettingsSection] = useState('source');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tileImagesRef = useRef(new Map<string, CachedTile>());
  const drawMapRef = useRef<() => void>(() => undefined);
  const dragFrameRef = useRef<number | null>(null);
  const pendingDragRef = useRef<{
    sx: number;
    sy: number;
    width: number;
    height: number;
  } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    tool: MapDrawTool;
    startX: number;
    startY: number;
    startCenter: GeoPoint;
    startGeo: GeoPoint;
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<'configure' | 'preview'>(
    'configure',
  );
  const [previewResult, setPreviewResult] = useState<{
    key: string;
    data: WorldbuilderPreview;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const modelAssets = useMemo(
    () => projectAssets.filter((a) => a.kind === 'model'),
    [projectAssets],
  );

  const pools = useMemo((): Partial<WorldPropertyPools> => {
    const entry = (id: string) =>
      id && id !== 'starter' ? [{ assetId: id }] : undefined;
    return {
      ...(entry(residentialAssetId)
        ? { residential: entry(residentialAssetId) }
        : {}),
      ...(entry(apartmentAssetId)
        ? { apartments: entry(apartmentAssetId) }
        : {}),
      ...(entry(commercialAssetId)
        ? { commercial: entry(commercialAssetId) }
        : {}),
      ...(entry(foliageAssetId) ? { foliage: entry(foliageAssetId) } : {}),
      ...(entry(vehicleAssetId) ? { vehicles: entry(vehicleAssetId) } : {}),
    };
  }, [
    apartmentAssetId,
    commercialAssetId,
    foliageAssetId,
    residentialAssetId,
    vehicleAssetId,
  ]);

  const worldOptions = useMemo(
    () => ({
      bbox,
      ...(heroParcel.length >= 3 ? { heroParcel } : {}),
      flattenHeroParcel,
      synthesizeSparseLots,
      foliageDensity,
      trafficDensity,
      timeOfDay,
      provider,
      ...(provider === 'mapbox' && mapboxToken.trim()
        ? { mapboxToken: mapboxToken.trim() }
        : {}),
      ...(provider === 'local-file' && localGeoJsonPath
        ? { localGeoJsonPath }
        : {}),
      ...(provider === 'local-file' && localDemJsonPath
        ? { localDemJsonPath }
        : {}),
      pools,
    }),
    [
      bbox,
      flattenHeroParcel,
      foliageDensity,
      heroParcel,
      localDemJsonPath,
      localGeoJsonPath,
      mapboxToken,
      pools,
      provider,
      synthesizeSparseLots,
      timeOfDay,
      trafficDensity,
    ],
  );
  const worldOptionsKey = JSON.stringify(worldOptions);
  const previewData =
    previewResult?.key === worldOptionsKey ? previewResult.data : null;
  const previewIsStale = previewResult !== null && previewData === null;

  const validationMessage = useMemo(() => {
    if (
      !Number.isFinite(bbox.south) ||
      !Number.isFinite(bbox.west) ||
      !Number.isFinite(bbox.north) ||
      !Number.isFinite(bbox.east) ||
      bbox.north <= bbox.south ||
      bbox.east <= bbox.west
    ) {
      return 'Select a map area with a non-zero width and height.';
    }
    if (provider === 'mapbox' && !mapboxToken.trim()) {
      return 'Add a Mapbox access token or choose another data source.';
    }
    if (provider === 'local-file' && !localGeoJsonPath) {
      return 'Choose a GeoJSON or OSM file for local-file mode.';
    }
    if (mode === 'editor' && !projectId) {
      return 'Open a Motion project before generating a world.';
    }
    if (mode === 'create' && !projectName.trim()) {
      return 'Enter a name for the new world project.';
    }
    return null;
  }, [
    bbox,
    localGeoJsonPath,
    mapboxToken,
    mode,
    projectId,
    projectName,
    provider,
  ]);

  const selectedModelCount = [
    residentialAssetId,
    apartmentAssetId,
    commercialAssetId,
    foliageAssetId,
    vehicleAssetId,
  ].filter((id) => id !== 'starter').length;

  const sourceSummary =
    provider === 'osm-terrarium'
      ? 'Free OpenStreetMap + Terrarium elevation'
      : provider === 'mapbox'
        ? mapboxToken.trim()
          ? 'Mapbox Terrain-RGB'
          : 'Mapbox token needed'
        : localGeoJsonPath
          ? localGeoJsonPath.split(/[\\/]/).pop()
          : 'Choose a local map file';

  const settingsSummary = [
    heroParcel.length >= 3 ? 'Hero parcel set' : 'No hero parcel',
    flattenHeroParcel ? 'Pad flattening' : 'Natural terrain',
    synthesizeSparseLots ? 'Fill sparse lots' : 'Existing lots only',
    `Foliage ${Math.round(foliageDensity * 100)}%`,
    `Traffic ${Math.round(trafficDensity * 100)}%`,
    `${timeOfDay.toFixed(1)}h`,
  ].join(' · ');

  const screenToGeo = useCallback(
    (sx: number, sy: number, width: number, height: number): GeoPoint => {
      const cx = lonToWorldX(center.lon, zoom);
      const cy = latToWorldY(center.lat, zoom);
      return {
        lon: worldXToLon(cx + (sx - width * 0.5), zoom),
        lat: worldYToLat(cy + (sy - height * 0.5), zoom),
      };
    },
    [center, zoom],
  );

  const geoToScreen = useCallback(
    (pt: GeoPoint, width: number, height: number): [number, number] => {
      const cx = lonToWorldX(center.lon, zoom);
      const cy = latToWorldY(center.lat, zoom);
      return [
        lonToWorldX(pt.lon, zoom) - cx + width * 0.5,
        latToWorldY(pt.lat, zoom) - cy + height * 0.5,
      ];
    },
    [center, zoom],
  );

  const applyDragPoint = useCallback(
    (sx: number, sy: number, width: number, height: number) => {
      const drag = dragRef.current;
      if (!drag?.active) return;

      if (drag.tool === 'pan') {
        const dx = sx - drag.startX;
        const dy = sy - drag.startY;
        const wx = lonToWorldX(drag.startCenter.lon, zoom) - dx;
        const wy = latToWorldY(drag.startCenter.lat, zoom) - dy;
        setCenter({
          lon: worldXToLon(wx, zoom),
          lat: worldYToLat(wy, zoom),
        });
      } else if (drag.tool === 'bbox') {
        const geo = screenToGeo(sx, sy, width, height);
        setBbox({
          south: Math.min(drag.startGeo.lat, geo.lat),
          north: Math.max(drag.startGeo.lat, geo.lat),
          west: Math.min(drag.startGeo.lon, geo.lon),
          east: Math.max(drag.startGeo.lon, geo.lon),
        });
      }
    },
    [screenToGeo, zoom],
  );

  const flushPendingDrag = useCallback(() => {
    if (dragFrameRef.current !== null) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
    const pending = pendingDragRef.current;
    pendingDragRef.current = null;
    if (pending) {
      applyDragPoint(pending.sx, pending.sy, pending.width, pending.height);
    }
  }, [applyDragPoint]);

  const drawMap = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#181c24';
    ctx.fillRect(0, 0, w, h);

    const cx = lonToWorldX(center.lon, zoom);
    const cy = latToWorldY(center.lat, zoom);
    const left = cx - w * 0.5;
    const top = cy - h * 0.5;
    const txMin = Math.floor(left / TILE_SIZE);
    const txMax = Math.floor((left + w) / TILE_SIZE);
    const tyMin = Math.floor(top / TILE_SIZE);
    const tyMax = Math.floor((top + h) / TILE_SIZE);
    const maxTile = 1 << zoom;

    for (let ty = tyMin; ty <= tyMax; ty += 1) {
      if (ty < 0 || ty >= maxTile) continue;
      for (let tx = txMin; tx <= txMax; tx += 1) {
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        const key = `${zoom}/${wrappedX}/${ty}`;
        const cached = tileImagesRef.current.get(key);
        const dx = Math.round(tx * TILE_SIZE - left);
        const dy = Math.round(ty * TILE_SIZE - top);

        if (cached instanceof HTMLImageElement) {
          ctx.drawImage(cached, dx, dy, TILE_SIZE, TILE_SIZE);
        } else {
          ctx.fillStyle = '#202632';
          ctx.fillRect(dx, dy, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = '#2c3342';
          ctx.strokeRect(dx, dy, TILE_SIZE, TILE_SIZE);

          if (!cached) {
            tileImagesRef.current.set(key, 'loading');
            trimTileCache(tileImagesRef.current);
            void window.electron.ipc
              .invoke<string | null>('motion:worldbuilder-tile', {
                z: zoom,
                x: wrappedX,
                y: ty,
              })
              .then((dataUrl) => {
                if (!dataUrl) {
                  tileImagesRef.current.set(key, 'error');
                  trimTileCache(tileImagesRef.current);
                  return;
                }
                const img = new Image();
                img.onload = () => {
                  tileImagesRef.current.set(key, img);
                  trimTileCache(tileImagesRef.current);
                  requestAnimationFrame(() => drawMapRef.current());
                };
                img.src = dataUrl;
              })
              .catch(() => {
                tileImagesRef.current.set(key, 'error');
                trimTileCache(tileImagesRef.current);
              });
          }
        }
      }
    }

    // Draw selected BBox
    const [bx0, by0] = geoToScreen({ lat: bbox.north, lon: bbox.west }, w, h);
    const [bx1, by1] = geoToScreen({ lat: bbox.south, lon: bbox.east }, w, h);
    ctx.fillStyle = 'rgba(59, 130, 246, 0.16)';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2;
    ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
    ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);

    // Draw Hero Parcel polygon
    if (heroParcel.length > 0) {
      ctx.beginPath();
      heroParcel.forEach((pt, idx) => {
        const [sx, sy] = geoToScreen(pt, w, h);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      if (heroParcel.length >= 3) {
        ctx.closePath();
        ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.fill();
      }
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (const pt of heroParcel) {
        const [sx, sy] = geoToScreen(pt, w, h);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [bbox, center, geoToScreen, heroParcel, zoom]);

  drawMapRef.current = drawMap;

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(drawMap);
    return () => cancelAnimationFrame(id);
  }, [open, drawMap]);

  useEffect(
    () => () => {
      if (dragFrameRef.current !== null) {
        cancelAnimationFrame(dragFrameRef.current);
      }
    },
    [],
  );

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q || searching) return;
    setSearching(true);
    try {
      const results = await window.electron.ipc.invoke<
        Array<{ label: string; lat: number; lon: number; bbox?: GeoBBox }>
      >('motion:worldbuilder-geocode', { query: q });
      setSearchResults(results);
      if (results.length === 0) toast.info('No matching places found.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const selectSearchResult = (item: { lat: number; lon: number }) => {
    setCenter({ lat: item.lat, lon: item.lon });
    const dLat = 0.0018;
    const dLon = 0.0022;
    setBbox({
      south: item.lat - dLat,
      north: item.lat + dLat,
      west: item.lon - dLon,
      east: item.lon + dLon,
    });
    setSearchResults([]);
  };

  const pickFile = async (kind: 'geo' | 'dem') => {
    try {
      const picked = await window.electron.ipc.invoke<{ path: string } | null>(
        'motion:worldbuilder-pick-file',
        { kind },
      );
      if (!picked) return;
      if (kind === 'geo') setLocalGeoJsonPath(picked.path);
      else setLocalDemJsonPath(picked.path);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'File selection failed.',
      );
    }
  };

  const generatePreview = async () => {
    if (previewLoading || validationMessage) return;
    const requestKey = worldOptionsKey;
    setPreviewLoading(true);
    try {
      const preview = await window.electron.ipc.invoke<WorldbuilderPreview>(
        'motion:worldbuilder-preview',
        worldOptions,
      );
      setPreviewResult({ key: requestKey, data: preview });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Preview generation failed.',
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleBuild = async () => {
    if (building || validationMessage) return;
    setBuilding(true);
    try {
      const common = {
        ...worldOptions,
        replaceExistingWorld: true,
      };

      if (mode === 'create') {
        const res = await window.electron.ipc.invoke<{
          projectId: string;
          path: string;
          stats: {
            residentialCount: number;
            roadCount: number;
            foliageCount: number;
          };
        }>('motion:worldbuilder-create-project', {
          name: projectName.trim(),
          ...common,
        });
        toast.success(
          `World created: ${res.stats.roadCount} roads, ${res.stats.residentialCount} houses, ${res.stats.foliageCount} trees.`,
        );
        onOpenChange(false);
        onProjectCreated?.(res.projectId);
      } else {
        if (!projectId) throw new Error('No active Motion project.');
        const res = await window.electron.ipc.invoke<{
          ops: import('@/lib/motion/ops').MotionOpRequest[];
          stats: {
            residentialCount: number;
            roadCount: number;
            foliageCount: number;
          };
        }>('motion:worldbuilder-build', {
          projectId,
          ...common,
        });
        motionStore.commit('Build map world', res.ops, { approved: true });
        toast.success(
          `World built: ${res.stats.roadCount} roads, ${res.stats.residentialCount} houses, ${res.stats.foliageCount} trees.`,
        );
        onOpenChange(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Worldbuilder failed.',
      );
    } finally {
      setBuilding(false);
    }
  };

  const poolSelect = (
    label: string,
    value: string,
    onChange: (val: string) => void,
  ) => (
    <label className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 max-w-44 rounded border border-border/60 bg-background px-2 text-[11px]"
      >
        <option value="starter">Starter Kit GLB</option>
        {modelAssets.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!building) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        showCloseButton={!building}
        className="h-[calc(100vh-2rem)] max-h-[48rem] w-[calc(100vw-2rem)] max-w-6xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GlobeIcon className="size-4 text-primary" />
            Worldbuilder
          </DialogTitle>
          <DialogDescription>
            Choose an area, tune its details, then review the result before
            generating.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,1.35fr)_minmax(19rem,1fr)] lg:overflow-hidden">
          <section
            className="flex min-h-0 flex-col gap-2"
            aria-label="Map area"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <SearchIcon className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearch();
                  }}
                  placeholder="Search a place or address"
                  aria-label="Search a place or address"
                  className="h-8 pl-7 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                disabled={searching || !searchQuery.trim()}
                onClick={() => void handleSearch()}
              >
                {searching ? (
                  <>
                    <Loader2Icon className="size-3.5 animate-spin" />
                    Searching
                  </>
                ) : (
                  'Search'
                )}
              </Button>
            </div>

            {searchResults.length > 0 && (
              <div
                className="max-h-28 overflow-y-auto rounded-md border border-border/60 bg-card p-1 text-[11px]"
                role="group"
                aria-label="Place search results"
              >
                {searchResults.map((result, index) => (
                  <button
                    key={`${result.lat}:${result.lon}:${index}`}
                    type="button"
                    onClick={() => selectSearchResult(result)}
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MapPinIcon className="size-3 shrink-0 text-primary" />
                    <span className="truncate">{result.label}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant={drawTool === 'pan' ? 'secondary' : 'outline'}
                  className="h-7 px-2 text-[11px]"
                  aria-pressed={drawTool === 'pan'}
                  onClick={() => setDrawTool('pan')}
                >
                  Pan
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={drawTool === 'bbox' ? 'secondary' : 'outline'}
                  className="h-7 gap-1 px-2 text-[11px]"
                  aria-pressed={drawTool === 'bbox'}
                  onClick={() => setDrawTool('bbox')}
                >
                  <BoxSelectIcon className="size-3" />
                  Area
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={drawTool === 'hero' ? 'secondary' : 'outline'}
                  className="h-7 gap-1 px-2 text-[11px]"
                  aria-pressed={drawTool === 'hero'}
                  onClick={() => setDrawTool('hero')}
                >
                  <PentagonIcon className="size-3 text-amber-500" />
                  Hero parcel ({heroParcel.length})
                </Button>
              </div>
              {heroParcel.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                  onClick={() => setHeroParcel([])}
                >
                  <Trash2Icon className="size-3" />
                  Clear parcel
                </Button>
              )}
            </div>

            <div className="relative min-h-52 flex-1 overflow-hidden rounded-lg border border-border/60 bg-muted/20">
              <canvas
                ref={canvasRef}
                width={520}
                height={340}
                role="img"
                aria-label={`Map area selector. Current tool: ${drawTool}.`}
                className="block h-auto max-h-[50vh] w-full touch-none cursor-crosshair select-none lg:max-h-full"
                onWheel={(event) => {
                  event.preventDefault();
                  setZoom((current) =>
                    Math.max(
                      12,
                      Math.min(18, current + (event.deltaY < 0 ? 1 : -1)),
                    ),
                  );
                }}
                onPointerDown={(event) => {
                  const canvas = canvasRef.current;
                  if (!canvas) return;
                  const rect = canvas.getBoundingClientRect();
                  const sx =
                    ((event.clientX - rect.left) / rect.width) * canvas.width;
                  const sy =
                    ((event.clientY - rect.top) / rect.height) * canvas.height;
                  const geo = screenToGeo(sx, sy, canvas.width, canvas.height);

                  if (drawTool === 'hero') {
                    setHeroParcel((previous) => [...previous, geo]);
                    return;
                  }
                  event.currentTarget.setPointerCapture(event.pointerId);
                  dragRef.current = {
                    active: true,
                    tool: drawTool,
                    startX: sx,
                    startY: sy,
                    startCenter: center,
                    startGeo: geo,
                  };
                }}
                onPointerMove={(event) => {
                  if (!dragRef.current?.active) return;
                  const canvas = canvasRef.current;
                  if (!canvas) return;
                  const rect = canvas.getBoundingClientRect();
                  pendingDragRef.current = {
                    sx:
                      ((event.clientX - rect.left) / rect.width) * canvas.width,
                    sy:
                      ((event.clientY - rect.top) / rect.height) *
                      canvas.height,
                    width: canvas.width,
                    height: canvas.height,
                  };
                  if (dragFrameRef.current === null) {
                    dragFrameRef.current = requestAnimationFrame(() => {
                      dragFrameRef.current = null;
                      const pending = pendingDragRef.current;
                      pendingDragRef.current = null;
                      if (pending) {
                        applyDragPoint(
                          pending.sx,
                          pending.sy,
                          pending.width,
                          pending.height,
                        );
                      }
                    });
                  }
                }}
                onPointerUp={() => {
                  flushPendingDrag();
                  if (dragRef.current) dragRef.current.active = false;
                }}
                onPointerCancel={() => {
                  flushPendingDrag();
                  if (dragRef.current) dragRef.current.active = false;
                }}
              />
              <div className="absolute top-2 right-2 flex flex-col overflow-hidden rounded-md border border-border/60 bg-background/90 shadow-sm">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Zoom in"
                  disabled={zoom >= 18}
                  onClick={() =>
                    setZoom((current) => Math.min(18, current + 1))
                  }
                >
                  <PlusIcon />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Zoom out"
                  disabled={zoom <= 12}
                  onClick={() =>
                    setZoom((current) => Math.max(12, current - 1))
                  }
                >
                  <MinusIcon />
                </Button>
              </div>
              <div
                className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded bg-background/85 px-2 py-0.5 text-[10px] text-muted-foreground backdrop-blur"
                role="status"
                aria-live="polite"
              >
                Zoom {zoom} · {bbox.south.toFixed(4)}, {bbox.west.toFixed(4)} →{' '}
                {bbox.north.toFixed(4)}, {bbox.east.toFixed(4)}
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Drag to set the area. Click to mark Hero Parcel points; add at
              least three.
            </p>
          </section>

          <section className="flex min-h-0 flex-col gap-3">
            {mode === 'create' && (
              <label className="flex flex-col gap-1 text-[11px] font-medium">
                Project name
                <Input
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                  aria-label="Project name"
                  aria-invalid={!projectName.trim()}
                  className="h-8 text-xs"
                />
              </label>
            )}

            <Tabs
              value={previewMode}
              onValueChange={(value) => {
                if (value !== 'configure' && value !== 'preview') return;
                setPreviewMode(value);
                if (
                  value === 'preview' &&
                  !previewData &&
                  !previewLoading &&
                  !validationMessage
                ) {
                  void generatePreview();
                }
              }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <TabsList className="grid w-full shrink-0 grid-cols-2">
                <TabsTrigger value="configure" className="gap-2">
                  <MapIcon className="size-4" />
                  Configure
                </TabsTrigger>
                <TabsTrigger value="preview" className="gap-2">
                  <EyeIcon className="size-4" />
                  Preview
                </TabsTrigger>
              </TabsList>

              <TabsContent
                value="configure"
                className="min-h-0 flex-1 overflow-y-auto pt-2"
              >
                <Accordion
                  type="single"
                  collapsible
                  value={openSettingsSection}
                  onValueChange={setOpenSettingsSection}
                  className="overflow-hidden rounded-lg border border-border/60 bg-card/30"
                >
                  <AccordionItem value="source" className="border-border/60">
                    <AccordionTrigger className="gap-3 px-3 py-3 hover:no-underline">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span>Data source</span>
                        <span className="truncate text-[11px] font-normal text-muted-foreground">
                          {sourceSummary}
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="px-3">
                      <div className="flex flex-col gap-3 text-[11px]">
                        <label className="flex flex-col gap-1">
                          Source
                          <select
                            value={provider}
                            aria-label="Data source"
                            onChange={(event) =>
                              setProvider(
                                event.target.value as WorldDataProvider,
                              )
                            }
                            className="h-8 w-full rounded border border-border/60 bg-background px-2"
                          >
                            <option value="osm-terrarium">
                              Free OpenStreetMap + Terrarium elevation
                            </option>
                            <option value="mapbox">
                              OpenStreetMap + Mapbox Terrain-RGB
                            </option>
                            <option value="local-file">
                              Local GeoJSON / OSM file
                            </option>
                          </select>
                        </label>
                        {provider === 'mapbox' && (
                          <label className="flex flex-col gap-1">
                            Mapbox access token
                            <Input
                              type="password"
                              value={mapboxToken}
                              onChange={(event) =>
                                setMapboxToken(event.target.value)
                              }
                              placeholder="Paste access token"
                              aria-label="Mapbox access token"
                              className="h-8 text-[11px]"
                            />
                          </label>
                        )}
                        {provider === 'local-file' && (
                          <div className="flex flex-col gap-2">
                            <div className="flex gap-1.5">
                              <Input
                                value={localGeoJsonPath}
                                readOnly
                                aria-label="GeoJSON or OSM file"
                                placeholder="Choose a GeoJSON or OSM file"
                                className="h-8 min-w-0 text-[10px]"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 shrink-0 text-[10px]"
                                onClick={() => void pickFile('geo')}
                              >
                                Browse
                              </Button>
                            </div>
                            <div className="flex gap-1.5">
                              <Input
                                value={localDemJsonPath}
                                readOnly
                                aria-label="Optional elevation file"
                                placeholder="Optional DEM file"
                                className="h-8 min-w-0 text-[10px]"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 shrink-0 text-[10px]"
                                onClick={() => void pickFile('dem')}
                              >
                                Browse
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </AccordionContent>
                  </AccordionItem>

                  <AccordionItem value="models" className="border-border/60">
                    <AccordionTrigger className="gap-3 px-3 py-3 hover:no-underline">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span>Model replacements</span>
                        <span className="text-[11px] font-normal text-muted-foreground">
                          {selectedModelCount === 0
                            ? 'Starter models for all categories'
                            : `${selectedModelCount} custom ${
                                selectedModelCount === 1
                                  ? 'category'
                                  : 'categories'
                              }`}
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="px-3">
                      <div className="flex flex-col gap-2.5 pb-1">
                        {poolSelect(
                          'Houses',
                          residentialAssetId,
                          setResidentialAssetId,
                        )}
                        {poolSelect(
                          'Apartments',
                          apartmentAssetId,
                          setApartmentAssetId,
                        )}
                        {poolSelect(
                          'Commercial',
                          commercialAssetId,
                          setCommercialAssetId,
                        )}
                        {poolSelect(
                          'Trees / Foliage',
                          foliageAssetId,
                          setFoliageAssetId,
                        )}
                        {poolSelect(
                          'Vehicles',
                          vehicleAssetId,
                          setVehicleAssetId,
                        )}
                      </div>
                    </AccordionContent>
                  </AccordionItem>

                  <AccordionItem value="world" className="border-b-0">
                    <AccordionTrigger className="gap-3 px-3 py-3 hover:no-underline">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span>Grading, density & sky</span>
                        <span className="truncate text-[11px] font-normal text-muted-foreground">
                          {settingsSummary}
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="px-3">
                      <div className="flex flex-col gap-3 pb-1">
                        <label className="flex items-start gap-2 text-[11px]">
                          <input
                            type="checkbox"
                            checked={flattenHeroParcel}
                            onChange={(event) =>
                              setFlattenHeroParcel(event.target.checked)
                            }
                          />
                          <span>
                            Flatten the Hero Parcel for a building pad
                          </span>
                        </label>
                        <label className="flex items-start gap-2 text-[11px]">
                          <input
                            type="checkbox"
                            checked={synthesizeSparseLots}
                            onChange={(event) =>
                              setSynthesizeSparseLots(event.target.checked)
                            }
                          />
                          <span>Fill sparse residential streets</span>
                        </label>
                        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
                          <span className="flex justify-between">
                            <span>Foliage density</span>
                            <span>{Math.round(foliageDensity * 100)}%</span>
                          </span>
                          <Slider
                            min={0}
                            max={1}
                            step={0.05}
                            value={[foliageDensity]}
                            aria-label="Foliage density"
                            onValueChange={([value]) =>
                              setFoliageDensity(value ?? 0.55)
                            }
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
                          <span className="flex justify-between">
                            <span>Traffic & crowd density</span>
                            <span>{Math.round(trafficDensity * 100)}%</span>
                          </span>
                          <Slider
                            min={0}
                            max={1}
                            step={0.05}
                            value={[trafficDensity]}
                            aria-label="Traffic and crowd density"
                            onValueChange={([value]) =>
                              setTrafficDensity(value ?? 0.6)
                            }
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
                          <span className="flex justify-between">
                            <span>Time of day</span>
                            <span>{timeOfDay.toFixed(1)}h</span>
                          </span>
                          <Slider
                            min={0}
                            max={24}
                            step={0.5}
                            value={[timeOfDay]}
                            aria-label="Time of day"
                            onValueChange={([value]) =>
                              setTimeOfDay(value ?? 15.5)
                            }
                          />
                        </label>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </TabsContent>

              <TabsContent
                value="preview"
                className="min-h-0 flex-1 overflow-y-auto pt-2"
              >
                <div className="flex min-h-full flex-col gap-3 rounded-lg border border-border/60 bg-card/30 p-3">
                  <div>
                    <h3 className="text-sm font-medium">World preview</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      A data summary for the selected area. The map stays
                      visible while you review it.
                    </p>
                  </div>
                  {previewLoading ? (
                    <div
                      className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border/60 bg-muted/20"
                      role="status"
                    >
                      <Loader2Icon className="size-5 animate-spin text-primary" />
                      <span className="text-xs text-muted-foreground">
                        Preparing preview data…
                      </span>
                    </div>
                  ) : previewData ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          ['Roads', previewData.stats.roadCount],
                          [
                            'Building footprints',
                            previewData.stats.buildingFootprints,
                          ],
                          [
                            'Generated houses',
                            previewData.stats.residentialCount,
                          ],
                          ['Trees', previewData.stats.foliageCount],
                        ].map(([label, count]) => (
                          <div
                            key={label}
                            className="rounded-md border border-border/60 bg-background/60 p-3"
                          >
                            <p className="text-[11px] text-muted-foreground">
                              {label}
                            </p>
                            <p className="mt-1 text-lg font-semibold">
                              {count}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="rounded-md bg-muted/40 px-3 py-2 text-xs">
                        Area footprint
                        <span className="float-right font-medium">
                          {Math.round(previewData.bounds.width)} m ×{' '}
                          {Math.round(previewData.bounds.depth)} m
                        </span>
                      </div>
                      <div className="rounded-md bg-muted/40 px-3 py-2 text-xs">
                        Terrain datum
                        <span className="float-right font-medium">
                          {Math.round(previewData.datumMeters)} m
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Preview data is ready. Generate to build this world into{' '}
                        {mode === 'create' ? 'a new project' : 'the open scene'}
                        .
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-auto"
                        disabled={previewLoading || Boolean(validationMessage)}
                        onClick={() => void generatePreview()}
                      >
                        Refresh preview
                      </Button>
                    </>
                  ) : (
                    <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border/60 bg-muted/20 px-4 text-center">
                      <EyeIcon className="size-5 text-muted-foreground" />
                      <p className="text-sm font-medium">
                        {previewIsStale
                          ? 'Settings have changed'
                          : 'No preview yet'}
                      </p>
                      <p className="max-w-xs text-xs text-muted-foreground">
                        {previewIsStale
                          ? 'Refresh the preview to see counts for the current settings.'
                          : 'Preview the selected area before generating the world.'}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={previewLoading || Boolean(validationMessage)}
                        onClick={() => void generatePreview()}
                      >
                        {previewIsStale
                          ? 'Refresh preview'
                          : 'Generate preview'}
                      </Button>
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </section>
        </div>

        <DialogFooter className="items-center sm:justify-between">
          <p
            className="min-w-0 flex-1 text-xs text-muted-foreground"
            role={validationMessage ? 'alert' : 'status'}
            aria-live="polite"
          >
            {validationMessage ?? 'Area and settings are ready to generate.'}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={building}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={building || Boolean(validationMessage)}
              onClick={() => void handleBuild()}
            >
              {building ? (
                <>
                  <Loader2Icon className="size-3.5 animate-spin" />
                  {mode === 'create'
                    ? 'Creating project…'
                    : 'Generating world…'}
                </>
              ) : mode === 'create' ? (
                'Create World Project'
              ) : (
                'Generate World'
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
