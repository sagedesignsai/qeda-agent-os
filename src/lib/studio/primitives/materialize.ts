/**
 * lib/studio/primitives/materialize.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Recipe execution: turn a primitive + resolved variables into plain timeline
 * clips.
 *
 * This is the whole of tier 1. It is pure — no ids, no clocks, no canvas — so
 * inserting a primitive is testable and produces content the existing inspector
 * already knows how to edit. A recipe owns layout and defaults; the user keeps
 * ordinary clips afterwards.
 *
 * Native (`native/*`) and sandboxed (`code/*`) primitives are deliberately not
 * materialised here: their rendering tier is not enabled yet, and silently
 * inserting a clip nothing can draw would break preview/export parity.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { getStudioEffectDefinition } from '../effects/catalog';
import { STUDIO_ZOOM_PRESETS } from '../effects/zoom-presets';
import {
  createArrowShape,
  createCalloutShape,
  createCircleShape,
  createHeartShape,
  createRectShape,
} from '../shapes/presets';
import type {
  ShapeClipPayload,
  StudioClipPayload,
  TimelineItemType,
  TrackType,
} from '../types';
import {
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from './manifest';
import { getPrimitiveRegistry } from './registry';
import { getNativePrimitiveHandler } from './native/registry';
import { hasCodePrimitiveSource } from './code/sources';

export interface PrimitiveClipSpec {
  trackType: TrackType;
  itemType?: TimelineItemType;
  name: string;
  /** Relative to the insertion point. */
  startMs: number;
  durationMs: number;
  color?: string;
  /** Shape recipes add `ShapeClipPayload`'s fields; other recipes stay plain. */
  payload: StudioClipPayload & Partial<ShapeClipPayload>;
}

export interface MaterializedPrimitive {
  manifest: PrimitiveManifest;
  items: PrimitiveClipSpec[];
}

export type MaterializeResult =
  | { success: true; primitive: MaterializedPrimitive }
  | { success: false; error: string };

const TEXT_TRACK_COLOR = '#0d9488';
const SHAPE_TRACK_COLOR = '#f59e0b';
const EFFECT_TRACK_COLOR = '#8b5cf6';
const SURFACE = '#0f172a';
const MUTED = '#cbd5e1';

// ── Variable readers ─────────────────────────────────────────────────────────

function numberVar(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
  id: string,
): number | undefined {
  const value = vars[id];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const fallback = manifest.variables.find((variable) => variable.id === id)?.default;
  return typeof fallback === 'number' ? fallback : undefined;
}

function stringVar(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
  id: string,
): string {
  const value = vars[id];
  if (typeof value === 'string') return value;
  const fallback = manifest.variables.find((variable) => variable.id === id)?.default;
  return typeof fallback === 'string' ? fallback : '';
}

/** Percent variables are stored 0–100 and consumed 0–1. */
function fractionVar(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
  id: string,
  fallback: number,
): number {
  const value = numberVar(manifest, vars, id);
  return value === undefined ? fallback : value / 100;
}

function listVar(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
  id: string,
): string[] {
  const value = vars[id];
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value as string[];
  }
  const fallback = manifest.variables.find((variable) => variable.id === id)?.default;
  return Array.isArray(fallback)
    ? (fallback.filter((item) => typeof item === 'string') as string[])
    : [];
}

function durationOf(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): number {
  const requested = numberVar(manifest, vars, 'durationMs') ?? manifest.durationMs;
  return Math.max(100, Math.round(requested));
}

// ── Clip builders ────────────────────────────────────────────────────────────

interface TextSpecInput {
  name: string;
  text: string;
  durationMs: number;
  startMs?: number;
  fontSize: number;
  color: string;
  align?: 'left' | 'center' | 'right';
  x: number;
  y: number;
}

function textSpec(input: TextSpecInput): PrimitiveClipSpec {
  return {
    trackType: 'captions',
    itemType: 'text',
    name: input.name,
    startMs: input.startMs ?? 0,
    durationMs: input.durationMs,
    color: TEXT_TRACK_COLOR,
    payload: {
      text: input.text,
      textStyle: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: Math.round(input.fontSize),
        color: input.color,
        align: input.align ?? 'center',
      },
      x: input.x,
      y: input.y,
    },
  };
}

