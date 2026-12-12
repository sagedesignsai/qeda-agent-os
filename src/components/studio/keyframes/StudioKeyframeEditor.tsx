/**
 * components/studio/keyframes/StudioKeyframeEditor.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Dedicated keyframe workspace for the Studio timeline.
 *
 * The timeline canvas shows keyframes as small diamonds squeezed onto a clip;
 * that is fine for seeing that animation exists, not for authoring it. This
 * view gives the selected clip the same shape the Motion system uses:
 *
 *   - one property row per animatable channel (transform, speed, and every
 *     clip-attached effect's intensity),
 *   - a value curve per row, so easing is visible rather than guessed,
 *   - draggable keys (horizontal = time, vertical = value) with snapping to
 *     the playhead and sibling keys,
 *   - a selected-key panel with time, value and a full easing editor
 *     (named curves plus a draggable custom cubic-bezier).
 *
 * Every edit goes through `timelineStore`, so undo, persistence and the
 * canvas view all stay on the same path.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  KeyRoundIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SkipBackIcon,
  Trash2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  timelineStore,
  useSelectedClip,
} from '@/hooks/use-timeline-store';
import {
  effectIntensityProperty,
  easeAt,
  evaluateKeyframesAt,
} from '@/lib/studio/keyframes';
import {
  keyframeUiInfoFor,
  keyframeUiPropertiesForClip,
  staticValueForProperty,
} from '@/lib/studio/timeline/keyframes-ui';
import { getStudioEffectDefinition } from '@/lib/studio/effects/catalog';
import {
  STUDIO_EASING_PRESETS,
  cubicBezierString,
  easingLabel,
  isCubicBezier,
  parseCubicBezier,
} from '@/lib/studio/easing';
import type {
  ClipEffect,
  StudioAnimationEasing,
  StudioKeyframe,
  TimelineClip,
  TimelineTrack,
} from '@/lib/studio/types';
import { cn } from '@/lib/utils';

const ROW_HEIGHT = 34;
const RULER_HEIGHT = 26;
const CURVE_SAMPLES = 56;
const SNAP_PX = 6;

interface EditorRow {
  property: string;
  label: string;
  color: string;
  min: number;
  max: number;
  step: number;
  /** Value used when a row has no keyframes yet. */
  fallback: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function humanize(value: string): string {
  return value
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const centis = Math.floor((clamped % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function decimalsFor(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const text = String(step);
  if (text.includes('e-')) return Number(text.split('e-')[1]);
  const [, fraction] = text.split('.');
  return fraction ? fraction.length : 0;
}

function formatValue(value: number, step: number): string {
  return String(Number(value.toFixed(decimalsFor(step))));
}

/**
 * One row per animatable channel.
 *
 * Track properties come from the shared canvas metadata; effect intensity rows
 * are added per attached effect so the workspace can animate every effect the
 * timeline already draws markers for. Unknown future properties are surfaced
 * instead of hidden, so a new property never becomes uneditable here.
 */
function buildRows(track: TimelineTrack, clip: TimelineClip): EditorRow[] {
  const rows: EditorRow[] = [];
  const seen = new Set<string>();

  for (const property of keyframeUiPropertiesForClip(track, clip)) {
    const info = keyframeUiInfoFor(property);
    if (!info) continue;
    seen.add(property);
    rows.push({
      property,
      label: info.label,
      color: info.color,
      min: info.min,
      max: info.max,
      step: info.step,
      fallback: staticValueForProperty(clip, property),
    });
  }

  const effects = (clip.payload?.effects ?? []) as ClipEffect[];
  for (const effect of effects) {
    const property = effectIntensityProperty(effect.id);
    const definition = getStudioEffectDefinition(effect.type);
    rows.push({
      property,
      label: `${definition?.label ?? humanize(effect.type)} · Intensity`,
      color: definition?.accent ?? '#6366f1',
      min: 0,
      max: 1,
      step: 0.02,
      fallback: effect.intensity ?? 0.6,
    });
    seen.add(property);
  }

  for (const keyframe of clip.payload?.keyframes ?? []) {
    if (seen.has(keyframe.property)) continue;
    seen.add(keyframe.property);
    rows.push({
      property: keyframe.property,
      label: humanize(keyframe.property),
      color: '#94a3b8',
      min: Math.min(-1000, keyframe.value - 100),
      max: Math.max(1000, keyframe.value + 100),
      step: 1,
      fallback: keyframe.value,
    });
  }

  return rows;
}

/**
 * Vertical bounds for a row: tight around its keys so small motion is legible,
 * falling back to the property's declared range for an empty row.
 */
function boundsForRow(
  row: EditorRow,
  keyframes: readonly StudioKeyframe[],
): { min: number; max: number } {
  if (keyframes.length === 0) return { min: row.min, max: row.max };
  let min = Math.min(...keyframes.map((keyframe) => keyframe.value));
  let max = Math.max(...keyframes.map((keyframe) => keyframe.value));
  if (max - min < 1e-9) {
    const pad = Math.max(Math.abs(max) * 0.1, 0.5);
    min -= pad;
    max += pad;
    return { min, max };
  }
  const pad = (max - min) * 0.18;
  return { min: min - pad, max: max + pad };
}

/** Percent Y (8..92) for a value, so the curve never touches the lane edge. */
function valueToPercentY(
  value: number,
  bounds: { min: number; max: number },
): number {
  const span = bounds.max - bounds.min || 1;
  const ratio = clamp((value - bounds.min) / span, 0, 1);
  return 92 - ratio * 84;
}

export function StudioKeyframeEditor({
  isPlaying,
  onSeek,
  onTogglePlay,
}: {
  isPlaying: boolean;
  onSeek: (ms: number) => void;
  onTogglePlay: () => void;
}) {
  const selected = useSelectedClip();
  const clip = selected?.clip ?? null;
  const track = selected?.track ?? null;

  const [playheadMs, setPlayheadMs] = useState(
    () => timelineStore.getState().currentTimeMs,
  );
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(
    null,
  );
  const [zoom, setZoom] = useState(1);
  const laneRef = useRef<HTMLDivElement | null>(null);
  const curveRef = useRef<SVGSVGElement | null>(null);

  // Follow the playhead without re-rendering the editor on every frame.
  useEffect(() => {
    let last = -1;
    return timelineStore.subscribeTime((ms) => {
      if (Math.abs(ms - last) < 16) return;
      last = ms;
      setPlayheadMs(ms);
    });
  }, []);

  useEffect(() => {
    setSelectedKeyframeId(null);
  }, [clip?.id]);

  const rows = useMemo(
    () => (clip && track ? buildRows(track, clip) : []),
    [clip, track],
  );

  const durationMs = Math.max(1, clip?.durationMs ?? 1);
  const keyframes = useMemo(
    () => clip?.payload?.keyframes ?? [],
    [clip],
  );

  const keyframesByProperty = useMemo(() => {
    const map = new Map<string, StudioKeyframe[]>();
    for (const keyframe of keyframes) {
      const list = map.get(keyframe.property);
      if (list) list.push(keyframe);
      else map.set(keyframe.property, [keyframe]);
    }
    return map;
  }, [keyframes]);

  const orderedKeyframes = useMemo(
    () => [...keyframes].sort((a, b) => a.timeMs - b.timeMs),
    [keyframes],
  );

  const selectedKeyframe =
    orderedKeyframes.find((keyframe) => keyframe.id === selectedKeyframeId) ??
    null;
  const selectedRow = selectedKeyframe
    ? rows.find((row) => row.property === selectedKeyframe.property) ?? null
    : null;

  const localPlayheadMs = clip
    ? clamp(playheadMs - clip.startMs, 0, durationMs)
    : 0;

  const valueAt = (row: EditorRow, localTimeMs: number): number => {
    const evaluated = evaluateKeyframesAt(keyframes, localTimeMs, row.property);
    return evaluated !== undefined ? evaluated : row.fallback;
  };

  const seekToLocal = (localMs: number) => {
    if (!clip) return;
    onSeek(clip.startMs + clamp(localMs, 0, durationMs));
  };

  /** Pointer X → clip-local time, using the lanes' rendered width. */
  const clientXToLocalMs = (clientX: number): number => {
    const element = laneRef.current;
    if (!element) return localPlayheadMs;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return localPlayheadMs;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * durationMs;
  };

  const laneWidthPx = (): number => {
    const rect = laneRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? rect.width : 1;
  };

  const addKeyframeAt = (row: EditorRow, localMs: number) => {
    if (!clip) return;
    const timeMs = clamp(localMs, 0, durationMs);
    const existing = keyframes.find(
      (keyframe) =>
        keyframe.property === row.property &&
        Math.abs(keyframe.timeMs - timeMs) < 1,
    );
    if (existing) {
      setSelectedKeyframeId(existing.id);
      seekToLocal(existing.timeMs);
      return;
    }
    timelineStore.addClipKeyframe(
      clip.id,
      row.property,
      timeMs,
      valueAt(row, timeMs),
    );
    const refreshed =
      timelineStore
        .getState()
        .tracks.flatMap((candidate) => candidate.clips)
        .find((candidate) => candidate.id === clip.id)?.payload?.keyframes ?? [];
    const created = refreshed.find(
      (keyframe) =>
        keyframe.property === row.property &&
        Math.abs(keyframe.timeMs - timeMs) < 1,
    );
    if (created) setSelectedKeyframeId(created.id);
    seekToLocal(timeMs);
  };

  const removeKeyframe = (keyframeId: string) => {
    if (!clip) return;
    timelineStore.removeClipKeyframe(clip.id, keyframeId);
    if (selectedKeyframeId === keyframeId) setSelectedKeyframeId(null);
  };

  const clearProperty = (property: string) => {
    if (!clip) return;
    const doomed = keyframes.filter((keyframe) => keyframe.property === property);
    if (doomed.length === 0) return;
    timelineStore.beginUndoTransaction();
    for (const keyframe of doomed) {
      timelineStore.removeClipKeyframe(clip.id, keyframe.id);
    }
    timelineStore.endUndoTransaction();
    if (selectedKeyframe?.property === property) setSelectedKeyframeId(null);
  };

  const setKeyframeEasing = (easing: StudioAnimationEasing) => {
    if (!clip || !selectedKeyframeId) return;
    timelineStore.updateClipKeyframeEasing(clip.id, selectedKeyframeId, easing);
  };

  const jumpToKeyframe = (direction: -1 | 1) => {
    const anchor = selectedKeyframe?.timeMs ?? localPlayheadMs;
    const target =
      direction > 0
        ? orderedKeyframes.find((keyframe) => keyframe.timeMs > anchor + 0.5)
        : [...orderedKeyframes]
            .reverse()
            .find((keyframe) => keyframe.timeMs < anchor - 0.5);
    if (!target) return;
    setSelectedKeyframeId(target.id);
    seekToLocal(target.timeMs);
  };

  /** Copy the selected key's value/easing to the playhead. */
  const duplicateSelectedKeyframe = () => {
    if (!clip || !selectedKeyframe) return;
    const target = localPlayheadMs;
    const existing = keyframes.find(
      (keyframe) =>
        keyframe.property === selectedKeyframe.property &&
        Math.abs(keyframe.timeMs - target) < 1,
    );
    if (existing) {
      setSelectedKeyframeId(existing.id);
      return;
    }
    timelineStore.addClipKeyframe(
      clip.id,
      selectedKeyframe.property,
      target,
      selectedKeyframe.value,
      selectedKeyframe.easing,
    );
    const refreshed =
      timelineStore
        .getState()
        .tracks.flatMap((candidate) => candidate.clips)
        .find((candidate) => candidate.id === clip.id)?.payload?.keyframes ?? [];
    const created = refreshed.find(
      (keyframe) =>
        keyframe.property === selectedKeyframe.property &&
        Math.abs(keyframe.timeMs - target) < 1,
    );
    if (created) setSelectedKeyframeId(created.id);
  };

  const handleRulerPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    event.preventDefault();
    seekToLocal(clientXToLocalMs(event.clientX));
    const move = (moveEvent: PointerEvent) => {
      seekToLocal(clientXToLocalMs(moveEvent.clientX));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const handleKeyframePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    keyframe: StudioKeyframe,
    row: EditorRow,
  ) => {
    if (!clip) return;
    event.preventDefault();
    event.stopPropagation();
    setSelectedKeyframeId(keyframe.id);
    seekToLocal(keyframe.timeMs);

    const bounds = boundsForRow(row, keyframesByProperty.get(row.property) ?? []);
    const rowElement = event.currentTarget.parentElement;
    const rowRect = rowElement?.getBoundingClientRect();
    const snapMs = (SNAP_PX / laneWidthPx()) * durationMs;
    const siblings = (keyframesByProperty.get(row.property) ?? [])
      .filter((candidate) => candidate.id !== keyframe.id)
      .map((candidate) => candidate.timeMs);

    timelineStore.beginUndoTransaction();

    const move = (moveEvent: PointerEvent) => {
      let timeMs = clientXToLocalMs(moveEvent.clientX);
      const targets = [0, durationMs, localPlayheadMs, ...siblings];
      let snapped = timeMs;
      let best = snapMs;
      for (const target of targets) {
        const distance = Math.abs(target - timeMs);
        if (distance <= best) {
          best = distance;
          snapped = target;
        }
      }
      timeMs = clamp(snapped, 0, durationMs);
      timelineStore.updateClipKeyframeTime(clip.id, keyframe.id, timeMs);

      if (rowRect && rowRect.height > 0) {
        const ratio = clamp(
          1 - (moveEvent.clientY - rowRect.top) / rowRect.height,
          0,
          1,
        );
        const value = bounds.min + ratio * (bounds.max - bounds.min);
        timelineStore.updateClipKeyframeValue(clip.id, keyframe.id, value);
      }
    };

    const up = () => {
      timelineStore.endUndoTransaction();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const beginCurveHandleDrag = (
    event: ReactPointerEvent<SVGCircleElement>,
    handle: 'first' | 'second',
    easing: StudioAnimationEasing,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const svg = curveRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const handles = parseCubicBezier(easing);
    timelineStore.beginUndoTransaction();

    const move = (moveEvent: PointerEvent) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = clamp((moveEvent.clientX - rect.left) / rect.width, 0, 1);
      const y = 1 - (moveEvent.clientY - rect.top) / rect.height;
      const next: [number, number, number, number] = [
        handles[0],
        handles[1],
        handles[2],
        handles[3],
      ];
      if (handle === 'first') {
        next[0] = x;
        next[1] = y;
      } else {
        next[2] = x;
        next[3] = y;
      }
      setKeyframeEasing(cubicBezierString(next));
    };
    const up = () => {
      timelineStore.endUndoTransaction();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  if (!clip || !track) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-2 bg-background px-6 text-center">
        <div className="flex size-9 items-center justify-center rounded-lg border border-border/60 bg-muted/30 text-muted-foreground">
          <KeyRoundIcon className="size-4" />
        </div>
        <p className="text-xs font-medium text-foreground">
          Select a clip to edit its keyframes
        </p>
        <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
          Switch back to the Timeline view, click a clip, then return here to
          shape its animation curves and easing.
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-2 bg-background px-6 text-center">
        <p className="text-xs font-medium text-foreground">
          This clip has nothing to animate
        </p>
        <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
          {track.name} clips do not expose keyframeable properties.
        </p>
      </div>
    );
  }

  const tickStepMs = ((): number => {
    const visibleMs = durationMs / zoom;
    if (visibleMs <= 1500) return 100;
    if (visibleMs <= 4000) return 250;
    if (visibleMs <= 10000) return 500;
    if (visibleMs <= 30000) return 1000;
    return 5000;
  })();
  const ticks: number[] = [];
  for (let t = 0; t <= durationMs + 0.5; t += tickStepMs) ticks.push(t);

  const activeEasing = selectedKeyframe?.easing ?? 'linear';
  const customHandles = parseCubicBezier(activeEasing);
  const showCustomCurve = isCubicBezier(activeEasing);

  const curvePath = (easing: StudioAnimationEasing): string => {
    const points: string[] = [];
    for (let index = 0; index <= 32; index += 1) {
      const t = index / 32;
      const eased = easeAt(easing, t);
      points.push(`${(t * 100).toFixed(2)},${(100 - eased * 100).toFixed(2)}`);
    }
    return `M ${points.join(' L ')}`;
  };

  const playheadLeft = `${(localPlayheadMs / durationMs) * 100}%`;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
      {/* ── Header: clip context + transport ─────────────────────────────── */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/50 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <KeyRoundIcon className="size-3.5 shrink-0 text-primary" />
          <span className="truncate text-xs font-semibold text-foreground">
            {clip.name}
          </span>
          <span className="shrink-0 rounded bg-muted/60 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
            {track.name}
          </span>
          <span className="shrink-0 text-[10px] text-muted-foreground">
            {keyframes.length} {keyframes.length === 1 ? 'key' : 'keys'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Jump to clip start"
            title="Jump to clip start"
            onClick={() => {
              setSelectedKeyframeId(null);
              seekToLocal(0);
            }}
          >
            <SkipBackIcon className="size-3" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Previous keyframe"
            title="Previous keyframe"
            disabled={orderedKeyframes.length === 0}
            onClick={() => jumpToKeyframe(-1)}
          >
            <ChevronLeftIcon className="size-3" />
          </Button>
          <Button
            type="button"
            variant="default"
            size="icon"
            className="size-6 rounded-full"
            aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
            onClick={onTogglePlay}
          >
            {isPlaying ? (
              <PauseIcon className="size-2.5 fill-current" />
            ) : (
              <PlayIcon className="ml-0.5 size-2.5 fill-current" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Next keyframe"
            title="Next keyframe"
            disabled={orderedKeyframes.length === 0}
            onClick={() => jumpToKeyframe(1)}
          >
            <ChevronRightIcon className="size-3" />
          </Button>
          <span className="ml-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            {formatClock(localPlayheadMs)} / {formatClock(durationMs)}
          </span>
          <div className="mx-1 h-3 w-px bg-border/40" />
          <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
            Zoom
            <input
              type="range"
              aria-label="Keyframe zoom"
              min={1}
              max={6}
              step={0.25}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="h-1 w-20 accent-primary"
            />
          </label>
        </div>
      </div>

      {/* ── Body: property rows | curve lanes | selected-key editor ──────── */}
      <div className="flex min-h-0 flex-1">
        <div className="w-52 shrink-0 overflow-y-auto border-r border-border/50">
          <div className="sticky top-0 z-10 flex h-[26px] items-center border-b border-border/50 bg-background px-2 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
            Properties
          </div>
          {rows.map((row) => {
            const count = keyframesByProperty.get(row.property)?.length ?? 0;
            const isSelectedRow = selectedRow?.property === row.property;
            return (
              <div
                key={row.property}
                style={{ height: ROW_HEIGHT }}
                className={cn(
                  'group flex items-center gap-1.5 border-b border-border/30 px-2',
                  isSelectedRow && 'bg-primary/5',
                )}
              >
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span
                  className="min-w-0 flex-1 truncate text-[11px] text-foreground/80"
                  title={row.label}
                >
                  {row.label}
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {formatValue(valueAt(row, localPlayheadMs), row.step)}
                </span>
                {count > 0 && (
                  <span className="shrink-0 rounded bg-muted px-1 text-[9px] font-mono text-muted-foreground">
                    {count}
                  </span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5 shrink-0"
                  aria-label={`Add ${row.label} keyframe`}
                  title="Add keyframe at playhead"
                  onClick={() => addKeyframeAt(row, localPlayheadMs)}
                >
                  <PlusIcon className="size-3" />
                </Button>
                {count > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-5 shrink-0 text-muted-foreground hover:text-rose-400"
                    aria-label={`Clear ${row.label} keyframes`}
                    title="Clear this property's keyframes"
                    onClick={() => clearProperty(row.property)}
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>

        <div className="min-w-0 flex-1 overflow-auto">
          <div
            ref={laneRef}
            style={{ width: `${zoom * 100}%`, minWidth: '100%' }}
            className="relative"
          >
            {/* Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="sticky top-0 z-10 h-[26px] cursor-ew-resize border-b border-border/50 bg-background/95"
            >
              {ticks.map((tick) => (
                <div
                  key={tick}
                  style={{ left: `${(tick / durationMs) * 100}%` }}
                  className="absolute top-0 flex h-full -translate-x-1/2 flex-col items-center justify-end"
                >
                  <span className="font-mono text-[9px] text-muted-foreground">
                    {(tick / 1000).toFixed(tick % 1000 === 0 ? 0 : 1)}s
                  </span>
                  <div className="h-1.5 w-px bg-border" />
                </div>
              ))}
            </div>

            {/* Property lanes */}
            {rows.map((row) => {
              const rowKeyframes = keyframesByProperty.get(row.property) ?? [];
              const bounds = boundsForRow(row, rowKeyframes);
              const points: string[] = [];
              for (let index = 0; index <= CURVE_SAMPLES; index += 1) {
                const t = (index / CURVE_SAMPLES) * durationMs;
                const value = valueAt(row, t);
                points.push(
                  `${((index / CURVE_SAMPLES) * 100).toFixed(2)},${valueToPercentY(
                    value,
                    bounds,
                  ).toFixed(2)}`,
                );
              }

              return (
                <div
                  key={row.property}
                  data-testid={`keyframe-lane-${row.property}`}
                  style={{ height: ROW_HEIGHT }}
                  onDoubleClick={(event) =>
                    addKeyframeAt(row, clientXToLocalMs(event.clientX))
                  }
                  className={cn(
                    'relative border-b border-border/30 hover:bg-muted/10',
                    selectedRow?.property === row.property && 'bg-primary/5',
                  )}
                >
                  <svg
                    aria-hidden
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <path
                      d={`M ${points.join(' L ')}`}
                      fill="none"
                      stroke={row.color}
                      strokeWidth={1.4}
                      vectorEffect="non-scaling-stroke"
                      opacity={rowKeyframes.length > 0 ? 0.85 : 0.25}
                    />
                  </svg>

                  {rowKeyframes.map((keyframe) => {
                    const isSelected = keyframe.id === selectedKeyframeId;
                    return (
                      <button
                        key={keyframe.id}
                        type="button"
                        aria-label={`${row.label} keyframe at ${(keyframe.timeMs / 1000).toFixed(2)}s`}
                        title={`${row.label}: ${formatValue(keyframe.value, row.step)} @ ${(keyframe.timeMs / 1000).toFixed(2)}s`}
                        onPointerDown={(event) =>
                          handleKeyframePointerDown(event, keyframe, row)
                        }
                        onDoubleClick={(event) => event.stopPropagation()}
                        style={{
                          left: `${(keyframe.timeMs / durationMs) * 100}%`,
                          top: `${valueToPercentY(keyframe.value, bounds)}%`,
                          backgroundColor: isSelected ? '#ffffff' : row.color,
                          borderColor: row.color,
                        }}
                        className={cn(
                          'absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border shadow-sm transition-transform',
                          isSelected
                            ? 'scale-125 ring-2 ring-primary/70'
                            : 'hover:scale-110',
                        )}
                      />
                    );
                  })}
                </div>
              );
            })}

            {/* Playhead */}
            <div
              aria-hidden
              style={{ left: playheadLeft }}
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-rose-500"
            >
              <div className="size-2 -translate-x-[3.5px] rounded-b-sm bg-rose-500" />
            </div>
          </div>
        </div>

        {/* Selected-key + easing editor */}
        <div className="w-72 shrink-0 overflow-y-auto border-l border-border/50 p-2.5">
          {!selectedKeyframe || !selectedRow ? (
            <div className="space-y-2 text-[11px] leading-relaxed text-muted-foreground">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <KeyRoundIcon className="size-3 text-primary" />
                Easing editor
              </div>
              <p>
                Select a keyframe to edit its time, value and easing curve.
                Double-click a lane to add a key there, or drag a key to retime
                and re-value it.
              </p>
              <p className="text-[10px] text-muted-foreground/70">
                Curves apply to the segment that starts at the selected key.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: selectedRow.color }}
                  />
                  <span className="truncate">{selectedRow.label}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 text-muted-foreground hover:text-foreground"
                  aria-label="Duplicate keyframe at playhead"
                  title="Duplicate at the playhead"
                  onClick={duplicateSelectedKeyframe}
                >
                  <CopyIcon className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 text-muted-foreground hover:text-rose-400"
                  aria-label="Delete keyframe"
                  title="Delete keyframe"
                  onClick={() => removeKeyframe(selectedKeyframe.id)}
                >
                  <Trash2Icon className="size-3" />
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Time (s)
                  </span>
                  <input
                    type="number"
                    aria-label="Keyframe time in seconds"
                    min={0}
                    max={durationMs / 1000}
                    step={0.01}
                    value={Number((selectedKeyframe.timeMs / 1000).toFixed(3))}
                    onChange={(event) => {
                      const seconds = Number(event.target.value);
                      if (!Number.isFinite(seconds)) return;
                      timelineStore.updateClipKeyframeTime(
                        clip.id,
                        selectedKeyframe.id,
                        clamp(seconds * 1000, 0, durationMs),
                      );
                    }}
                    className="h-7 w-full rounded-md border border-input bg-muted/20 px-1.5 text-[11px] tabular-nums text-foreground outline-none focus:border-ring"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Value
                  </span>
                  <input
                    type="number"
                    aria-label="Keyframe value"
                    step={selectedRow.step}
                    value={Number(
                      selectedKeyframe.value.toFixed(
                        decimalsFor(selectedRow.step),
                      ),
                    )}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (!Number.isFinite(value)) return;
                      timelineStore.updateClipKeyframeValue(
                        clip.id,
                        selectedKeyframe.id,
                        value,
                      );
                    }}
                    className="h-7 w-full rounded-md border border-input bg-muted/20 px-1.5 text-[11px] tabular-nums text-foreground outline-none focus:border-ring"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Segment easing
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {easingLabel(activeEasing)}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Easing presets"
                  className="grid grid-cols-2 gap-1"
                >
                  {STUDIO_EASING_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={activeEasing === preset.value}
                      onClick={() => setKeyframeEasing(preset.value)}
                      className={cn(
                        'h-6 truncate rounded border px-1.5 text-[10px] transition-colors',
                        activeEasing === preset.value
                          ? 'border-primary/70 bg-primary/15 text-foreground'
                          : 'border-border/60 bg-background/40 text-muted-foreground hover:border-muted-foreground/50 hover:text-foreground',
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <Button
                  type="button"
                  variant={showCustomCurve ? 'secondary' : 'outline'}
                  size="sm"
                  className="h-6 w-full text-[10px]"
                  aria-pressed={showCustomCurve}
                  onClick={() =>
                    setKeyframeEasing(
                      showCustomCurve ? 'linear' : cubicBezierString(customHandles),
                    )
                  }
                >
                  Custom cubic curve
                </Button>
              </div>

              {/* Curve preview, with handles in custom mode. */}
              <div className="rounded-md border border-border/50 bg-muted/15 p-1.5">
                <svg
                  ref={curveRef}
                  viewBox="0 0 100 100"
                  className="h-28 w-full touch-none"
                  aria-label="Easing curve preview"
                >
                  <rect
                    x={0}
                    y={0}
                    width={100}
                    height={100}
                    fill="transparent"
                    stroke="currentColor"
                    className="text-border/60"
                    strokeWidth={0.5}
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d={curvePath(activeEasing)}
                    fill="none"
                    stroke="currentColor"
                    className="text-primary"
                    strokeWidth={1.75}
                    vectorEffect="non-scaling-stroke"
                  />
                  {showCustomCurve && (
                    <>
                      <line
                        x1={0}
                        y1={100}
                        x2={customHandles[0] * 100}
                        y2={100 - customHandles[1] * 100}
                        stroke="currentColor"
                        className="text-muted-foreground/50"
                        strokeWidth={0.75}
                        vectorEffect="non-scaling-stroke"
                      />
                      <line
                        x1={100}
                        y1={0}
                        x2={customHandles[2] * 100}
                        y2={100 - customHandles[3] * 100}
                        stroke="currentColor"
                        className="text-muted-foreground/50"
                        strokeWidth={0.75}
                        vectorEffect="non-scaling-stroke"
                      />
                      <circle
                        cx={customHandles[0] * 100}
                        cy={100 - customHandles[1] * 100}
                        r={3.5}
                        fill="currentColor"
                        className="cursor-grab text-sky-400"
                        onPointerDown={(event) =>
                          beginCurveHandleDrag(event, 'first', activeEasing)
                        }
                      />
                      <circle
                        cx={customHandles[2] * 100}
                        cy={100 - customHandles[3] * 100}
                        r={3.5}
                        fill="currentColor"
                        className="cursor-grab text-sky-400"
                        onPointerDown={(event) =>
                          beginCurveHandleDrag(event, 'second', activeEasing)
                        }
                      />
                    </>
                  )}
                </svg>

                {showCustomCurve && (
                  <div className="mt-1 grid grid-cols-4 gap-1">
                    {(
                      [
                        ['x1', 0],
                        ['y1', 1],
                        ['x2', 2],
                        ['y2', 3],
                      ] as const
                    ).map(([label, index]) => (
                      <label key={label} className="space-y-0.5">
                        <span className="block text-center text-[8px] uppercase text-muted-foreground">
                          {label}
                        </span>
                        <input
                          type="number"
                          aria-label={`Cubic ${label}`}
                          min={label.startsWith('x') ? 0 : -2}
                          max={label.startsWith('x') ? 1 : 2}
                          step={0.01}
                          value={Number(customHandles[index].toFixed(3))}
                          onChange={(event) => {
                            const value = Number(event.target.value);
                            if (!Number.isFinite(value)) return;
                            const next: [number, number, number, number] = [
                              customHandles[0],
                              customHandles[1],
                              customHandles[2],
                              customHandles[3],
                            ];
                            next[index] = value;
                            next[0] = clamp(next[0], 0, 1);
                            next[2] = clamp(next[2], 0, 1);
                            setKeyframeEasing(cubicBezierString(next));
                          }}
                          className="h-6 w-full rounded border border-input bg-background px-1 text-center text-[10px] tabular-nums text-foreground outline-none focus:border-ring"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <p className="text-[10px] leading-relaxed text-muted-foreground">
                {selectedRow.label} key at{' '}
                {(selectedKeyframe.timeMs / 1000).toFixed(2)}s. Drag it on the
                lane to retime; drag vertically to change the value.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
