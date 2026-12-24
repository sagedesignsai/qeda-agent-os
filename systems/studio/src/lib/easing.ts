/**
 * lib/studio/easing.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The easing vocabulary shared by the Studio keyframe editor.
 *
 * Keyframes store `easing` as a `StudioAnimationEasing` string, and
 * `easeAt()` (lib/studio/keyframes.ts) is the single evaluator. This module
 * only names the curves, so the editor, the inspector and the timeline cannot
 * offer a curve the renderer does not understand.
 *
 * Custom curves are `cubic-bezier(x1, y1, x2, y2)` strings — the same format
 * `easeAt()` parses — which keeps a hand-shaped curve persistable without a
 * schema change.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { StudioAnimationEasing } from './types';

export interface StudioEasingPreset {
  /** Stable id used for selection state. */
  id: string;
  label: string;
  value: StudioAnimationEasing;
}

/**
 * Presets are limited to curves `easeAt()` implements. `elastic`/`bounce` are
 * included because they overshoot visibly in the curve preview.
 */
export const STUDIO_EASING_PRESETS: readonly StudioEasingPreset[] = [
  { id: 'linear', label: 'Linear', value: 'linear' },
  { id: 'ease-in', label: 'Ease In', value: 'ease-in' },
  { id: 'ease-out', label: 'Ease Out', value: 'ease-out' },
  { id: 'ease-in-out', label: 'Ease In-Out', value: 'ease-in-out' },
  { id: 'power2.out', label: 'Power 2 Out', value: 'power2.out' },
  { id: 'power2.in', label: 'Power 2 In', value: 'power2.in' },
  { id: 'power2.inOut', label: 'Power 2 In-Out', value: 'power2.inOut' },
  { id: 'power3.out', label: 'Power 3 Out', value: 'power3.out' },
  { id: 'power3.in', label: 'Power 3 In', value: 'power3.in' },
  { id: 'expo.out', label: 'Expo Out', value: 'expo.out' },
  { id: 'sine.out', label: 'Sine Out', value: 'sine.out' },
  { id: 'circ.out', label: 'Circ Out', value: 'circ.out' },
  { id: 'back.out', label: 'Back Out', value: 'back.out' },
  { id: 'elastic.out', label: 'Elastic Out', value: 'elastic.out' },
  { id: 'bounce.out', label: 'Bounce Out', value: 'bounce.out' },
] as const;

/** Default handles for a curve that starts at the origin and ends at (1, 1). */
export const DEFAULT_CUBIC_BEZIER: readonly [number, number, number, number] = [
  0.42, 0, 0.58, 1,
];

export function isCubicBezier(easing: StudioAnimationEasing): boolean {
  return typeof easing === 'string' && easing.trim().startsWith('cubic-bezier(');
}

/** Parse a `cubic-bezier(...)` string, falling back to ease-in-out handles. */
export function parseCubicBezier(
  easing: StudioAnimationEasing,
): [number, number, number, number] {
  if (!isCubicBezier(easing)) return [...DEFAULT_CUBIC_BEZIER];
  const match =
    /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/.exec(
      easing,
    );
  if (!match) return [...DEFAULT_CUBIC_BEZIER];
  const values = match.slice(1, 5).map(Number);
  if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) {
    return [...DEFAULT_CUBIC_BEZIER];
  }
  return [values[0], values[1], values[2], values[3]];
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Serialize handles back to the string `easeAt()` consumes. */
export function cubicBezierString(
  handles: readonly [number, number, number, number],
): string {
  const [x1, y1, x2, y2] = handles;
  return `cubic-bezier(${round(x1)}, ${round(y1)}, ${round(x2)}, ${round(y2)})`;
}

export function easingLabel(easing: StudioAnimationEasing): string {
  const preset = STUDIO_EASING_PRESETS.find(
    (candidate) => candidate.value === easing,
  );
  if (preset) return preset.label;
  if (isCubicBezier(easing)) return 'Custom curve';
  return easing || 'Linear';
}