interface ShapeSpecInput {
  name: string;
  pathData: string;
  shapeKind: ShapeClipPayload['shapeKind'];
  durationMs: number;
  startMs?: number;
  fill: string;
  stroke: string;
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
}

function shapeSpec(input: ShapeSpecInput): PrimitiveClipSpec {
  const payload: ShapeClipPayload & StudioClipPayload = {
    shapeKind: input.shapeKind,
    pathData: input.pathData,
    fill: input.fill,
    stroke: { color: input.stroke, width: 2 },
    trim: { start: 0, end: 1, offset: 0 },
    x: input.x,
    y: input.y,
    opacity: input.opacity ?? 1,
    transform: {
      scale: { x: input.scale ?? 1, y: input.scale ?? 1 },
      rotation: input.rotation ?? 0,
    },
  };
  return {
    trackType: 'overlays',
    itemType: 'shape',
    name: input.name,
    startMs: input.startMs ?? 0,
    durationMs: input.durationMs,
    color: SHAPE_TRACK_COLOR,
    payload,
  };
}

// ── Catalog-derived recipes ──────────────────────────────────────────────────

function materializeEffect(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const preset = manifest.execution.preset ?? '';
  const definition = getStudioEffectDefinition(preset as never);
  if (!definition) {
    throw new Error(`Unknown effect preset "${preset}" in ${manifest.id}`);
  }

  const intensity = Math.min(
    1,
    Math.max(0, fractionVar(manifest, vars, 'intensity', definition.defaultIntensity)),
  );

  return [
    {
      trackType: 'effects',
      itemType: 'effect',
      name: definition.label,
      startMs: 0,
      durationMs: durationOf(manifest, vars),
      color: definition.accent,
      payload: { effectType: preset, intensity },
    },
  ];
}

function materializeZoom(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const preset = STUDIO_ZOOM_PRESETS.find(
    (candidate) => candidate.id === manifest.execution.preset,
  );
  return [
    {
      trackType: 'effects',
      itemType: 'effect',
      name: preset?.label ?? manifest.title,
      startMs: 0,
      durationMs: durationOf(manifest, vars),
      color: preset?.accent ?? EFFECT_TRACK_COLOR,
      payload: {
        effectType: 'zoom',
        scale: numberVar(manifest, vars, 'scale') ?? preset?.scale ?? 1.5,
        targetX: fractionVar(manifest, vars, 'targetX', preset?.targetX ?? 0.5),
        targetY: fractionVar(manifest, vars, 'targetY', preset?.targetY ?? 0.5),
      },
    },
  ];
}

const TEXT_POSITIONS: Record<
  string,
  { x: number; y: number; align: 'left' | 'center' | 'right' }
> = {
  'text-heading': { x: 0.5, y: 0.48, align: 'center' },
  'text-subheading': { x: 0.5, y: 0.58, align: 'center' },
  'text-body': { x: 0.1, y: 0.3, align: 'left' },
  'text-lower-third': { x: 0.08, y: 0.8, align: 'left' },
  'text-gradient-banner': { x: 0.5, y: 0.3, align: 'center' },
  'text-callout-pill': { x: 0.1, y: 0.12, align: 'left' },
  'text-karaoke': { x: 0.5, y: 0.86, align: 'center' },
};

function materializeText(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const position = TEXT_POSITIONS[manifest.execution.preset ?? ''] ?? {
    x: 0.5,
    y: 0.5,
    align: 'center' as const,
  };
  const text = stringVar(manifest, vars, 'text');
  return [
    textSpec({
      name: text || manifest.title,
      text,
      durationMs: durationOf(manifest, vars),
      fontSize: numberVar(manifest, vars, 'fontSize') ?? 64,
      color: stringVar(manifest, vars, 'color') || '#ffffff',
      align:
        (stringVar(manifest, vars, 'align') as 'left' | 'center' | 'right') ||
        position.align,
      x: fractionVar(manifest, vars, 'x', position.x),
      y: fractionVar(manifest, vars, 'y', position.y),
    }),
  ];
}

