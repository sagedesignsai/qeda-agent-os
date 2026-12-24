/**
 * lib/studio/timeline/keyframes-ui.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared metadata for canvas-side keyframe UI.
 *
 * Used by `TimelineCanvasViewport` (diamond markers on clip rows), the
 * inspector's "Keyframes" section and the dedicated keyframe view:
 * per-property display info, value ranges, lane packing, effect-aware labels
 * and colors, and the static/base value patches keyframe edits fall back to.
 *
 * Every property that actually has keyframes gets its own lane, packed around
 * the clip's vertical center (`keyframeRowOffsets`). Drawing and hit-testing
 * both consume that map, so a diamond can never be painted somewhere it cannot
 * be grabbed — the previous fixed offsets stacked x/y/scale/rotation on the
 * same pixel row and every effect on one shared circle row.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type {
  ClipEffect,
  StudioKeyframe,
  TimelineClip,
  TimelineTrack,
} from '../types';
import {
  effectIntensityProperty,
  staticSpeed,
} from '../keyframes';
import { isStudioZoomClip } from '../effects/zoom-presets';
import { getStudioEffectDefinition } from '../effects/catalog';

export interface KeyframeUiInfo {
  /** Keyframe property namespace (see `StudioKeyframe.property`). */
  property: string;
  /** Human label, e.g. "Position X". */
  label: string;
  /** Marker color (hex). */
  color: string;
  /** Value range used by the inspector + canvas value dragging. */
  min: number;
  max: number;
  /** Unit suffix for value display ("px", "°", "x", "%"). */
  suffix?: string;
  /** Increment for the inspector value field. */
  step: number;
  /** Magnitude of value change per pixel of downward drag. */
  unitsPerPixelDown: number;
}

/**
 * Universal keyframe properties that can be drawn as diamonds on the
 * timeline canvas for a given track type.
 */
export function keyframeUiRowProperties(
  trackType: TimelineTrack['type'],
): string[] {
  switch (trackType) {
    case 'video':
      return ['x', 'y', 'scale', 'rotation', 'speed', 'opacity'];
    case 'overlays':
    case 'captions':
      // Universal keyframes cover every visual track, not just video.
      return ['x', 'y', 'scale', 'rotation', 'opacity'];
    case 'audio':
      return ['speed'];
    case 'effects':
      // Effects track holds canvas-effect intensity plus kinetic-zoom
      // scale/pan keyframes (zoom clips never have intensity keyframes and
      // vice-versa, so the shared rows never collide in practice).
      return ['intensity', 'zoomScale', 'zoomTargetX', 'zoomTargetY'];
    default:
      return [];
  }
}

/**
 * Properties that make sense for this specific clip.
 *
 * The effects track contains both ordinary effect clips and kinetic zoom
 * clips. They share a track type but have disjoint keyframe channels; showing
 * both sets on every clip creates controls that do not affect its rendering.
 */
export function keyframeUiPropertiesForClip(
  track: Pick<TimelineTrack, 'type'>,
  clip: Pick<TimelineClip, 'itemType' | 'payload'>,
): string[] {
  if (track.type === 'effects') {
    return isStudioZoomClip(clip)
      ? ['zoomScale', 'zoomTargetX', 'zoomTargetY']
      : ['intensity'];
  }
  return keyframeUiRowProperties(track.type);
}

/** Property to add when the user double-clicks a clip (`null` when none). */
export function defaultAddKeyframePropertyForTrack(
  trackType: TimelineTrack['type'],
): string | null {
  switch (trackType) {
    case 'video':
      return 'x';
    case 'overlays':
    case 'captions':
      return 'x';
    case 'audio':
      return 'speed';
    case 'effects':
      return 'intensity';
    default:
      return null;
  }
}

/**
 * Like `defaultAddKeyframePropertyForTrack`, but returns `zoomScale` for
 * kinetic-camera zoom clips so double-clicking a zoom adds a meaningful key.
 */
