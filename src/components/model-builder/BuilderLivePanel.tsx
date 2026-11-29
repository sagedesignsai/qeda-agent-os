/**
 * components/model-builder/BuilderLivePanel.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The Architect live Blender surface: connection state, viewport capture,
 * click-to-select and a compact scene tree. It is a control/preview panel, not
 * a 60 fps mirror — the addon captures on demand from Blender's main thread.
 * The panel throttles itself, slows down when the app is unfocused, and can be
 * paused entirely while modelling in Blender.
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  BoxIcon,
  CameraIcon,
  CircleDotIcon,
  EyeIcon,
  EyeOffIcon,
  Layers3Icon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  RocketIcon,
  UnplugIcon,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useBuilderLive } from '@/hooks/use-builder-live';
import type { BuilderLiveObject } from '@/lib/builder/live';
import type { BuilderReference } from '@/lib/builder/references';

export interface BuilderLivePanelProps {
  sessionId: string;
  enabled: boolean;
  references?: BuilderReference[];
  /** A Model Builder turn is streaming; slow captures instead of contending. */
  agentRunning?: boolean;
}

function objectIcon(type: string) {
  switch (type) {
    case 'CAMERA':
      return <CameraIcon className="size-3 shrink-0 text-amber-500" />;
    case 'LIGHT':
      return <CircleDotIcon className="size-3 shrink-0 text-yellow-500" />;
    case 'MESH':
      return <BoxIcon className="size-3 shrink-0 text-indigo-400" />;
    default:
      return <Layers3Icon className="size-3 shrink-0 text-muted-foreground" />;
  }
}

function hierarchy(
  objects: BuilderLiveObject[],
): Array<BuilderLiveObject & { depth: number }> {
  const byName = new Map(objects.map((object) => [object.name, object]));
  const depthOf = (object: BuilderLiveObject): number => {
    let depth = 0;
    let parent = object.parent ? byName.get(object.parent) : undefined;
    const seen = new Set<string>();
    while (parent && depth < 8 && !seen.has(parent.name)) {
      seen.add(parent.name);
      depth += 1;
      parent = parent.parent ? byName.get(parent.parent) : undefined;
    }
    return depth;
  };
  return objects
    .map((object) => ({ ...object, depth: depthOf(object) }))
    .sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      return a.name.localeCompare(b.name);
    });
}

type SceneObject = BuilderLiveObject & { depth: number };

/**
 * The scene tree only changes when the snapshot changes. Memoizing it keeps
 * the viewport's once-a-second frame update from reconciling hundreds of rows.
 */