const SHAPE_PATHS: Record<string, () => string> = {
  rect: () => createRectShape(240, 140, 16),
  circle: () => createCircleShape(80),
  arrow: () => createArrowShape(200, 80, 56),
  callout: () => createCalloutShape(320, 180, 20, 26),
  path: () => createHeartShape(140),
};

function materializeShape(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const preset = manifest.execution.preset ?? 'rect';
  const pathFactory = SHAPE_PATHS[preset] ?? SHAPE_PATHS.rect;
  const shapeKind: ShapeClipPayload['shapeKind'] =
    preset === 'path' ? 'path' : (preset as ShapeClipPayload['shapeKind']);
  return [
    shapeSpec({
      name: manifest.title,
      pathData: pathFactory(),
      shapeKind,
      durationMs: durationOf(manifest, vars),
      fill: stringVar(manifest, vars, 'fill') || '#ffffff',
      stroke: stringVar(manifest, vars, 'stroke') || SURFACE,
      x: fractionVar(manifest, vars, 'x', 0.5),
      y: fractionVar(manifest, vars, 'y', 0.5),
      scale: numberVar(manifest, vars, 'scale') ?? 1,
      rotation: numberVar(manifest, vars, 'rotation') ?? 0,
    }),
  ];
}

// ── Composition recipes ──────────────────────────────────────────────────────

function materializeChapterCard(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const textColor = stringVar(manifest, vars, 'textColor') || '#ffffff';
  return [
    shapeSpec({
      name: 'Chapter accent rule',
      pathData: createRectShape(220, 6, 3),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: 0.5,
      y: 0.58,
    }),
    textSpec({
      name: 'Chapter kicker',
      text: stringVar(manifest, vars, 'kicker'),
      durationMs,
      fontSize: 26,
      color: accent,
      x: 0.5,
      y: 0.4,
    }),
    textSpec({
      name: 'Chapter title',
      text: stringVar(manifest, vars, 'title'),
      durationMs,
      fontSize: 72,
      color: textColor,
      x: 0.5,
      y: 0.48,
    }),
  ];
}

function materializeLowerThird(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const left = stringVar(manifest, vars, 'position') !== 'right';
  const barX = left ? 0.07 : 0.93;
  const textX = left ? 0.1 : 0.9;
  const align = left ? 'left' : 'right';
  return [
    shapeSpec({
      name: 'Lower-third accent',
      pathData: createRectShape(6, 120, 3),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: barX,
      y: 0.8,
    }),
    textSpec({
      name: stringVar(manifest, vars, 'headline') || 'Lower third',
      text: stringVar(manifest, vars, 'headline'),
      durationMs,
      fontSize: 40,
      color: '#ffffff',
      align,
      x: textX,
      y: 0.75,
    }),
    textSpec({
      name: stringVar(manifest, vars, 'subline') || 'Subline',
      text: stringVar(manifest, vars, 'subline'),
      durationMs,
      fontSize: 24,
      color: MUTED,
      align,
      x: textX,
      y: 0.84,
    }),
  ];
}

function materializeCtaClose(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  return [
    textSpec({
      name: 'CTA line',
      text: stringVar(manifest, vars, 'actionLine'),
      durationMs,
      fontSize: 68,
      color: '#ffffff',
      x: 0.5,
      y: 0.4,
    }),
    shapeSpec({
      name: 'CTA button',
      pathData: createRectShape(380, 92, 46),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: 0.5,
      y: 0.56,
    }),
    textSpec({
      name: 'CTA button label',
      text: stringVar(manifest, vars, 'buttonLabel'),
      durationMs,
      fontSize: 32,
      color: '#0b1020',
      x: 0.5,
      y: 0.545,
    }),
  ];
}