export function defaultAddKeyframePropertyForClip(
  trackType: TimelineTrack['type'],
  clip: Pick<TimelineClip, 'itemType' | 'payload'>,
): string | null {
  if (trackType === 'effects' && isStudioZoomClip(clip)) {
    return 'zoomScale';
  }
  return defaultAddKeyframePropertyForTrack(trackType);
}

export function keyframeUiInfoFor(property: string): KeyframeUiInfo | undefined {
  return KEYFRAME_UI_INFO[property];
}

const KEYFRAME_UI_INFO: Record<string, KeyframeUiInfo> = {
  x: { property: 'x', label: 'Position X', color: '#f59e0b', min: -2000, max: 2000, suffix: 'px', step: 2, unitsPerPixelDown: 1 },
  y: { property: 'y', label: 'Position Y', color: '#84cc16', min: -2000, max: 2000, suffix: 'px', step: 2, unitsPerPixelDown: 1 },
  scale: { property: 'scale', label: 'Scale', color: '#a855f7', min: 0.1, max: 20, suffix: 'x', step: 0.05, unitsPerPixelDown: 0.05 },
  rotation: { property: 'rotation', label: 'Rotation', color: '#38bdf8', min: -360, max: 360, suffix: '°', step: 1, unitsPerPixelDown: 0.5 },
  opacity: { property: 'opacity', label: 'Opacity', color: '#f87171', min: 0, max: 1, suffix: '%', step: 0.01, unitsPerPixelDown: 0.02 },
  speed: { property: 'speed', label: 'Speed', color: '#2dd4bf', min: 0.05, max: 20, suffix: 'x', step: 0.05, unitsPerPixelDown: 0.05 },
  intensity: { property: 'intensity', label: 'Intensity', color: '#4ade80', min: 0, max: 1, suffix: '%', step: 0.01, unitsPerPixelDown: 0.02 },
  zoomScale: { property: 'zoomScale', label: 'Zoom Scale', color: '#c084fc', min: 1, max: 5, suffix: 'x', step: 0.05, unitsPerPixelDown: 0.02 },
  zoomTargetX: { property: 'zoomTargetX', label: 'Zoom X', color: '#fb923c', min: 0, max: 1, suffix: '', step: 0.01, unitsPerPixelDown: 0.004 },
  zoomTargetY: { property: 'zoomTargetY', label: 'Zoom Y', color: '#a3e635', min: 0, max: 1, suffix: '', step: 0.01, unitsPerPixelDown: 0.004 },
};

// ── Effect keyframes ────────────────────────────────────────────────────────

const DEFAULT_EFFECT_COLOR = '#6366f1';