const SceneTree = memo(function SceneTree({
  objects,
  onSelect,
}: {
  objects: SceneObject[];
  onSelect: (names: string[]) => Promise<void>;
}) {
  if (objects.length === 0) {
    return (
      <p className="p-4 text-center text-[11px] text-muted-foreground">
        The scene snapshot is empty.
      </p>
    );
  }
  return (
    <ul className="py-1">
      {objects.map((object) => (
        <li key={object.name}>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
            style={{ paddingLeft: `${12 + object.depth * 14}px` }}
            onClick={() => void onSelect([object.name])}
            title={object.materials?.join(', ') || object.type}
          >
            {object.visible === false ? (
              <EyeOffIcon className="size-3 shrink-0 text-muted-foreground/50" />
            ) : (
              <EyeIcon className="size-3 shrink-0 text-muted-foreground/50" />
            )}
            {objectIcon(object.type)}
            <span className="min-w-0 flex-1 truncate">{object.name}</span>
            <span className="shrink-0 text-[9px] uppercase text-muted-foreground/60">
              {object.type}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
});

export function BuilderLivePanel({
  sessionId,
  enabled,
  references = [],
  agentRunning = false,
}: BuilderLivePanelProps) {
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [maxSize, setMaxSize] = useState(768);
  const {
    status,
    snapshot,
    viewport,
    busy,
    launching,
    error,
    connect,
    launch,
    disconnect,
    refresh,
    pick,
    select,
    setFrame,
  } = useBuilderLive({
    sessionId,
    enabled,
    maxSize,
    paused: !autoRefresh,
    agentRunning,
  });
  const imageRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [overlayId, setOverlayId] = useState<string>('');
  const [overlayOpacity, setOverlayOpacity] = useState(45);

  // Ask Blender for roughly the pixels the panel actually shows instead of a
  // fixed 1100 px image. Resizes are debounced so dragging the window does not
  // trigger a capture per pixel.
  useEffect(() => {
    const node = frameRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    let timer: number | undefined;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const longest = Math.max(rect.width, rect.height);
        const next = Math.round(Math.min(1_024, Math.max(480, longest * dpr)));
        setMaxSize((current) => (current === next ? current : next));
      }, 250);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      if (timer) window.clearTimeout(timer);
    };
  }, [status.state]);

  const objects = useMemo(
    () => hierarchy(snapshot?.objects ?? []),
    [snapshot?.objects],
  );
  const overlay = references.find((reference) => reference.id === overlayId);

  const handleViewportClick = async (event: MouseEvent<HTMLImageElement>) => {
    const image = imageRef.current;
    if (!image) return;
    const rect = image.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const result = await pick(x, y);
    if (result?.object?.name) {
      await select([result.object.name]);
    }
  };

  if (status.state !== 'connected') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="rounded-full border border-border/60 bg-secondary/40 p-4">
          <UnplugIcon className="size-6 text-muted-foreground" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {status.state === 'connecting'
              ? 'Connecting to Blender…'
              : launching
                ? 'Starting Blender…'
                : 'Live Blender is not connected'}
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Launch Blender below, or open it yourself with the{' '}
            <strong>MCP for Blender</strong> add-on enabled. The add-on starts
            its server when Blender opens. Architect mode needs the live session
            for viewport, camera matching and audit.
          </p>
        </div>
        {error && (
          <p className="max-w-md rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <Badge variant="outline" className="font-mono text-[10px]">
            {status.host}:{status.port}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => void launch()}
            disabled={launching || status.state === 'connecting'}
          >
            {launching ? (
              <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <RocketIcon className="mr-1.5 size-3.5" />
            )}
            {launching ? 'Starting Blender…' : 'Launch Blender'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => void connect()}
            disabled={launching || status.state === 'connecting'}
          >
            {status.state === 'connecting' ? (
              <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <RefreshCwIcon className="mr-1.5 size-3.5" />
            )}
            Connect
          </Button>
        </div>
        <p className="max-w-sm text-[10px] leading-relaxed text-muted-foreground/70">
          Already have Blender open? Use Connect. If its MCP server is off,
          start it from the add-on's N-panel.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/40 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1 text-emerald-500">
            <CircleDotIcon className="size-3 fill-current" />
            Live
          </span>
          {!autoRefresh && (
            <span className="text-amber-500" title="Background updates paused">
              Paused
            </span>
          )}
          <span className="truncate font-medium text-foreground">
            {snapshot?.sceneName ?? status.sceneName ?? 'Blender scene'}
          </span>
          {status.blenderVersion && (
            <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
              {status.blenderVersion}
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {busy && (
            <Loader2Icon className="size-3 animate-spin text-muted-foreground" />
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 text-muted-foreground"
            onClick={() => setAutoRefresh((value) => !value)}
            title={
              autoRefresh
                ? 'Pause live updates (stops viewport captures)'
                : 'Resume live updates'
            }
          >
            {autoRefresh ? (
              <PauseIcon className="size-3" />
            ) : (
              <PlayIcon className="size-3" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6"
            onClick={() => void refresh()}
            title="Refresh capture"
          >
            <RefreshCwIcon className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 text-muted-foreground"
            onClick={() => void disconnect()}
            title="Disconnect"
          >
            <UnplugIcon className="size-3" />
          </Button>
        </div>
      </div>

      <div
        ref={frameRef}
        className="relative min-h-[220px] flex-1 overflow-hidden bg-[#1b1b1f]"
      >
        {viewport?.url ? (
          <img
            ref={imageRef}
            src={viewport.url}
            alt="Live Blender viewport"
            className="h-full w-full cursor-crosshair object-contain"
            onClick={(event) => void handleViewportClick(event)}
            draggable={false}
            decoding="async"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
            {error ?? 'Waiting for the first viewport capture…'}
          </div>
        )}
        {overlay && viewport?.url && (
          <img
            src={overlay.url}
            alt={`${overlay.name} reference overlay`}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            style={{ opacity: overlayOpacity / 100 }}
            draggable={false}
          />
        )}
        {error && viewport?.url && (
          <div className="absolute bottom-2 left-2 right-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-500">
            {error}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-y border-border/40 px-3 py-1.5 text-[10px] text-muted-foreground">
        <span>
          {snapshot ? `${snapshot.objectCount} objects` : '—'}
          {snapshot?.truncated ? ' · list truncated' : ''}
        </span>
        {snapshot && (
          <div className="flex items-center gap-1">
            <span className="font-mono">f {snapshot.frameCurrent}</span>
            <span className="text-border">/</span>
            <span className="font-mono">
              {snapshot.frameStart}–{snapshot.frameEnd}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-5"
              onClick={() =>
                void setFrame(
                  Math.max(snapshot.frameStart, snapshot.frameCurrent - 1),
                )
              }
              title="Previous frame"
            >
              −
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-5"
              onClick={() =>
                void setFrame(
                  Math.min(snapshot.frameEnd, snapshot.frameCurrent + 1),
                )
              }
              title="Next frame"
            >
              +
            </Button>
          </div>
        )}
      </div>

      {references.length > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border/40 px-3 py-1.5 text-[10px] text-muted-foreground">
          <span className="shrink-0">Overlay</span>
          <select
            value={overlayId}
            onChange={(event) => setOverlayId(event.target.value)}
            className="h-6 min-w-0 flex-1 rounded border border-border/60 bg-background px-1 text-[10px] text-foreground"
          >
            <option value="">None</option>
            {references.map((reference) => (
              <option key={reference.id} value={reference.id}>
                {reference.name}
              </option>
            ))}
          </select>
          <input
            type="range"
            min={5}
            max={100}
            value={overlayOpacity}
            disabled={!overlayId}
            onChange={(event) => setOverlayOpacity(Number(event.target.value))}
            className="h-1 w-20 accent-primary"
            title="Reference opacity"
          />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <SceneTree objects={objects} onSelect={select} />
      </div>
    </div>
  );
}