function materializeLogoClose(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  return [
    textSpec({
      name: 'Wordmark',
      text: stringVar(manifest, vars, 'wordmark'),
      durationMs,
      fontSize: 104,
      color: '#ffffff',
      x: 0.5,
      y: 0.36,
    }),
    shapeSpec({
      name: 'Logo accent rule',
      pathData: createRectShape(120, 4, 2),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: 0.5,
      y: 0.5,
    }),
    textSpec({
      name: 'Tagline',
      text: stringVar(manifest, vars, 'tagline'),
      durationMs,
      fontSize: 28,
      color: MUTED,
      x: 0.5,
      y: 0.54,
    }),
    textSpec({
      name: 'URL',
      text: stringVar(manifest, vars, 'url'),
      durationMs,
      fontSize: 24,
      color: accent,
      x: 0.5,
      y: 0.61,
    }),
  ];
}

function materializeStepCounter(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const steps = listVar(manifest, vars, 'steps');
  const x = fractionVar(manifest, vars, 'x', 0.12);
  const top = fractionVar(manifest, vars, 'y', 0.24);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';

  return steps.map((step, index) => {
    const startMs = index * 350;
    return textSpec({
      name: `Step ${index + 1}`,
      text: `${index + 1} · ${step}`,
      startMs,
      durationMs: Math.max(600, durationMs - startMs),
      fontSize: 30,
      color: index === 0 ? accent : '#ffffff',
      align: 'left',
      x,
      y: Math.min(0.9, top + index * 0.07),
    });
  });
}

function materializeCalloutCard(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const left = stringVar(manifest, vars, 'side') !== 'right';
  const cardX = left ? 0.18 : 0.82;
  return [
    shapeSpec({
      name: 'Callout card',
      pathData: createRectShape(360, 200, 20),
      shapeKind: 'rect',
      durationMs,
      fill: SURFACE,
      stroke: accent,
      x: cardX,
      y: 0.45,
    }),
    shapeSpec({
      name: 'Callout accent rule',
      pathData: createRectShape(280, 4, 2),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: cardX,
      y: 0.32,
    }),
    textSpec({
      name: stringVar(manifest, vars, 'title') || 'Callout',
      text: stringVar(manifest, vars, 'title'),
      durationMs,
      fontSize: 32,
      color: '#ffffff',
      x: cardX,
      y: 0.38,
    }),
    textSpec({
      name: 'Callout body',
      text: stringVar(manifest, vars, 'body'),
      durationMs,
      fontSize: 22,
      color: MUTED,
      x: cardX,
      y: 0.46,
    }),
  ];
}

function materializeTitleOpener(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  return [
    textSpec({
      name: stringVar(manifest, vars, 'title') || 'Title',
      text: stringVar(manifest, vars, 'title'),
      durationMs,
      fontSize: 88,
      color: '#ffffff',
      x: 0.5,
      y: 0.42,
    }),
    textSpec({
      name: 'Subtitle',
      text: stringVar(manifest, vars, 'subtitle'),
      durationMs,
      fontSize: 34,
      color: accent,
      x: 0.5,
      y: 0.55,
    }),
  ];
}

function materializeFeatureSpotlight(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const surface = stringVar(manifest, vars, 'surface') || SURFACE;
  const left = stringVar(manifest, vars, 'side') !== 'right';
  const cardX = left ? 0.22 : 0.78;
  return [
    shapeSpec({
      name: 'Feature card',
      pathData: createRectShape(420, 220, 20),
      shapeKind: 'rect',
      durationMs,
      fill: surface,
      stroke: accent,
      x: cardX,
      y: 0.5,
    }),
    shapeSpec({
      name: 'Feature accent rule',
      pathData: createRectShape(320, 4, 2),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: cardX,
      y: 0.36,
    }),
    textSpec({
      name: stringVar(manifest, vars, 'title') || 'Feature',
      text: stringVar(manifest, vars, 'title'),
      durationMs,
      fontSize: 34,
      color: '#ffffff',
      x: cardX,
      y: 0.43,
    }),
    textSpec({
      name: 'Feature body',
      text: stringVar(manifest, vars, 'body'),
      durationMs,
      fontSize: 22,
      color: MUTED,
      x: cardX,
      y: 0.51,
    }),
  ];
}