function humanizeEffectType(type: string): string {
  return type
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Check if a keyframe property is an effect intensity keyframe.
 * Format: 'effect:<effectId>:intensity'
 */
export function isEffectKeyframe(property: string): boolean {
  return property.startsWith('effect:') && property.endsWith(':intensity');
}

/** Extract the effect id from 'effect:<effectId>:intensity'. */
export function parseEffectKeyframeProperty(property: string): {
  effectId: string;
} | null {
  if (!isEffectKeyframe(property)) return null;
  const match = property.match(/^effect:([^:]+):intensity$/);
  if (!match) return null;
  return { effectId: match[1] };
}

function effectForProperty(
  clip: Pick<TimelineClip, 'payload'> | null | undefined,
  property: string,
): ClipEffect | undefined {
  const effectId = parseEffectKeyframeProperty(property)?.effectId;
  if (!effectId) return undefined;
  return (clip?.payload?.effects ?? []).find((effect) => effect.id === effectId);
}

/** Display info for one attached effect's intensity channel. */
export function effectIntensityKeyframeInfo(
  effect: Pick<ClipEffect, 'id' | 'type'>,
): KeyframeUiInfo {
  const definition = getStudioEffectDefinition(effect.type);
  return {
    property: effectIntensityProperty(effect.id),
    label: `${definition?.label ?? humanizeEffectType(effect.type)} · Intensity`,
    color: definition?.accent ?? DEFAULT_EFFECT_COLOR,
    min: 0,
    max: 1,
    suffix: '%',
    step: 0.01,
    unitsPerPixelDown: 0.02,
  };
}

/**
 * Effect keyframe color. Resolved from the clip's attached effect so the
 * marker matches the effect's catalog accent (all effects used to share one
 * indigo circle regardless of type).
 */
export function getEffectKeyframeColor(
  clip: Pick<TimelineClip, 'payload'> | null | undefined,
  property: string,
): string {
  const effect = effectForProperty(clip, property);
  if (!effect) return DEFAULT_EFFECT_COLOR;
  return (
    getStudioEffectDefinition(effect.type)?.accent ??
    effectIntensityKeyframeInfo(effect).color
  );
}

/** Human label for an effect keyframe ("Neon Glow Intensity"). */
export function effectKeyframeLabel(
  clip: Pick<TimelineClip, 'payload'> | null | undefined,
  property: string,
): string {
  const effect = effectForProperty(clip, property);
  if (!effect) return 'Effect Intensity';
  return effectIntensityKeyframeInfo(effect).label;
}

// ── Values ──────────────────────────────────────────────────────────────────

/** Static value a new keyframe should start from (the "Add" preview value). */
export function staticValueForProperty(clip: TimelineClip, property: string): number {
  const effect = effectForProperty(clip, property);
  if (effect) return effect.intensity ?? 0.6;

  switch (property) {
    case 'x':
      return clip.payload?.transform?.position?.x ?? 0;
    case 'y':
      return clip.payload?.transform?.position?.y ?? 0;
    case 'scale':
      return clip.payload?.transform?.scale?.x ?? 1;
    case 'rotation':
      return clip.payload?.transform?.rotation ?? 0;
    case 'opacity':
      return clip.payload?.opacity ?? 1;
    case 'speed':
      return staticSpeed(clip);
    case 'intensity':
      return clip.payload?.intensity ?? 0.6;
    case 'zoomScale':
      return clip.payload?.scale ?? 1.5;
    case 'zoomTargetX':
      return clip.payload?.targetX ?? 0.5;
    case 'zoomTargetY':
      return clip.payload?.targetY ?? 0.5;
    default:
      return 0;
  }
}

/**
 * Patch that writes a property's *base* (non-keyframed) value.
 *
 * Kept next to `staticValueForProperty` so the inspector, effect editor and
 * keyframe view cannot disagree about where a value lives.
 */
export function staticPatchForProperty(
  clip: TimelineClip,
  property: string,
  value: number,
): Partial<TimelineClip> {
  const payload = clip.payload ?? {};
  const transform = clip.payload?.transform ?? {};

  const effectId = parseEffectKeyframeProperty(property)?.effectId;
  if (effectId) {
    return {
      payload: {
        ...payload,
        effects: (payload.effects ?? []).map((effect) =>
          effect.id === effectId ? { ...effect, intensity: value } : effect,
        ),
      },
    };
  }

  switch (property) {
    // Transform lives on `payload`; the old inspector patch returned it at the
    // clip root, so those base-value edits were written to a field nothing
    // reads (and appeared to be ignored).
    case 'x':
      return {
        payload: {
          ...payload,
          transform: {
            ...transform,
            position: { x: value, y: transform.position?.y ?? 0 },
          },
        },
      };
    case 'y':
      return {
        payload: {
          ...payload,
          transform: {
            ...transform,
            position: { x: transform.position?.x ?? 0, y: value },
          },
        },
      };
    case 'scale':
      return {
        payload: {
          ...payload,
          transform: {
            ...transform,
            scale: { x: value, y: transform.scale?.y ?? 1 },
          },
        },
      };
    case 'rotation':
      return {
        payload: { ...payload, transform: { ...transform, rotation: value } },
      };
    case 'opacity':
      return { payload: { ...payload, opacity: value } };
    case 'speed':
      return { payload: { ...payload, speed: value } };
    case 'intensity':
      return { payload: { ...payload, intensity: value } };
    case 'zoomScale':
      return { payload: { ...payload, scale: value } };
    case 'zoomTargetX':
      return { payload: { ...payload, targetX: value } };
    case 'zoomTargetY':
      return { payload: { ...payload, targetY: value } };
    default:
      return { payload: { ...payload, [property]: value } };
  }
}

export interface ClipKeyframePropertyDef {
  property: string;
  info: KeyframeUiInfo;
  staticValue: number;
}

/**
 * Every animatable channel of a clip: the track type's transform/speed lanes
 * plus one intensity lane per attached effect.
 *
 * Both inspector sections used to build this list separately; the effect
 * keyframes lived in their own editor with their own add/delete semantics.
 */
export function clipKeyframePropertyDefs(
  track: Pick<TimelineTrack, 'type'>,
  clip: TimelineClip,
): ClipKeyframePropertyDef[] {
  const defs: ClipKeyframePropertyDef[] = [];
  const seen = new Set<string>();

  for (const property of keyframeUiPropertiesForClip(track, clip)) {
    const info = keyframeUiInfoFor(property);
    if (!info) continue;
    seen.add(property);
    defs.push({
      property,
      info,
      staticValue: staticValueForProperty(clip, property),
    });
  }

  for (const effect of (clip.payload?.effects ?? []) as ClipEffect[]) {
    const property = effectIntensityProperty(effect.id);
    if (seen.has(property)) continue;
    seen.add(property);
    defs.push({
      property,
      info: effectIntensityKeyframeInfo(effect),
      staticValue: effect.intensity ?? 0.6,
    });
  }

  return defs;
}

// ── Lane packing ────────────────────────────────────────────────────────────

/** Vertical distance between packed keyframe lanes on a timeline clip. */
const KEYFRAME_LANE_STEP_PX = 5;

/**
 * Lane offset (px from the clip center) for every keyframed property.
 *
 * Only properties that actually have keys get a lane, evenly packed around the
 * center, so two properties can no longer paint diamonds on the exact same
 * pixels. Returns an empty map when the clip has no keyframes.
 */
export function keyframeRowOffsets(
  track: Pick<TimelineTrack, 'type'>,
  clip: Pick<TimelineClip, 'payload'>,
): Map<string, number> {
  const present = new Set(
    (clip.payload?.keyframes ?? []).map((keyframe) => keyframe.property),
  );
  if (present.size === 0) return new Map();

  const canonical = keyframeUiRowProperties(track.type);
  const ordered = [
    ...canonical.filter((property) => present.has(property)),
    ...[...present].filter((property) => !canonical.includes(property)).sort(),
  ];

  const offsets = new Map<string, number>();
  ordered.forEach((property, index) => {
    offsets.set(
      property,
      (index - (ordered.length - 1) / 2) * KEYFRAME_LANE_STEP_PX,
    );
  });
  return offsets;
}

/** Value scale for display: fraction properties render as percentages. */
export function keyframeDisplayScale(info: Pick<KeyframeUiInfo, 'suffix'>): number {
  return info.suffix === '%' ? 100 : 1;
}

// ── Hit-testing & painting ──────────────────────────────────────────────────

export interface KeyframeHit {
  keyframe: StudioKeyframe;
  property: string;
}

/** Diamond hit-test radius (px) around a keyframe marker center. */
const DIAMOND_HIT_RADIUS = 6;

/**
 * Find the keyframe marker nearest the pointer for a clip.
 *
 * `clipX`/`clipY`/`clipH` are the clip's screen rect on the timeline;
 * `zoomPxPerMs` is the timeline zoom. Returns `null` when no marker is hit.
 */
export function findClipKeyframeDiamond(
  track: TimelineTrack,
  clip: TimelineClip,
  clipX: number,
  clipY: number,
  clipH: number,
  pointerX: number,
  pointerY: number,
  zoomPxPerMs: number,
): KeyframeHit | null {
  const offsets = keyframeRowOffsets(track, clip);
  if (offsets.size === 0) return null;

  const centerY = clipY + clipH / 2;
  const keyframes = clip.payload?.keyframes ?? [];
  let best: KeyframeHit | null = null;
  let bestDist = DIAMOND_HIT_RADIUS;

  for (const [property, offset] of offsets) {
    const rowY = centerY + offset;
    for (const keyframe of keyframes) {
      if (keyframe.property !== property) continue;
      const cx = clipX + keyframe.timeMs * zoomPxPerMs;
      const dx = pointerX - cx;
      const dy = pointerY - rowY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { keyframe, property };
      }
    }
  }

  return best;
}

