import { useCallback, useEffect, useRef } from 'react';
import {
  BoxSelectIcon,
  Loader2Icon,
  MapPinIcon,
  MinusIcon,
  PentagonIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  GeoBBox,
  GeoPoint,
} from '@/lib/motion/worldbuilder/types';

const TILE_SIZE = 256;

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

interface MotionWorldbuilderMapPanelProps {
  center: GeoPoint;
  zoom: number;
  bbox: GeoBBox;
  heroParcel: GeoPoint[];
  searchQuery: string;
  searching: boolean;
  searchResults: Array<{ label: string; lat: number; lon: number }>;
  
  onCenterChange: (center: GeoPoint) => void;
  onZoomChange: (zoom: number) => void;
  onBboxChange: (bbox: GeoBBox) => void;
  onHeroParcelChange: (parcel: GeoPoint[]) => void;
  onSearchQueryChange: (query: string) => void;
  onSearch: () => void;
  onSelectSearchResult: (item: { lat: number; lon: number }) => void;
}

export function MotionWorldbuilderMapPanel({
  center,
  zoom,
  bbox,
  heroParcel,
  searchQuery,
  searching,
  searchResults,
  onCenterChange,
  onZoomChange,
  onBboxChange,
  onHeroParcelChange,
  onSearchQueryChange,
  onSearch,
  onSelectSearchResult,
}: MotionWorldbuilderMapPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tileImagesRef = useRef(new Map<string, HTMLImageElement | 'loading' | 'error'>());
  const dragRef = useRef<{
    active: boolean;
    tool: 'pan' | 'bbox' | 'hero';
    startX: number;
    startY: number;
    startCenter: GeoPoint;
    startGeo: GeoPoint;
  } | null>(null);
  const drawToolRef = useRef<'pan' | 'bbox' | 'hero'>('bbox');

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
            void window.electron.ipc
              .invoke<string | null>('motion:worldbuilder-tile', { z: zoom, x: wrappedX, y: ty })
              .then((dataUrl) => {
                if (!dataUrl) {
                  tileImagesRef.current.set(key, 'error');
                  return;
                }
                const img = new Image();
                img.onload = () => {
                  tileImagesRef.current.set(key, img);
                  drawMap();
                };
                img.src = dataUrl;
              })
              .catch(() => {
                tileImagesRef.current.set(key, 'error');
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

  useEffect(() => {
    const id = requestAnimationFrame(drawMap);
    return () => cancelAnimationFrame(id);
  }, [drawMap]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSearch();
            }}
            placeholder="Search city, address, or stadium..."
            className="h-8 pl-7 text-xs"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          disabled={searching}
          onClick={onSearch}
        >
          {searching ? 'Searching…' : 'Search'}
        </Button>
      </div>

      {searchResults.length > 0 && (
        <div className="max-h-28 overflow-y-auto rounded-md border border-border/60 bg-card p-1 text-[11px]">
          {searchResults.map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onSelectSearchResult(r)}
              className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-accent"
            >
              <MapPinIcon className="size-3 shrink-0 text-primary" />
              <span className="truncate">{r.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={drawToolRef.current === 'pan' ? 'secondary' : 'outline'}
            className="h-7 gap-1 px-2 text-[11px]"
            onClick={() => drawToolRef.current = 'pan'}
          >
            Pan
          </Button>
          <Button
            type="button"
            size="sm"
            variant={drawToolRef.current === 'bbox' ? 'secondary' : 'outline'}
            className="h-7 gap-1 px-2 text-[11px]"
            onClick={() => drawToolRef.current = 'bbox'}
          >
            <BoxSelectIcon className="size-3" />
            Area Box
          </Button>
          <Button
            type="button"
            size="sm"
            variant={drawToolRef.current === 'hero' ? 'secondary' : 'outline'}
            className="h-7 gap-1 px-2 text-[11px]"
            onClick={() => drawToolRef.current = 'hero'}
          >
            <PentagonIcon className="size-3 text-amber-500" />
            Hero Parcel ({heroParcel.length})
          </Button>
        </div>
        {heroParcel.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
            onClick={() => onHeroParcelChange([])}
          >
            <Trash2Icon className="size-3" />
            Clear parcel
          </Button>
        )}
      </div>

      <div className="relative overflow-hidden rounded-lg border border-border/60 bg-muted/20">
        <canvas
          ref={canvasRef}
          width={520}
          height={340}
          className="block w-full cursor-crosshair select-none"
          onWheel={(e) => {
            e.preventDefault();
            onZoomChange(Math.max(12, Math.min(18, zoom + (e.deltaY < 0 ? 1 : -1))));
          }}
          onPointerDown={(e) => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
            const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
            const geo = screenToGeo(sx, sy, canvas.width, canvas.height);

            if (drawToolRef.current === 'hero') {
              onHeroParcelChange([...heroParcel, geo]);
              return;
            }
            dragRef.current = {
              active: true,
              tool: drawToolRef.current,
              startX: sx,
              startY: sy,
              startCenter: center,
              startGeo: geo,
            };
          }}
          onPointerMove={(e) => {
            const drag = dragRef.current;
            const canvas = canvasRef.current;
            if (!drag?.active || !canvas) return;
            const rect = canvas.getBoundingClientRect();
            const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
            const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;

            if (drag.tool === 'pan') {
              const dx = sx - drag.startX;
              const dy = sy - drag.startY;
              const wx = lonToWorldX(drag.startCenter.lon, zoom) - dx;
              const wy = latToWorldY(drag.startCenter.lat, zoom) - dy;
              onCenterChange({
                lon: worldXToLon(wx, zoom),
                lat: worldYToLat(wy, zoom),
              });
            } else if (drag.tool === 'bbox') {
              const geo = screenToGeo(sx, sy, canvas.width, canvas.height);
              onBboxChange({
                south: Math.min(drag.startGeo.lat, geo.lat),
                north: Math.max(drag.startGeo.lat, geo.lat),
                west: Math.min(drag.startGeo.lon, geo.lon),
                east: Math.max(drag.startGeo.lon, geo.lon),
              });
            }
          }}
          onPointerUp={() => {
            if (dragRef.current) dragRef.current.active = false;
          }}
          onPointerLeave={() => {
            if (dragRef.current) dragRef.current.active = false;
          }}
        />
        <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-background/85 px-2 py-0.5 text-[10px] text-muted-foreground backdrop-blur">
          Zoom {zoom} · {bbox.south.toFixed(4)}, {bbox.west.toFixed(4)} → {bbox.north.toFixed(4)}, {bbox.east.toFixed(4)}
        </div>
      </div>
    </div>
  );
}