function materializeProgressBar(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const progress = fractionVar(manifest, vars, 'progress', 0.6);
  const segments = 5;
  const filled = Math.round(progress * segments);

  const items: PrimitiveClipSpec[] = [
    textSpec({
      name: 'Progress label',
      text: stringVar(manifest, vars, 'label'),
      durationMs,
      fontSize: 24,
      color: MUTED,
      x: 0.5,
      y: 0.8,
    }),
  ];
  for (let index = 0; index < segments; index += 1) {
    items.push(
      shapeSpec({
        name: `Progress segment ${index + 1}`,
        pathData: createRectShape(72, 12, 6),
        shapeKind: 'rect',
        durationMs,
        fill: index < filled ? accent : '#334155',
        stroke: index < filled ? accent : '#334155',
        x: 0.5 + (index - (segments - 1) / 2) * 0.078,
        y: 0.88,
      }),
    );
  }
  return items;
}

function materializeQuoteCard(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const textColor = stringVar(manifest, vars, 'textColor') || '#ffffff';
  return [
    shapeSpec({
      name: 'Quote accent rule',
      pathData: createRectShape(6, 140, 3),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: 0.16,
      y: 0.48,
    }),
    textSpec({
      name: 'Quote',
      text: stringVar(manifest, vars, 'quote'),
      durationMs,
      fontSize: 44,
      color: textColor,
      align: 'left',
      x: 0.2,
      y: 0.4,
    }),
    textSpec({
      name: 'Quote attribution',
      text: stringVar(manifest, vars, 'attribution'),
      durationMs,
      fontSize: 24,
      color: MUTED,
      align: 'left',
      x: 0.2,
      y: 0.58,
    }),
  ];
}

function materializeBeforeAfter(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): PrimitiveClipSpec[] {
  const durationMs = durationOf(manifest, vars);
  const accent = stringVar(manifest, vars, 'accent') || '#6366f1';
  const split = fractionVar(manifest, vars, 'split', 0.5);
  return [
    shapeSpec({
      name: 'Before/after divider',
      pathData: createRectShape(4, 620, 2),
      shapeKind: 'rect',
      durationMs,
      fill: accent,
      stroke: accent,
      x: split,
      y: 0.5,
    }),
    textSpec({
      name: 'Before label',
      text: stringVar(manifest, vars, 'beforeLabel'),
      durationMs,
      fontSize: 28,
      color: MUTED,
      x: split / 2,
      y: 0.12,
    }),
    textSpec({
      name: 'After label',
      text: stringVar(manifest, vars, 'afterLabel'),
      durationMs,
      fontSize: 28,
      color: accent,
      x: split + (1 - split) / 2,
      y: 0.12,
    }),
  ];
}

// ── Dispatch ─────────────────────────────────────────────────────────────────

const RECIPES: Record<
  string,
  (manifest: PrimitiveManifest, vars: Record<string, unknown>) => PrimitiveClipSpec[]
> = {
  'recipe/effect': materializeEffect,
  'recipe/zoom': materializeZoom,
  'recipe/text': materializeText,
  'recipe/shape': materializeShape,
  'recipe/chapter-card': materializeChapterCard,
  'recipe/lower-third': materializeLowerThird,
  'recipe/cta-close': materializeCtaClose,
  'recipe/logo-close': materializeLogoClose,
  'recipe/step-counter': materializeStepCounter,
  'recipe/callout-card': materializeCalloutCard,
  'recipe/title-opener': materializeTitleOpener,
  'recipe/feature-spotlight': materializeFeatureSpotlight,
  'recipe/progress-bar': materializeProgressBar,
  'recipe/quote-card': materializeQuoteCard,
  'recipe/before-after': materializeBeforeAfter,
};

