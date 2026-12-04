/**
 * lib/studio/primitives/native/types.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure-layout / impure-paint contract for native primitives.
 *
 * Every native primitive splits into two halves matching `program.ts` and
 * `rasterize-2d.ts`:
 *   - `layout(ctx)` — pure data: geometry, easing, keyframes, camera mapping.
 *   - `paint(ctx, op, assets)` — impure Canvas 2D drawing using `op.layoutData`.
 *
 * Determinism rules:
 *   - Never call `Date.now()`, `performance.now()`, or `Math.random()`.
 *   - Use `render/prng.ts` if pseudo-randomness is ever needed.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { StudioCameraState } from '../../render/camera';
import type {
  PrimitiveDrawOp,
  ProgramWindowFrame,
} from '../../render/display-list';
import type { ProgramAssetRegistry } from '../../render/program';
import type { RasterAssetRegistry } from '../../render/rasterize-2d';
import type { PrimitiveLayer, PrimitiveSpace } from '../manifest';

export interface NativePoint {
  x: number;
  y: number;
}

export interface NativeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NativePrimitiveLayoutContext {
  frame: ProgramWindowFrame;
  canvasWidth: number;
  canvasHeight: number;
  localTimeMs: number;
  durationMs: number;
  compTimeMs: number;
  /** Normalized progress [0, 1] through the clip's duration. */
  progress: number;
  vars: Record<string, unknown>;
  space: PrimitiveSpace;
  layer: PrimitiveLayer;
  canvasCamera: StudioCameraState;
  /** Inverse canvas camera scale (`1 / scale`) for screen-space primitives. */
  inverseCameraScale: number;
  /**
   * Map a content-normalized point `[0..1, 0..1]` into the primitive's own
   * painting coordinate space (accounts for canvas camera when `space === 'screen'`).
   */
  contentPoint: (nx: number, ny: number) => NativePoint;
  /** Map a content-normalized rect `[0..1]` into the primitive's painting space. */
  contentRect: (rect: NativeRect) => NativeRect;
  assets: ProgramAssetRegistry;
}

export interface NativePrimitiveHandler<TLayout = Record<string, unknown>> {
  entry: string;
  layer: PrimitiveLayer;
  space: PrimitiveSpace;
  layout: (ctx: NativePrimitiveLayoutContext) => TLayout;
  paint: (
    ctx: CanvasRenderingContext2D,
    op: PrimitiveDrawOp<TLayout>,
    assets: RasterAssetRegistry,
  ) => void;
}

// ── Shared pure math & variable helpers ──────────────────────────────────────

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutBack(t: number): number {
  const c = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

export function varString(
  vars: Record<string, unknown>,
  key: string,
  fallback = '',
): string {
  const value = vars[key];
  return typeof value === 'string' ? value : fallback;
}

export function varNumber(
  vars: Record<string, unknown>,
  key: string,
  fallback = 0,
): number {
  const value = vars[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function varPercent(
  vars: Record<string, unknown>,
  key: string,
  fallbackFraction = 0.5,
): number {
  const value = vars[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? value / 100
    : fallbackFraction;
}

export function varBoolean(
  vars: Record<string, unknown>,
  key: string,
  fallback = false,
): boolean {
  const value = vars[key];
  return typeof value === 'boolean' ? value : fallback;
}

export function varRect(
  vars: Record<string, unknown>,
  key: string,
  fallback: NativeRect = { x: 0.35, y: 0.35, width: 0.3, height: 0.25 },
): NativeRect {
  const value = vars[key];
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as NativeRect).x === 'number' &&
    typeof (value as NativeRect).y === 'number' &&
    typeof (value as NativeRect).width === 'number' &&
    typeof (value as NativeRect).height === 'number'
  ) {
    return value as NativeRect;
  }
  return fallback;
}

export function varList(
  vars: Record<string, unknown>,
  key: string,
  fallback: string[] = [],
): string[] {
  const value = vars[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : fallback;
}

/** Convert a `#rrggbb` hex color to `rgba(r, g, b, alpha)` (falls back to input). */
export function hexWithAlpha(color: string, alpha: number): string {
  const clamped = clamp01(alpha);
  const match = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!match) return color;
  const int = Number.parseInt(match[1], 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
}
