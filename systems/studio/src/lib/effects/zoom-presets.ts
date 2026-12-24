/**
 * lib/studio/effects/zoom-presets.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Kinetic camera-zoom presets offered by the Content Panel's Effects tab.
 *
 * These are distinct from canvas effects: a zoom writes into `take.zooms` (the
 * camera transform), whereas a canvas effect writes into `take.effects`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { TimelineClip } from '../types';

export interface StudioZoomPreset {
  id: string;
  label: string;
  description: string;
  scale: number;
  targetX: number;
  targetY: number;
  durationMs: number;
  accent: string;
}

/**
 * True for a kinetic-camera zoom clip on the effects track.
 *
 * Canvas effects always carry a recognized `effectType`; zooms carry `'zoom'`
 * or (for older projects) none at all.
 */
export function isStudioZoomClip(
  clip: Pick<TimelineClip, 'itemType' | 'payload'>,
): boolean {
  const effectType = clip.payload?.effectType;
  if (effectType === 'zoom') return true;
  if (effectType) return false;
  return clip.itemType === 'effect';
}

/** True when a payload describes a kinetic zoom (regardless of item type). */
export function isStudioZoomPayload(
  payload: { effectType?: string } | undefined,
): boolean {
  return !payload?.effectType || payload.effectType === 'zoom';
}

export const STUDIO_ZOOM_PRESETS: StudioZoomPreset[] = [
  {
    id: 'zoom-focus-15',
    label: '1.5x Focus Zoom',
    description: 'Gentle punch-in on the frame centre.',
    scale: 1.5,
    targetX: 0.5,
    targetY: 0.5,
    durationMs: 2500,
    accent: '#8b5cf6',
  },
  {
    id: 'zoom-macro-20',
    label: '2.0x Macro Punch-in',
    description: 'Aggressive magnify for detail moments.',
    scale: 2.0,
    targetX: 0.5,
    targetY: 0.5,
    durationMs: 2000,
    accent: '#7c3aed',
  },
  {
    id: 'zoom-pan-left',
    label: 'Pan Left Reveal',
    description: 'Dolly toward the left third of the frame.',
    scale: 1.6,
    targetX: 0.28,
    targetY: 0.45,
    durationMs: 3000,
    accent: '#a78bfa',
  },
  {
    id: 'zoom-pan-right',
    label: 'Pan Right Reveal',
    description: 'Dolly toward the right third of the frame.',
    scale: 1.6,
    targetX: 0.72,
    targetY: 0.45,
    durationMs: 3000,
    accent: '#a78bfa',
  },
  {
    id: 'zoom-feature-push',
    label: 'Feature Push & Pull',
    description: 'Push into a chosen app detail, hold the focus briefly, then return to the full interface.',
    scale: 1.8,
    targetX: 0.5,
    targetY: 0.5,
    durationMs: 2800,
    accent: '#38bdf8',
  },
];