export function materializePrimitive(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): MaterializeResult {
  if (manifest.kind !== 'recipe' && manifest.kind !== 'template') {
    return {
      success: false,
      error: `Primitive ${manifest.id} is a ${manifest.kind} primitive; only recipes and templates materialise into clips`,
    };
  }

  if (manifest.kind === 'template') {
    try {
      const items = materializeTemplate(manifest, vars, new Set());
      if (items.length === 0) {
        return { success: false, error: `Template ${manifest.id} produced no clips` };
      }
      return { success: true, primitive: { manifest, items } };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const recipe = RECIPES[manifest.execution.entry];
  if (!recipe) {
    return {
      success: false,
      error: `No recipe materialiser for "${manifest.execution.entry}" (${manifest.id})`,
    };
  }

  let items: PrimitiveClipSpec[];
  try {
    items = recipe(manifest, vars);
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (items.length === 0) {
    return { success: false, error: `Primitive ${manifest.id} produced no clips` };
  }

  return { success: true, primitive: { manifest, items } };
}

function materializeTemplate(
  template: PrimitiveManifest,
  vars: Record<string, unknown>,
  ancestry: Set<string>,
): PrimitiveClipSpec[] {
  if (ancestry.has(template.id)) {
    throw new Error(`Template composition cycle detected at ${template.id}`);
  }
  const nextAncestry = new Set(ancestry);
  nextAncestry.add(template.id);
  const registry = getPrimitiveRegistry();
  const items: PrimitiveClipSpec[] = [];

  for (const component of template.composition ?? []) {
    const child = registry.get(component.primitiveId, component.primitiveVersion);
    if (!child) {
      throw new Error(
        `Template ${template.title} requires ${component.primitiveId}@${component.primitiveVersion}, which is not installed.`,
      );
    }
    if (child.id === template.id || nextAncestry.has(child.id)) {
      throw new Error(`Template composition cycle detected at ${child.id}`);
    }

    const childOverrides: Record<string, unknown> = { ...component.vars };
    for (const [childVariable, parentVariable] of Object.entries(component.bindings)) {
      if (!Object.prototype.hasOwnProperty.call(vars, parentVariable)) {
        throw new Error(
          `Template ${template.title} binds ${childVariable} to missing variable ${parentVariable}.`,
        );
      }
      childOverrides[childVariable] = vars[parentVariable];
    }
    if (component.durationMs !== undefined) {
      childOverrides.durationMs = component.durationMs;
    }

    const resolved = resolvePrimitiveVars(child, childOverrides);
    if (resolved.unknown.length || resolved.invalid.length) {
      throw new Error(
        `Template component ${child.title} has invalid settings: ${[...resolved.unknown, ...resolved.invalid].join('; ')}`,
      );
    }

    const durationMs = Math.max(
      100,
      Math.round(
        component.durationMs ??
          (typeof resolved.vars.durationMs === 'number'
            ? resolved.vars.durationMs
            : child.durationMs),
      ),
    );
    let childItems: PrimitiveClipSpec[];

    if (child.kind === 'template') {
      childItems = materializeTemplate(child, resolved.vars, nextAncestry);
    } else if (child.kind === 'recipe') {
      const result = materializePrimitive(child, resolved.vars);
      if (!result.success) throw new Error(result.error);
      childItems = result.primitive.items;
    } else {
      if (child.kind === 'native' && !getNativePrimitiveHandler(child.execution.entry)) {
        throw new Error(`No native renderer registered for ${child.execution.entry}.`);
      }
      if (child.kind === 'code' && !hasCodePrimitiveSource(child.execution.entry)) {
        throw new Error(`No sandboxed source registered for ${child.execution.entry}.`);
      }
      childItems = [{
        trackType: 'overlays',
        itemType: 'primitive',
        name: child.title,
        startMs: 0,
        durationMs,
        color: '#6366f1',
        payload: {
          primitive: {
            primitiveId: child.id,
            primitiveVersion: child.version,
            vars: resolved.vars,
          },
        },
      }];
    }

    for (const item of childItems) {
      const startMs = component.startMs + item.startMs;
      if (startMs + item.durationMs > template.durationMs) {
        throw new Error(
          `Template component ${child.title} extends beyond ${template.title}'s ${template.durationMs} ms duration.`,
        );
      }
      items.push({ ...item, startMs });
    }
  }
  return items;
}