/** Draw the diamond marker for one keyframe (selected/hovered aware). */
export function drawKeyframeDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  info: { color: string },
  opts: { isSelected?: boolean; isHovered?: boolean } = {},
): void {
  const size = opts.isSelected || opts.isHovered ? 5 : 4;
  ctx.fillStyle = info.color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size, cy);
  ctx.closePath();
  ctx.fill();
  if (opts.isSelected) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (opts.isHovered) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/**
 * Draw a circle marker for an effect keyframe (visual distinction from
 * diamonds). Circles are used for effect intensity keyframes.
 */
export function drawEffectKeyframeCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  opts: { isSelected?: boolean; isHovered?: boolean } = {},
): void {
  const radius = opts.isSelected || opts.isHovered ? 4 : 3.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  if (opts.isSelected) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (opts.isHovered) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/** Draw every marker for a clip's keyframes (lanes, then culled by viewport). */
export function drawClipKeyframeDiamonds(
  ctx: CanvasRenderingContext2D,
  options: {
    track: TimelineTrack;
    clip: TimelineClip;
    clipX: number;
    clipY: number;
    clipH: number;
    zoomPxPerMs: number;
    selectedKeyframeId?: string | null;
    hoveredKeyframeId?: string | null;
    maxRight?: number;
    onTooltip?: (text: string, x: number, y: number, maxWidth: number) => void;
  },
): void {
  const {
    track,
    clip,
    clipX,
    clipY,
    clipH,
    zoomPxPerMs,
    selectedKeyframeId,
    hoveredKeyframeId,
    maxRight,
    onTooltip,
  } = options;

  const offsets = keyframeRowOffsets(track, clip);
  const centerY = clipY + clipH / 2;
  const keyframes = clip.payload?.keyframes ?? [];

  for (const [property, offset] of offsets) {
    const rowY = centerY + offset;
    const info = keyframeUiInfoFor(property);
    const isEffect = isEffectKeyframe(property);
    const color = isEffect
      ? getEffectKeyframeColor(clip, property)
      : info?.color ?? DEFAULT_EFFECT_COLOR;
    const label = isEffect
      ? effectKeyframeLabel(clip, property)
      : info?.label ?? property;
    const scale = isEffect ? 100 : info ? keyframeDisplayScale(info) : 1;
    const suffix = isEffect ? '%' : info?.suffix ?? '';

    for (const keyframe of keyframes) {
      if (keyframe.property !== property) continue;
      const cx = clipX + keyframe.timeMs * zoomPxPerMs;
      if (maxRight !== undefined && cx > maxRight) continue;

      const isSelected = selectedKeyframeId === keyframe.id;
      const isHovered = hoveredKeyframeId === keyframe.id;

      if (isEffect) {
        drawEffectKeyframeCircle(ctx, cx, rowY, color, { isSelected, isHovered });
      } else {
        drawKeyframeDiamond(ctx, cx, rowY, { color }, { isSelected, isHovered });
      }

      if (isHovered && onTooltip && maxRight !== undefined) {
        const text = `${label}: ${Math.round(keyframe.value * scale * 10) / 10}${suffix}`;
        onTooltip(text, cx, rowY - 12, maxRight - cx - 8);
      }
    }
  }
}
