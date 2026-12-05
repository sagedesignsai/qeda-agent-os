/**
 * lib/studio/primitives/builtin-pack.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * `qeda.core` — the compiled-in primitive pack.
 *
 * Everything the app already renders is exposed here through one contract, so
 * the content dock, the agent and (later) packs all address the same shelf:
 *
 *   - canvas effects        (`effects/catalog.ts` + `effects/params.ts`)
 *   - kinetic zooms         (`effects/zoom-presets.ts`)
 *   - text styles           (previously hand-listed in `StudioTextTab`)
 *   - vector shapes         (`shapes/presets.ts`)
 *   - product-demo recipes  (chapter cards, lower thirds, CTA closes, …)
 *
 * Catalog-derived primitives reuse their existing renderer: they are `recipe`
 * primitives that materialise into ordinary clips, so nothing about preview or
 * export changes until the native render tier lands.
 *
 * Manifests are parsed at module load; a malformed built-in fails tests loudly
 * instead of half-working at runtime.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { STUDIO_EFFECTS } from '../effects/catalog';
import type { StudioEffectType } from '../types';
import { STUDIO_ZOOM_PRESETS } from '../effects/zoom-presets';
import { registerBuiltinCodePrimitives } from './code/builtin-sources';
import {
  parsePrimitiveManifest,
  type PrimitiveCategory,
  type PrimitiveKind,
  type PrimitiveLayer,
  type PrimitiveManifest,
  type PrimitivePack,
  type PrimitiveSpace,
  type PrimitiveVariable,
} from './manifest';

export const CORE_PACK_ID = 'qeda.core';
const CORE_VERSION = '1.0.0';

// ── Variable builders ────────────────────────────────────────────────────────

function percentVar(
  id: string,
  label: string,
  value: number,
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return {
    id,
    label,
    type: 'percent',
    default: value,
    min: 0,
    max: 100,
    step: 1,
    ...extra,
  };
}

function numberVar(
  id: string,
  label: string,
  value: number,
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'number', default: value, ...extra };
}

function colorVar(
  id: string,
  label: string,
  value: string,
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'color', default: value, ...extra };
}

function textVar(
  id: string,
  label: string,
  value: string,
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'text', default: value, ...extra };
}

function stringVar(
  id: string,
  label: string,
  value: string,
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'string', default: value, ...extra };
}

function timeVar(value: number): PrimitiveVariable {
  return {
    id: 'durationMs',
    label: 'Duration',
    type: 'time',
    default: value,
    min: 100,
    max: 600_000,
    step: 100,
    group: 'Timing',
  };
}

function enumVar(
  id: string,
  label: string,
  value: string,
  options: Array<{ value: string; label: string }>,
): PrimitiveVariable {
  return { id, label, type: 'enum', default: value, options };
}

function booleanVar(
  id: string,
  label: string,
  value: boolean,
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'boolean', default: value, ...extra };
}

function rectVar(
  id: string,
  label: string,
  value: { x: number; y: number; width: number; height: number },
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'rect', default: value, ...extra };
}

function listVar(
  id: string,
  label: string,
  value: string[],
  extra: Partial<PrimitiveVariable> = {},
): PrimitiveVariable {
  return { id, label, type: 'list', default: value, ...extra };
}

interface ManifestInput {
  slug: string;
  title: string;
  description: string;
  kind?: PrimitiveKind;
  category: PrimitiveCategory;
  tags: string[];
  durationMs: number;
  useWhen: string;
  avoidWhen: string;
  pairsWith?: string[];
  variables: PrimitiveVariable[];
  entry: string;
  files?: string[];
  preset?: string;
  capabilities?: PrimitiveManifest['capabilities'];
  space?: PrimitiveSpace;
  layer?: PrimitiveLayer;
  composition?: PrimitiveManifest['composition'];
}

function manifest(input: ManifestInput): PrimitiveManifest {
  return parsePrimitiveManifest({
    schemaVersion: 1,
    id: `${CORE_PACK_ID}/${input.slug}`,
    version: CORE_VERSION,
    kind: input.kind ?? 'recipe',
    category: input.category,
    title: input.title,
    description: input.description,
    tags: input.tags,
    durationMs: input.durationMs,
    aspects: ['16:9', '9:16', '1:1', '4:3'],
    variables: input.variables,
    composition: input.composition,
    useWhen: input.useWhen,
    avoidWhen: input.avoidWhen,
    pairsWith: input.pairsWith,
    capabilities: input.capabilities ?? {},
    execution: {
      entry: input.entry,
      ...(input.files?.length ? { files: input.files } : {}),
      ...(input.preset ? { preset: input.preset } : {}),
    },
    license: 'MIT',
    author: 'Qeda',
    space: input.space ?? 'content',
    ...(input.layer ? { layer: input.layer } : {}),
  });
}

// ── Effects ──────────────────────────────────────────────────────────────────

const EFFECT_CURATION: Record<
  StudioEffectType,
  { useWhen: string; avoidWhen: string; tags: string[] }
> = {
  spotlight: {
    useWhen:
      'One control or panel should own attention while the rest of the interface recedes.',
    avoidWhen:
      'The whole screen matters, or the frame is already dark enough to lose detail.',
    tags: ['focus', 'attention', 'dim'],
  },
  'neon-glow': {
    useWhen:
      'A dark brand surface needs energy behind the recording — a hook, title beat or launch moment.',
    avoidWhen:
      'The recording is bright, or text sits close to the window edge where bloom hurts legibility.',
    tags: ['brand', 'energy', 'launch'],
  },
  vignette: {
    useWhen: 'Footage needs a filmic frame and a softer, more directed edge.',
    avoidWhen:
      'The UI reaches the frame edges, or the look should stay flat and technical.',
    tags: ['film', 'edge', 'cinematic'],
  },
  'film-grain': {
    useWhen: 'A warm analogue texture sells a cinematic or nostalgic beat.',
    avoidWhen: 'Crisp product text must stay perfectly legible.',
    tags: ['film', 'texture', 'nostalgic'],
  },
  scanlines: {
    useWhen: 'A retro, terminal or cyber beat calls for CRT texture.',
    avoidWhen: 'Small UI text needs maximum clarity.',
    tags: ['retro', 'crt', 'terminal'],
  },
  'color-grade': {
    useWhen:
      'A consistent look must be established across mixed footage and screenshots.',
    avoidWhen: 'Brand colours must remain untouched for accuracy.',
    tags: ['colour', 'look', 'consistency'],
  },
  'chroma-key': {
    useWhen: 'A flat synthetic backdrop (green/blue) must be removed.',
    avoidWhen: 'The source has no uniform key colour.',
    tags: ['keying', 'green-screen', 'composite'],
  },
  'motion-blur': {
    useWhen: 'A whip-pan or fast transition needs speed and direction.',
    avoidWhen: 'The playhead holds still on readable content.',
    tags: ['motion', 'speed', 'transition'],
  },
};

function effectManifests(): PrimitiveManifest[] {
  return STUDIO_EFFECTS.map((effect) => {
    const curation = EFFECT_CURATION[effect.type];

    // Effect clips persist intensity and time only; per-effect parameters live
    // on the clip-attached effect system, so they are not exposed here until
    // the recipe can carry them through the timeline projection.
    return manifest({
      slug: `effect-${effect.type}`,
      title: effect.label,
      description: effect.description,
      category: 'effect',
      tags: ['effect', effect.category.toLowerCase(), ...curation.tags],
      durationMs: effect.defaultDurationMs,
      useWhen: curation.useWhen,
      avoidWhen: curation.avoidWhen,
      entry: 'recipe/effect',
      preset: effect.type,
      variables: [
        percentVar('intensity', 'Intensity', Math.round(effect.defaultIntensity * 100)),
        timeVar(effect.defaultDurationMs),
      ],
      pairsWith: ['qeda.core/zoom-focus-15'],
    });
  });
}

// ── Kinetic zooms ────────────────────────────────────────────────────────────

const ZOOM_CURATION: Record<string, string> = {
  'zoom-focus-15':
    'A detail moment deserves emphasis without disorienting the viewer.',
  'zoom-macro-20':
    'A small control, value or result must be unmistakable for a beat.',
  'zoom-pan-left':
    'The action sits in the left third and a gentle dolly keeps it framed.',
  'zoom-pan-right':
    'The action sits in the right third and a gentle dolly keeps it framed.',
  'zoom-feature-push':
    'A control or result deserves a close look, then the viewer needs the full interface back.',
};

function zoomManifests(): PrimitiveManifest[] {
  return STUDIO_ZOOM_PRESETS.map((preset) =>
    manifest({
      slug: preset.id,
      title: preset.label,
      description: preset.description,
      category: 'motion',
      tags: ['zoom', 'camera', 'emphasis'],
      durationMs: preset.durationMs,
      useWhen:
        ZOOM_CURATION[preset.id] ??
        'A moment in the recording needs camera emphasis.',
      avoidWhen:
        'The viewer needs the full interface for context, or the clip is already keyframed.',
      entry: 'recipe/zoom',
      preset: preset.id,
      variables: [
        numberVar('scale', 'Zoom scale', preset.scale, {
          min: 1,
          max: 4,
          step: 0.05,
        }),
        percentVar('targetX', 'Focus X', Math.round(preset.targetX * 100)),
        percentVar('targetY', 'Focus Y', Math.round(preset.targetY * 100)),
        timeVar(preset.durationMs),
      ],
    }),
  );
}

// ── Text styles ──────────────────────────────────────────────────────────────

interface TextStyleSeed {
  slug: string;
  title: string;
  description: string;
  text: string;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
  durationMs: number;
  tags: string[];
  useWhen: string;
  avoidWhen: string;
}

const TEXT_STYLES: TextStyleSeed[] = [
  {
    slug: 'text-heading',
    title: 'Primary Heading',
    description: 'Centred, tight headline for openers and chapter breaks.',
    text: 'Major Headline',
    fontSize: 88,
    color: '#ffffff',
    align: 'center',
    durationMs: 3000,
    tags: ['heading', 'title', 'opener'],
    useWhen: 'The video opens, or a new section starts with a single claim.',
    avoidWhen: 'The frame already carries UI the viewer must read.',
  },
  {
    slug: 'text-subheading',
    title: 'Subheading',
    description: 'Smaller accent line that supports a heading.',
    text: 'Feature Subtitle',
    fontSize: 44,
    color: '#a5b4fc',
    align: 'center',
    durationMs: 3000,
    tags: ['subheading', 'support', 'accent'],
    useWhen: 'A heading needs a clarifying second line.',
    avoidWhen: 'There is no headline to support.',
  },
  {
    slug: 'text-body',
    title: 'Body Annotation',
    description: 'Readable explanatory note for on-screen context.',
    text: 'Add an explanatory note here.',
    fontSize: 32,
    color: '#e2e8f0',
    align: 'left',
    durationMs: 3500,
    tags: ['body', 'annotation', 'note'],
    useWhen: 'A step or decision needs one sentence of explanation.',
    avoidWhen: 'Narration already covers the point.',
  },
  {
    slug: 'text-lower-third',
    title: 'Lower Third Badge',
    description: 'Name/role bar anchored to the lower left.',
    text: 'Lead Developer • Architecture',
    fontSize: 36,
    color: '#ffffff',
    align: 'left',
    durationMs: 4000,
    tags: ['lower-third', 'name', 'role'],
    useWhen: 'A person, team or feature needs an identifying bar.',
    avoidWhen: 'Captions already occupy the lower third.',
  },
  {
    slug: 'text-gradient-banner',
    title: 'Gradient Callout',
    description: 'Short launch/announcement line with an accent capsule.',
    text: 'New Feature Released',
    fontSize: 40,
    color: '#ffffff',
    align: 'center',
    durationMs: 3000,
    tags: ['badge', 'announcement', 'launch'],
    useWhen: 'A launch or release deserves a single punchy callout.',
    avoidWhen: 'The message needs more than a few words.',
  },
  {
    slug: 'text-callout-pill',
    title: 'Minimal Notification',
    description: 'Quiet tip or hint line for tutorials.',
    text: 'Quick tip: use CMD+K to search',
    fontSize: 28,
    color: '#e2e8f0',
    align: 'left',
    durationMs: 3000,
    tags: ['tip', 'hint', 'tutorial'],
    useWhen: 'A tutorial beat benefits from an unobtrusive hint.',
    avoidWhen: 'The hint competes with the action being demonstrated.',
  },
  {
    slug: 'text-karaoke',
    title: 'Karaoke Subtitle',
    description: 'Bold caption line for narration-led beats.',
    text: 'Synchronized speech captioning',
    fontSize: 40,
    color: '#fde68a',
    align: 'center',
    durationMs: 2500,
    tags: ['caption', 'karaoke', 'narration'],
    useWhen: 'Narration carries the beat and captions must stay legible.',
    avoidWhen: 'There is no speech track to caption.',
  },
];

function textStyleManifests(): PrimitiveManifest[] {
  return TEXT_STYLES.map((style) =>
    manifest({
      slug: style.slug,
      title: style.title,
      description: style.description,
      category: 'typography',
      tags: ['text', ...style.tags],
      durationMs: style.durationMs,
      useWhen: style.useWhen,
      avoidWhen: style.avoidWhen,
      entry: 'recipe/text',
      preset: style.slug,
      variables: [
        textVar('text', 'Text', style.text, { multiline: true }),
        numberVar('fontSize', 'Font size', style.fontSize, {
          min: 12,
          max: 256,
          step: 1,
        }),
        colorVar('color', 'Colour', style.color),
        enumVar('align', 'Alignment', style.align, [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Center' },
          { value: 'right', label: 'Right' },
        ]),
        percentVar('x', 'Position X', 50),
        percentVar('y', 'Position Y', 50),
        timeVar(style.durationMs),
      ],
    }),
  );
}

// ── Shapes ───────────────────────────────────────────────────────────────────

const SHAPE_SEEDS = [
  {
    slug: 'shape-rect',
    title: 'Rectangle',
    description: 'Rounded rectangle/motif card or bar.',
    kind: 'rect',
    tags: ['rect', 'card', 'bar'],
    useWhen: 'A plain card, bar or block should frame other content.',
    avoidWhen: 'The frame needs an organic or branded mark.',
  },
  {
    slug: 'shape-circle',
    title: 'Circle',
    description: 'Circular badge, dot or highlight ring.',
    kind: 'circle',
    tags: ['circle', 'badge', 'dot'],
    useWhen: 'A badge, counter dot or soft highlight is needed.',
    avoidWhen: 'The content is rectangular and needs alignment.',
  },
  {
    slug: 'shape-arrow',
    title: 'Arrow',
    description: 'Directional pointer for a step or relationship.',
    kind: 'arrow',
    tags: ['arrow', 'pointer', 'direction'],
    useWhen: 'Eye direction or sequence must be made explicit.',
    avoidWhen: 'The relationship is already obvious.',
  },
  {
    slug: 'shape-callout',
    title: 'Callout',
    description: 'Speech-bubble card pointing at a UI element.',
    kind: 'callout',
    tags: ['callout', 'bubble', 'tooltip'],
    useWhen: 'A UI element needs an attached spoken-style note.',
    avoidWhen: 'The note refers to the whole frame, not one element.',
  },
  {
    slug: 'shape-heart',
    title: 'Heart Motif',
    description: 'Soft organic motif for brand or reaction beats.',
    kind: 'path',
    tags: ['heart', 'motif', 'reaction'],
    useWhen: 'A warm, human reaction beat needs a simple motif.',
    avoidWhen: 'The product tone is strictly technical.',
  },
] as const;

function shapeManifests(): PrimitiveManifest[] {
  return SHAPE_SEEDS.map((seed) =>
    manifest({
      slug: seed.slug,
      title: seed.title,
      description: seed.description,
      category: 'shape',
      tags: ['shape', ...seed.tags],
      durationMs: 3000,
      useWhen: seed.useWhen,
      avoidWhen: seed.avoidWhen,
      entry: 'recipe/shape',
      preset: seed.kind,
      variables: [
        colorVar('fill', 'Fill', '#ffffff'),
        colorVar('stroke', 'Stroke', '#0f172a'),
        percentVar('x', 'Position X', 50),
        percentVar('y', 'Position Y', 50),
        numberVar('scale', 'Scale', 1, { min: 0.1, max: 8, step: 0.05 }),
        numberVar('rotation', 'Rotation', 0, {
          min: -180,
          max: 180,
          step: 1,
        }),
        timeVar(3000),
      ],
    }),
  );
}

// ── Product-demo recipes ─────────────────────────────────────────────────────

const ACCENT = '#6366f1';
const SURFACE = '#0f172a';

function recipeManifests(): PrimitiveManifest[] {
  const sidebarOptions = [
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
  ];

  return [
    manifest({
      slug: 'chapter-card',
      title: 'Chapter Card',
      description:
        'Full-frame title break: kicker, headline and accent rule between demo sections.',
      category: 'template',
      tags: ['chapter', 'section', 'title', 'break'],
      durationMs: 2500,
      useWhen: 'A demo moves between problems, features or acts and needs a breath.',
      avoidWhen: 'The video is shorter than about fifteen seconds.',
      pairsWith: ['qeda.core/lower-third', 'qeda.core/cta-close'],
      entry: 'recipe/chapter-card',
      variables: [
        textVar('kicker', 'Kicker', 'Chapter 01', { group: 'Copy' }),
        textVar('title', 'Title', 'Connect your workspace', { group: 'Copy' }),
        colorVar('accent', 'Accent', ACCENT),
        colorVar('textColor', 'Text colour', '#ffffff'),
        timeVar(2500),
      ],
    }),
    manifest({
      slug: 'lower-third',
      title: 'Lower Third',
      description:
        'Headline and subline bar with an accent rule, anchored to the lower corner.',
      category: 'product-demo',
      tags: ['lower-third', 'name', 'role', 'feature'],
      durationMs: 4000,
      useWhen: 'A speaker, feature or team needs an identifying bar while the UI plays.',
      avoidWhen: 'Captions already occupy the lower third.',
      pairsWith: ['qeda.core/chapter-card', 'qeda.core/callout-card'],
      entry: 'recipe/lower-third',
      variables: [
        textVar('headline', 'Headline', 'Ada Lovelace', { group: 'Copy' }),
        textVar('subline', 'Subline', 'Staff Engineer · Platform', { group: 'Copy' }),
        colorVar('accent', 'Accent', ACCENT),
        enumVar('position', 'Corner', 'left', sidebarOptions),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'cta-close',
      title: 'CTA Close',
      description: 'Oversized action line with a button capsule, held still to close.',
      category: 'product-demo',
      tags: ['cta', 'close', 'button', 'outro'],
      durationMs: 3500,
      useWhen: 'The demo ends and the viewer needs one clear next action.',
      avoidWhen: 'The video is a mid-funnel walkthrough with no single action.',
      pairsWith: ['qeda.core/logo-close', 'qeda.core/chapter-card'],
      entry: 'recipe/cta-close',
      variables: [
        textVar('actionLine', 'Action line', 'Ship your next demo today', { group: 'Copy' }),
        textVar('buttonLabel', 'Button label', 'Get started', { group: 'Copy' }),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'logo-close',
      title: 'Logo Close',
      description: 'Wordmark with tagline and URL, settling into a quiet end card.',
      category: 'product-demo',
      tags: ['logo', 'outro', 'end-card', 'brand'],
      durationMs: 3000,
      useWhen: 'A branded end card should hold after the last demo beat.',
      avoidWhen: 'The brand mark is already on screen for the whole video.',
      pairsWith: ['qeda.core/cta-close'],
      entry: 'recipe/logo-close',
      variables: [
        textVar('wordmark', 'Wordmark', 'QEDA', { group: 'Copy' }),
        textVar('tagline', 'Tagline', 'Describe the goal. Approve the work.', {
          group: 'Copy',
        }),
        stringVar('url', 'URL', 'qeda.app'),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(3000),
      ],
    }),
    manifest({
      slug: 'step-counter',
      title: 'Step Counter',
      description: 'Numbered step list that reveals one line at a time.',
      category: 'product-demo',
      tags: ['steps', 'onboarding', 'walkthrough', 'list'],
      durationMs: 6000,
      useWhen: 'A walkthrough has an ordered sequence the viewer should track.',
      avoidWhen: 'The steps are independent and order does not matter.',
      pairsWith: ['qeda.core/callout-card', 'qeda.core/progress-bar'],
      entry: 'recipe/step-counter',
      variables: [
        {
          id: 'steps',
          label: 'Steps',
          type: 'list',
          default: ['Connect your account', 'Import a project', 'Share the result'],
          group: 'Copy',
        },
        colorVar('accent', 'Accent', ACCENT),
        percentVar('x', 'Position X', 12),
        percentVar('y', 'Top position', 24),
        timeVar(6000),
      ],
    }),
    manifest({
      slug: 'callout-card',
      title: 'Callout Card',
      description:
        'Side card with an accent rule, attached to the edge of the interface.',
      category: 'product-demo',
      tags: ['callout', 'annotation', 'card', 'feature'],
      durationMs: 3500,
      useWhen: 'A specific UI area needs a short explanatory card beside it.',
      avoidWhen: 'The explanation covers the whole interface.',
      pairsWith: ['qeda.core/lower-third', 'qeda.core/feature-spotlight'],
      entry: 'recipe/callout-card',
      variables: [
        textVar('title', 'Title', 'Live preview', { group: 'Copy' }),
        textVar('body', 'Body', 'Every edit renders instantly, frame-accurate.', {
          group: 'Copy',
        }),
        colorVar('accent', 'Accent', ACCENT),
        enumVar('side', 'Side', 'right', sidebarOptions),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'title-opener',
      title: 'Title Opener',
      description: 'Headline plus supporting line for the first beat of a video.',
      category: 'product-demo',
      tags: ['opener', 'title', 'hook', 'intro'],
      durationMs: 2500,
      useWhen: 'The video needs a hook before the recording starts.',
      avoidWhen: 'The recording already opens with a strong visual moment.',
      pairsWith: ['qeda.core/chapter-card'],
      entry: 'recipe/title-opener',
      variables: [
        textVar('title', 'Title', 'Meet the new Studio', { group: 'Copy' }),
        textVar('subtitle', 'Subtitle', 'Record, edit and export in one place', {
          group: 'Copy',
        }),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(2500),
      ],
    }),
    manifest({
      slug: 'feature-spotlight',
      title: 'Feature Spotlight',
      description: 'Dark card with title and body that sits beside a feature in use.',
      category: 'product-demo',
      tags: ['feature', 'card', 'spotlight', 'announcement'],
      durationMs: 4000,
      useWhen: 'One feature should be named and explained while it is demonstrated.',
      avoidWhen: 'Several features share the beat.',
      pairsWith: ['qeda.core/callout-card', 'qeda.core/lower-third'],
      entry: 'recipe/feature-spotlight',
      variables: [
        textVar('title', 'Title', 'Multi-track editing', { group: 'Copy' }),
        textVar('body', 'Body', 'Layer video, overlays and effects on one timeline.', {
          group: 'Copy',
        }),
        colorVar('accent', 'Accent', ACCENT),
        colorVar('surface', 'Card surface', SURFACE),
        enumVar('side', 'Side', 'left', sidebarOptions),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'progress-bar',
      title: 'Progress Bar',
      description: 'Labelled rail of five segments that fills to a percentage.',
      category: 'product-demo',
      tags: ['progress', 'status', 'utility', 'bar'],
      durationMs: 4000,
      useWhen: 'Progress or completion should be visible without narration.',
      avoidWhen: 'The value is not a percentage or the beat is too short to read.',
      pairsWith: ['qeda.core/step-counter'],
      entry: 'recipe/progress-bar',
      variables: [
        textVar('label', 'Label', 'Uploading project', { group: 'Copy' }),
        percentVar('progress', 'Progress', 60),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'quote-card',
      title: 'Quote Card',
      description: 'Pulled quote with attribution and an accent rule.',
      category: 'product-demo',
      tags: ['quote', 'testimonial', 'social-proof'],
      durationMs: 4000,
      useWhen: 'A testimonial or strong line of copy should pause the demo.',
      avoidWhen: 'There is no real quote to show.',
      pairsWith: ['qeda.core/chapter-card', 'qeda.core/cta-close'],
      entry: 'recipe/quote-card',
      variables: [
        textVar('quote', 'Quote', 'It turned a screen recording into a launch video.', {
          group: 'Copy',
          multiline: true,
        }),
        stringVar('attribution', 'Attribution', 'Maya Chen · Product Lead'),
        colorVar('accent', 'Accent', ACCENT),
        colorVar('textColor', 'Text colour', '#ffffff'),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'before-after',
      title: 'Before / After',
      description:
        'Two stacked states with BEFORE and AFTER labels for a comparison beat.',
      category: 'product-demo',
      tags: ['before', 'after', 'comparison', 'change'],
      durationMs: 5000,
      useWhen: 'A change should be shown as a clear before-and-after pair.',
      avoidWhen: 'The states are not meaningfully different.',
      pairsWith: ['qeda.core/feature-spotlight'],
      entry: 'recipe/before-after',
      variables: [
        textVar('beforeLabel', 'Before label', 'Before', { group: 'Copy' }),
        textVar('afterLabel', 'After label', 'After', { group: 'Copy' }),
        colorVar('accent', 'Accent', ACCENT),
        percentVar('split', 'Split position', 50),
        timeVar(5000),
      ],
    }),
  ];
}

// ── Native primitives (tier 2) ───────────────────────────────────────────────

function nativeManifests(): PrimitiveManifest[] {
  return [
    manifest({
      slug: 'native-titlecard-lockup',
      title: 'Titlecard Lockup',
      description:
        'A composed title beat: small kicker, confident wordmark, drawn rule and a quiet closing label.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'lockup', 'intro', 'wordmark', 'gsap', 'native'],
      durationMs: 4000,
      useWhen: 'A launch or chapter needs a deliberate, editorial title moment.',
      avoidWhen: 'The title needs to follow a long paragraph or wrap across multiple lines.',
      pairsWith: ['qeda.core/native-per-word-rise', 'qeda.core/native-marker-highlight'],
      entry: 'native/titlecard-lockup',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('wordmark', 'Title', 'A NEW CHAPTER', { group: 'Copy' }),
        textVar('kicker', 'Kicker', 'INTRODUCING', { group: 'Copy' }),
        textVar('label', 'Closing label', 'MADE TO MOVE', { group: 'Copy' }),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        enumVar('rule', 'Accent rule', 'show', [
          { value: 'show', label: 'Show' },
          { value: 'hide', label: 'Hide' },
        ]),
        colorVar('accent', 'Accent', '#818cf8'),
        percentVar('size', 'Title size', 17),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'native-per-word-rise',
      title: 'Per-Word Rise',
      description:
        'A phrase assembles from its individual words, each rising into place on a GSAP stagger.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'kinetic', 'words', 'stagger', 'reveal', 'gsap', 'native'],
      durationMs: 3500,
      useWhen: 'A short line should arrive with a paced, word-by-word reveal.',
      avoidWhen: 'The copy is a sentence that needs to remain visible for reading.',
      pairsWith: ['qeda.core/native-titlecard-lockup', 'qeda.core/native-kinetic-word-swap'],
      entry: 'native/per-word-rise',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Phrase', 'WORDS IN MOTION', { group: 'Copy' }),
        enumVar('split', 'Reveal by', 'word', [
          { value: 'word', label: 'Word' },
          { value: 'char', label: 'Character' },
        ]),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Text colour', '#a5b4fc'),
        percentVar('size', 'Type size', 13),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-kinetic-word-swap',
      title: 'Kinetic Word Swap',
      description:
        'A steady headline holds its prefix while a vertical word slot cycles through alternatives.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'kinetic', 'swap', 'words', 'loop', 'gsap', 'native'],
      durationMs: 4000,
      useWhen: 'One headline should communicate several related benefits in sequence.',
      avoidWhen: 'Each word needs a different layout or supporting copy.',
      pairsWith: ['qeda.core/native-per-word-rise', 'qeda.core/native-scramble-reveal'],
      entry: 'native/kinetic-word-swap',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('prefix', 'Before the words', 'Make', { group: 'Copy' }),
        textVar('options', 'Words (comma separated)', 'faster,smarter,together', { group: 'Copy' }),
        textVar('suffix', 'After the words', '', { group: 'Copy' }),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Active word', '#a5b4fc'),
        percentVar('size', 'Type size', 12),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'native-scramble-reveal',
      title: 'Scramble Reveal',
      description:
        'Characters resolve from a deterministic glyph field into a clean title or terminal-style readout.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'reveal', 'scramble', 'terminal', 'gsap', 'native'],
      durationMs: 3000,
      useWhen: 'A reveal should feel digital or coded while staying legible and frame accurate.',
      avoidWhen: 'The title should feel quiet, human or purely typographic.',
      pairsWith: ['qeda.core/native-kinetic-word-swap', 'qeda.core/native-titlecard-lockup'],
      entry: 'native/scramble-reveal',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Title', 'MAKE IT CLEAR', { group: 'Copy' }),
        enumVar('style', 'Treatment', 'clean', [
          { value: 'clean', label: 'Clean type' },
          { value: 'terminal', label: 'Terminal panel' },
        ]),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Reveal colour', '#a5b4fc'),
        percentVar('size', 'Type size', 13),
        timeVar(3000),
      ],
    }),
    manifest({
      slug: 'native-marker-highlight',
      title: 'Marker Highlight',
      description:
        'A phrase lands, then a hand-drawn marker stroke calls attention to the selected words.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'highlight', 'marker', 'underline', 'callout', 'gsap', 'native'],
      durationMs: 3500,
      useWhen: 'A single phrase needs emphasis without turning into a full title card.',
      avoidWhen: 'Several words compete for emphasis or the phrase is too long to scan.',
      pairsWith: ['qeda.core/native-titlecard-lockup', 'qeda.core/native-per-word-rise'],
      entry: 'native/marker-highlight',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Phrase', 'Make the next move', { group: 'Copy' }),
        textVar('emphasis', 'Words to mark', 'next', { group: 'Copy' }),
        enumVar('style', 'Marker style', 'underline', [
          { value: 'underline', label: 'Underline' },
          { value: 'highlight', label: 'Highlight band' },
          { value: 'circle', label: 'Circle' },
          { value: 'scribble', label: 'Scribble' },
        ]),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Marker colour', '#a5b4fc'),
        percentVar('size', 'Type size', 12),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-headline-slam',
      title: 'Headline Slam',
      description:
        'A huge headline hits with an elastic landing, a quick impact shake and a fast upward exit.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'impact', 'slam', 'kinetic', 'headline', 'gsap', 'native'],
      durationMs: 3500,
      useWhen: 'A short hook should land with force before the footage takes over.',
      avoidWhen: 'The scene should feel soft, quiet or documentary-like.',
      pairsWith: ['qeda.core/native-prism-echo', 'qeda.core/native-spectrum-sweep'],
      entry: 'native/headline-slam',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Headline', 'Ship it today', { group: 'Copy' }),
        numberVar('accentWord', 'Accent word index', 1, { min: 0, max: 12, step: 1 }),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Accent word', '#a5b4fc'),
        percentVar('size', 'Type size', 16),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-prism-echo',
      title: 'Prism Echo',
      description:
        'Two chromatic afterimages pull into a crisp title, then drift away at the end of the beat.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'echo', 'chromatic', 'parallax', 'depth', 'gsap', 'native'],
      durationMs: 4000,
      useWhen: 'A title needs dimensional colour and a subtle motion-trail feel.',
      avoidWhen: 'Text must stay perfectly neutral or small enough for detailed reading.',
      pairsWith: ['qeda.core/native-headline-slam', 'qeda.core/native-orbit-type'],
      entry: 'native/prism-echo',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Title', 'Afterimage', { group: 'Copy' }),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'First echo', '#67e8f9'),
        colorVar('accent2', 'Second echo', '#f0abfc'),
        numberVar('depth', 'Echo distance', 26, { min: 4, max: 48, step: 1 }),
        percentVar('size', 'Type size', 15),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'native-spectrum-sweep',
      title: 'Spectrum Sweep',
      description:
        'A narrow band of colour and light travels through a bold title in one controlled pass.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'shimmer', 'sweep', 'gradient', 'light', 'gsap', 'native'],
      durationMs: 3500,
      useWhen: 'A finished title needs one polished light pass to catch the eye.',
      avoidWhen: 'The text already uses gradients or high contrast colour changes.',
      pairsWith: ['qeda.core/native-titlecard-lockup', 'qeda.core/native-headline-slam'],
      entry: 'native/spectrum-sweep',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Title', 'Light finds its way', { group: 'Copy' }),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Sweep colour', '#a5b4fc'),
        percentVar('size', 'Type size', 15),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-orbit-type',
      title: 'Orbit Type',
      description:
        'Individual characters orbit around the frame and snap into a clean, centered line.',
      kind: 'native',
      category: 'typography',
      tags: ['title', 'orbit', 'letters', 'kinetic', 'assemble', 'gsap', 'native'],
      durationMs: 4000,
      useWhen: 'An opening title should assemble from motion before settling into a readable line.',
      avoidWhen: 'The phrase is long or needs to wrap onto several lines.',
      pairsWith: ['qeda.core/native-prism-echo', 'qeda.core/native-titlecard-lockup'],
      entry: 'native/orbit-type',
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Title', 'OUT OF THE ORDINARY', { group: 'Copy' }),
        enumVar('font', 'Typeface', 'sans', [
          { value: 'sans', label: 'Sans serif' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace' },
        ]),
        colorVar('accent', 'Center letter', '#c4b5fd'),
        percentVar('size', 'Type size', 12),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'native-browser-stage',
      title: 'Browser / App Stage',
      description:
        'Token-native browser, window or phone stage around the recording.',
      kind: 'native',
      category: 'product-demo',
      tags: ['stage', 'browser', 'device', 'chrome', 'native'],
      durationMs: 5000,
      useWhen: 'The recording needs clean browser, window or mobile framing behind the capture.',
      avoidWhen: 'The capture already sits inside a global device frame.',
      pairsWith: ['qeda.core/native-anchored-callout', 'qeda.core/native-click-ripple'],
      entry: 'native/browser-stage',
      space: 'content',
      layer: 'background',
      variables: [
        enumVar('chrome', 'Frame style', 'browser', [
          { value: 'browser', label: 'Browser' },
          { value: 'window', label: 'Desktop window' },
          { value: 'phone', label: 'Phone' },
        ]),
        stringVar('title', 'Address bar title', 'app.qeda.dev'),
        colorVar('accent', 'Accent', ACCENT),
        colorVar('surface', 'Surface', SURFACE),
        booleanVar('shadow', 'Drop shadow', true),
        timeVar(5000),
      ],
    }),
    manifest({
      slug: 'native-cursor-emphasis',
      title: 'Cursor Emphasis',
      description:
        'Spotlighted vector cursor that glides to a target, clicks and settles.',
      kind: 'native',
      category: 'product-demo',
      tags: ['cursor', 'pointer', 'click', 'demo', 'native'],
      durationMs: 2500,
      useWhen: 'The viewer needs to follow where the cursor moves and clicks next.',
      avoidWhen: 'The raw screen recording cursor is already clearly highlighted.',
      pairsWith: ['qeda.core/native-click-ripple', 'qeda.core/native-focus-dim'],
      entry: 'native/cursor-emphasis',
      space: 'screen',
      layer: 'overlay',
      capabilities: { recordingAware: true },
      variables: [
        percentVar('startX', 'Start X', 30),
        percentVar('startY', 'Start Y', 65),
        percentVar('targetX', 'Target X', 55),
        percentVar('targetY', 'Target Y', 45),
        percentVar('clickAt', 'Click timing', 65),
        numberVar('scale', 'Cursor scale', 1.4, { min: 0.6, max: 3, step: 0.1 }),
        enumVar('cursorStyle', 'Style', 'pointer', [
          { value: 'pointer', label: 'Crisp pointer' },
          { value: 'spotlight', label: 'Spotlight halo' },
        ]),
        stringVar('label', 'Optional label', ''),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(2500),
      ],
    }),
    manifest({
      slug: 'native-click-ripple',
      title: 'Click Ripple',
      description:
        'Concentric expanding rings and press pulse at a UI interaction point.',
      kind: 'native',
      category: 'product-demo',
      tags: ['click', 'ripple', 'interaction', 'native'],
      durationMs: 1200,
      useWhen: 'An important button click or selection needs unmistakable visual feedback.',
      avoidWhen: 'Rapid typing or scrolling occurs without discrete clicks.',
      pairsWith: ['qeda.core/native-cursor-emphasis', 'qeda.core/zoom-focus-15'],
      entry: 'native/click-ripple',
      space: 'screen',
      layer: 'overlay',
      capabilities: { recordingAware: true },
      variables: [
        percentVar('targetX', 'Target X', 50),
        percentVar('targetY', 'Target Y', 50),
        numberVar('radius', 'Max radius (px)', 48, { min: 16, max: 160, step: 4 }),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(1200),
      ],
    }),
    manifest({
      slug: 'native-anchored-callout',
      title: 'Anchored Callout',
      description:
        'Zoom-compensated label card anchored to a normalized UI bounding box.',
      kind: 'native',
      category: 'product-demo',
      tags: ['callout', 'annotation', 'anchored', 'arrow', 'native'],
      durationMs: 3500,
      useWhen: 'A specific UI control needs a crisp label that stays legible during camera zoom.',
      avoidWhen: 'The note describes the entire screen rather than one element.',
      pairsWith: ['qeda.core/native-focus-dim', 'qeda.core/zoom-focus-15'],
      entry: 'native/anchored-callout',
      space: 'screen',
      layer: 'overlay',
      capabilities: { recordingAware: true },
      variables: [
        rectVar('anchorRect', 'Anchor region (0–1)', {
          x: 0.4,
          y: 0.4,
          width: 0.2,
          height: 0.14,
        }),
        textVar('title', 'Title', 'Key action', { group: 'Copy' }),
        textVar('body', 'Body', 'Click to trigger the workflow.', {
          group: 'Copy',
          multiline: true,
        }),
        enumVar('side', 'Placement', 'right', [
          { value: 'right', label: 'Right' },
          { value: 'left', label: 'Left' },
          { value: 'top', label: 'Top' },
          { value: 'bottom', label: 'Bottom' },
        ]),
        enumVar('style', 'Card style', 'dark', [
          { value: 'dark', label: 'Dark glass' },
          { value: 'light', label: 'Light card' },
          { value: 'accent', label: 'Accent fill' },
        ]),
        booleanVar('arrow', 'Show leader arrow', true),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-focus-dim',
      title: 'Focus Dim',
      description:
        'Dims everything outside a rounded UI focus region with smooth fade-in/out.',
      kind: 'native',
      category: 'product-demo',
      tags: ['focus', 'spotlight', 'dim', 'region', 'native'],
      durationMs: 3500,
      useWhen: 'A dense interface has only one panel or dialog that matters in this beat.',
      avoidWhen: 'The viewer needs to compare items across opposite corners of the screen.',
      pairsWith: ['qeda.core/native-anchored-callout', 'qeda.core/native-click-ripple'],
      entry: 'native/focus-dim',
      space: 'content',
      layer: 'overlay',
      capabilities: { recordingAware: true },
      variables: [
        rectVar('region', 'Focus region (0–1)', {
          x: 0.25,
          y: 0.25,
          width: 0.5,
          height: 0.45,
        }),
        percentVar('dim', 'Dim opacity', 65),
        numberVar('radius', 'Corner radius', 14, { min: 0, max: 64, step: 2 }),
        booleanVar('showBorder', 'Accent border', true),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-count-up',
      title: 'Count-Up Stat',
      description:
        'Eased numeric metric card that counts from start to target with settle pulse.',
      kind: 'native',
      category: 'data',
      tags: ['stat', 'metric', 'number', 'count-up', 'native'],
      durationMs: 3000,
      useWhen: 'A single quantitative result or benchmark deserves its own visual beat.',
      avoidWhen: 'Several metrics must be compared side by side — use Chart Story instead.',
      pairsWith: ['qeda.core/cta-close', 'qeda.core/native-chart-story'],
      entry: 'native/count-up',
      space: 'content',
      layer: 'overlay',
      variables: [
        numberVar('start', 'Start value', 0),
        numberVar('end', 'Target value', 98),
        numberVar('decimals', 'Decimals', 0, { min: 0, max: 4, step: 1 }),
        stringVar('prefix', 'Prefix', ''),
        stringVar('suffix', 'Suffix', '%'),
        stringVar('label', 'Label', 'Faster workflow', { group: 'Copy' }),
        numberVar('fontSize', 'Font size', 84, { min: 24, max: 180, step: 2 }),
        percentVar('x', 'Position X', 50),
        percentVar('y', 'Position Y', 50),
        colorVar('accent', 'Accent', ACCENT),
        colorVar('textColor', 'Number colour', '#ffffff'),
        timeVar(3000),
      ],
    }),
    manifest({
      slug: 'native-chart-story',
      title: 'Chart Story',
      description:
        'Animated bar, progress or donut chart built from data with one accented datum.',
      kind: 'native',
      category: 'data',
      tags: ['chart', 'data', 'bar', 'donut', 'progress', 'native'],
      durationMs: 4000,
      useWhen: 'Comparing 2–6 metrics visually with one highlighted takeaway.',
      avoidWhen: 'Only a single number needs emphasis — use Count-Up Stat.',
      pairsWith: ['qeda.core/native-count-up', 'qeda.core/chapter-card'],
      entry: 'native/chart-story',
      space: 'content',
      layer: 'overlay',
      variables: [
        stringVar('title', 'Chart title', 'Latency reduction', { group: 'Copy' }),
        enumVar('chartType', 'Chart type', 'bar', [
          { value: 'bar', label: 'Bar chart' },
          { value: 'progress', label: 'Progress bars' },
          { value: 'donut', label: 'Donut ring' },
        ]),
        listVar('labels', 'Labels', ['Legacy', 'v2', 'Qeda'], { group: 'Data' }),
        listVar('values', 'Values', ['420', '210', '68'], { group: 'Data' }),
        stringVar('unit', 'Unit', 'ms', { group: 'Data' }),
        numberVar('emphasizeIndex', 'Highlighted index', 2, {
          min: 0,
          max: 10,
          step: 1,
        }),
        percentVar('x', 'Position X', 50),
        percentVar('y', 'Position Y', 50),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'native-step-counter',
      title: 'Step Counter (Native)',
      description:
        'Single-clip animated sequence of numbered step badges that highlight in order.',
      kind: 'native',
      category: 'product-demo',
      tags: ['steps', 'walkthrough', 'onboarding', 'sequence', 'native'],
      durationMs: 5000,
      useWhen: 'An ordered multi-step flow should stay editable as one single timeline clip.',
      avoidWhen: 'You want separate timeline clips per step on individual lanes.',
      pairsWith: ['qeda.core/native-anchored-callout', 'qeda.core/native-progress-rail'],
      entry: 'native/step-counter',
      space: 'content',
      layer: 'overlay',
      variables: [
        listVar(
          'steps',
          'Steps',
          ['Connect your account', 'Import a project', 'Share the result'],
          { group: 'Copy' },
        ),
        numberVar('activeStep', 'Highlight step (0 = auto)', 0, {
          min: 0,
          max: 12,
          step: 1,
        }),
        percentVar('x', 'Position X', 8),
        percentVar('y', 'Top position', 22),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(5000),
      ],
    }),
    manifest({
      slug: 'native-progress-rail',
      title: 'Progress Rail',
      description:
        'Screen-space edge progress rail with optional label and live percentage.',
      kind: 'native',
      category: 'product-demo',
      tags: ['progress', 'rail', 'hud', 'timeline', 'native'],
      durationMs: 6000,
      useWhen: 'A walkthrough needs a continuous progress bar pinned to the top or bottom edge.',
      avoidWhen: 'The demo is under 5 seconds or already uses a step counter.',
      pairsWith: ['qeda.core/native-step-counter', 'qeda.core/chapter-card'],
      entry: 'native/progress-rail',
      space: 'screen',
      layer: 'foreground',
      variables: [
        stringVar('label', 'Label', 'Product Walkthrough', { group: 'Copy' }),
        enumVar('position', 'Edge', 'bottom', [
          { value: 'bottom', label: 'Bottom' },
          { value: 'top', label: 'Top' },
        ]),
        booleanVar('showPercent', 'Show percentage', true),
        colorVar('accent', 'Accent', ACCENT),
        timeVar(6000),
      ],
    }),
    manifest({
      slug: 'native-safe-area',
      title: 'Safe-Area Overlay',
      description:
        'Screen-space social crop framing guide for 9:16, 1:1 or 4:5 exports.',
      kind: 'native',
      category: 'product-demo',
      tags: ['safe-area', 'social', 'crop', 'guide', 'native'],
      durationMs: 5000,
      useWhen: 'Framing a 16:9 demo that will also be cut down for vertical or square social feeds.',
      avoidWhen: 'Preparing the final export — hide or delete guide clips before shipping.',
      pairsWith: ['qeda.core/native-browser-stage'],
      entry: 'native/safe-area',
      space: 'screen',
      layer: 'foreground',
      variables: [
        enumVar('aspect', 'Target aspect', '9:16', [
          { value: '9:16', label: '9:16 Vertical' },
          { value: '1:1', label: '1:1 Square' },
          { value: '4:5', label: '4:5 Portrait' },
        ]),
        percentVar('opacity', 'Mask opacity', 45),
        booleanVar('showLabels', 'Show aspect label', true),
        colorVar('accent', 'Guide colour', '#22d3ee'),
        timeVar(5000),
      ],
    }),
    manifest({
      slug: 'native-target-spotlight',
      title: 'Target Spotlight',
      description:
        'Dims the app around a focus window, then smoothly moves that window to a second target.',
      kind: 'native',
      category: 'product-demo',
      tags: ['spotlight', 'focus', 'target', 'callout', 'recording', 'native'],
      durationMs: 3500,
      useWhen: 'A recorded interface has several controls and only one matters in this beat.',
      avoidWhen: 'The full interface needs to stay visible for context.',
      pairsWith: ['qeda.core/native-cursor-journey', 'qeda.core/native-anchored-callout'],
      entry: 'native/target-spotlight',
      space: 'content',
      layer: 'foreground',
      variables: [
        rectVar('from', 'Starting focus area', { x: 0.26, y: 0.24, width: 0.28, height: 0.22 }, { group: 'Target' }),
        rectVar('to', 'Ending focus area', { x: 0.26, y: 0.24, width: 0.28, height: 0.22 }, { group: 'Target' }),
        textVar('label', 'Label', 'Look here', { group: 'Copy' }),
        numberVar('radius', 'Corner radius', 14, { min: 0, max: 48, step: 1 }),
        colorVar('accent', 'Focus outline', '#60a5fa'),
        timeVar(3500),
      ],
    }),
    manifest({
      slug: 'native-cursor-journey',
      title: 'Cursor Journey',
      description:
        'Draws a curved pointer path across the app and adds a click pulse at the destination.',
      kind: 'native',
      category: 'product-demo',
      tags: ['cursor', 'path', 'click', 'gesture', 'recording', 'native'],
      durationMs: 2500,
      useWhen: 'The recording cursor moves too quickly or its path is hard to follow.',
      avoidWhen: 'An accurate live pointer is already clear in the capture.',
      pairsWith: ['qeda.core/native-target-spotlight', 'qeda.core/native-click-ripple'],
      entry: 'native/cursor-journey',
      space: 'content',
      layer: 'foreground',
      variables: [
        percentVar('startX', 'Start X', 22, { group: 'Path' }),
        percentVar('startY', 'Start Y', 68, { group: 'Path' }),
        percentVar('viaX', 'Curve X', 52, { group: 'Path' }),
        percentVar('viaY', 'Curve Y', 28, { group: 'Path' }),
        percentVar('targetX', 'Target X', 72, { group: 'Path' }),
        percentVar('targetY', 'Target Y', 44, { group: 'Path' }),
        percentVar('clickAt', 'Click near end', 78, { group: 'Timing' }),
        booleanVar('showTrail', 'Show path trail', true),
        colorVar('accent', 'Trail colour', '#38bdf8'),
        timeVar(2500),
      ],
    }),
    manifest({
      slug: 'native-guided-sequence',
      title: 'Guided Feature Sequence',
      description:
        'Cycles through three app regions with a dimmed backdrop, step count and readable instruction card.',
      kind: 'native',
      category: 'product-demo',
      tags: ['tour', 'steps', 'spotlight', 'guide', 'feature', 'native'],
      durationMs: 6000,
      useWhen: 'A short product tour needs to explain three actions in a single recording.',
      avoidWhen: 'The steps need different footage or a long explanation each.',
      pairsWith: ['qeda.core/native-browser-stage', 'qeda.core/native-target-spotlight'],
      entry: 'native/guided-sequence',
      space: 'content',
      layer: 'foreground',
      variables: [
        textVar('step1', 'Step 1 instruction', 'Choose a project', { group: 'Step 1' }),
        rectVar('region1', 'Step 1 target', { x: 0.12, y: 0.22, width: 0.28, height: 0.22 }, { group: 'Step 1' }),
        textVar('step2', 'Step 2 instruction', 'Adjust the settings', { group: 'Step 2' }),
        rectVar('region2', 'Step 2 target', { x: 0.57, y: 0.3, width: 0.24, height: 0.2 }, { group: 'Step 2' }),
        textVar('step3', 'Step 3 instruction', 'Share the result', { group: 'Step 3' }),
        rectVar('region3', 'Step 3 target', { x: 0.35, y: 0.62, width: 0.3, height: 0.16 }, { group: 'Step 3' }),
        colorVar('accent', 'Focus colour', '#60a5fa'),
        timeVar(6000),
      ],
    }),
    manifest({
      slug: 'native-shortcut-key-card',
      title: 'Shortcut Key Card',
      description:
        'Shows a shortcut in keycaps with a short action label, positioned over the app capture.',
      kind: 'native',
      category: 'product-demo',
      tags: ['keyboard', 'shortcut', 'keycap', 'command', 'native'],
      durationMs: 2200,
      useWhen: 'A useful keyboard shortcut is performed and viewers should be able to learn it.',
      avoidWhen: 'The action is already obvious or the shortcut is not supported in the app.',
      pairsWith: ['qeda.core/native-cursor-journey', 'qeda.core/native-click-ripple'],
      entry: 'native/shortcut-key-card',
      space: 'screen',
      layer: 'foreground',
      variables: [
        textVar('key', 'Keys', '⌘ K', { group: 'Copy' }),
        textVar('action', 'Action', 'Open command palette', { group: 'Copy' }),
        percentVar('x', 'Position X', 78),
        percentVar('y', 'Position Y', 82),
        colorVar('accent', 'Key colour', '#818cf8'),
        timeVar(2200),
      ],
    }),
    manifest({
      slug: 'native-privacy-redaction',
      title: 'Privacy Redaction',
      description:
        'Covers a selected screen region with an opaque mask so sensitive information stays hidden.',
      kind: 'native',
      category: 'product-demo',
      tags: ['privacy', 'redact', 'mask', 'sensitive', 'native'],
      durationMs: 5000,
      useWhen: 'A recording contains a name, email, account detail or other private value.',
      avoidWhen: 'The covered information is required to understand the workflow.',
      pairsWith: ['qeda.core/native-target-spotlight', 'qeda.core/native-browser-stage'],
      entry: 'native/privacy-redaction',
      space: 'content',
      layer: 'foreground',
      variables: [
        rectVar('region', 'Region to cover', { x: 0.68, y: 0.08, width: 0.24, height: 0.08 }, { group: 'Mask' }),
        textVar('label', 'Mask label', 'REDACTED', { group: 'Mask' }),
        enumVar('style', 'Mask pattern', 'solid', [
          { value: 'solid', label: 'Solid' },
          { value: 'hatch', label: 'Hatched' },
        ]),
        colorVar('color', 'Mask colour', '#10131b'),
        timeVar(5000),
      ],
    }),
    manifest({
      slug: 'native-comparison-wipe',
      title: 'Comparison Wipe',
      description:
        'Animates a divider and before/after labels across the frame. Align two screen recordings underneath it.',
      kind: 'native',
      category: 'product-demo',
      tags: ['comparison', 'before', 'after', 'wipe', 'native'],
      durationMs: 3500,
      useWhen: 'Two aligned app states are placed on the timeline and need a clear reveal seam.',
      avoidWhen: 'Only one state is available or the compared views use different framing.',
      pairsWith: ['qeda.core/before-after', 'qeda.core/native-target-spotlight'],
      entry: 'native/comparison-wipe',
      space: 'screen',
      layer: 'foreground',
      variables: [
        textVar('before', 'Before label', 'Before', { group: 'Copy' }),
        textVar('after', 'After label', 'After', { group: 'Copy' }),
        colorVar('accent', 'Divider colour', '#60a5fa'),
        timeVar(3500),
      ],
    }),
  ];
}

// ── Code primitives (tier 3) ─────────────────────────────────────────────────

function codeManifests(): PrimitiveManifest[] {
  return [
    manifest({
      slug: 'code-aurora',
      title: 'Aurora Background',
      description:
        'Sandboxed WebGL aurora that drifts behind the composition. Two brand colours, no assets.',
      kind: 'code',
      category: 'background',
      tags: ['background', 'webgl', 'shader', 'aurora', 'brand', 'code'],
      durationMs: 6000,
      useWhen:
        'A launch, hook or title beat needs a living branded backdrop behind the recording.',
      avoidWhen:
        'The frame must stay flat and technical, or the foreground text is low-contrast.',
      pairsWith: ['qeda.core/code-kinetic-type', 'qeda.core/code-particle-intro'],
      entry: 'code/aurora',
      capabilities: { network: false },
      space: 'screen',
      layer: 'background',
      variables: [
        colorVar('accent', 'Deep colour', '#4f46e5'),
        colorVar('accent2', 'Highlight colour', '#22d3ee'),
        timeVar(6000),
      ],
    }),
    manifest({
      slug: 'code-kinetic-type',
      title: 'Kinetic Type',
      description:
        'Words rise into place with a restrained stagger and an accent underline.',
      kind: 'code',
      category: 'typography',
      tags: ['text', 'kinetic', 'title', 'stagger', 'code'],
      durationMs: 4000,
      useWhen:
        'A short phrase should land word by word instead of appearing as one block.',
      avoidWhen:
        'The line is long enough to wrap, or the frame already carries a caption.',
      pairsWith: ['qeda.core/code-aurora'],
      entry: 'code/kinetic-type',
      capabilities: { network: false },
      space: 'screen',
      layer: 'overlay',
      variables: [
        textVar('text', 'Phrase', 'Built for motion'),
        colorVar('accent', 'Accent', '#a5b4fc'),
        timeVar(4000),
      ],
    }),
    manifest({
      slug: 'code-particle-intro',
      title: 'Particle Intro',
      description:
        'A deterministic constellation gathers into a wordmark, then holds.',
      kind: 'code',
      category: 'template',
      tags: ['intro', 'particles', 'logo', 'launch', 'code'],
      durationMs: 3000,
      useWhen: 'The film opens cold and needs a generated, asset-free logo beat.',
      avoidWhen:
        'The brand mark is already established, or the beat must feel quiet and static.',
      pairsWith: ['qeda.core/code-aurora'],
      entry: 'code/particle-intro',
      capabilities: { network: false },
      space: 'screen',
      layer: 'overlay',
      variables: [
        stringVar('wordmark', 'Wordmark', 'QEDA'),
        colorVar('accent', 'Particle colour', '#818cf8'),
        numberVar('density', 'Particles', 120, { min: 40, max: 220, step: 10 }),
        timeVar(3000),
      ],
    }),
    manifest({
      slug: 'code-diff-reveal',
      title: 'Before / After Reveal',
      description:
        'A deterministic wipe compares a bundled reference frame with the active recording frame when available.',
      kind: 'code',
      category: 'product-demo',
      tags: ['code', 'diff', 'before', 'after', 'comparison', 'reveal'],
      durationMs: 3200,
      useWhen: 'A product update needs a clear before-and-after comparison beat.',
      avoidWhen: 'Both sides need project-specific screenshots or a manually chosen comparison frame.',
      pairsWith: ['qeda.core/code-device-turntable'],
      entry: 'code/diff-reveal',
      files: ['before.svg', 'after.svg'],
      capabilities: { network: false, media: true, recordingAware: true },
      space: 'screen',
      layer: 'overlay',
      variables: [
        colorVar('accent', 'Wipe colour', '#22d3ee'),
        timeVar(3200),
      ],
    }),
    manifest({
      slug: 'code-device-turntable',
      title: 'Device Turntable',
      description:
        'A 3D phone model rotates in perspective with the active recording frame mapped to its screen.',
      kind: 'code',
      category: 'product-demo',
      tags: ['code', 'device', 'turntable', 'phone', 'product', '3d'],
      durationMs: 5000,
      useWhen: 'A mobile product needs a polished device showcase beat.',
      avoidWhen: 'The product needs a custom device model, branding, or camera path.',
      pairsWith: ['qeda.core/code-diff-reveal'],
      entry: 'code/device-turntable',
      files: ['device-screen.svg'],
      capabilities: { network: false, media: true, recordingAware: true },
      space: 'screen',
      layer: 'overlay',
      variables: [
        numberVar('speed', 'Turn speed', 0.65, { min: 0.1, max: 1.6, step: 0.05 }),
        colorVar('accent', 'Edge colour', '#22d3ee'),
        timeVar(5000),
      ],
    }),
  ];
}

// ── Primitive-composed templates ────────────────────────────────────────────

function templateManifests(): PrimitiveManifest[] {
  return [
    manifest({
      slug: 'template-guided-app-tour',
      title: 'Guided App Tour',
      description:
        'A title, three spotlighted steps and a clear closing action, composed from editable primitives.',
      kind: 'template',
      category: 'template',
      tags: ['app-showcase', 'tour', 'onboarding', 'spotlight', 'sequence'],
      durationMs: 16_000,
      useWhen: 'An existing app recording needs a short guided tour with three clear actions.',
      avoidWhen: 'The steps use different footage or need more than a short instruction each.',
      capabilities: { recordingAware: true },
      entry: 'template/composition',
      space: 'content',
      variables: [
        textVar('productName', 'Product name', 'Workspace', { group: 'Opening' }),
        textVar('stepOne', 'Step 1 instruction', 'Choose a project', { group: 'Tour steps' }),
        rectVar('focusOne', 'Step 1 target', { x: 0.12, y: 0.22, width: 0.28, height: 0.22 }, { group: 'Tour steps' }),
        textVar('stepTwo', 'Step 2 instruction', 'Adjust the settings', { group: 'Tour steps' }),
        rectVar('focusTwo', 'Step 2 target', { x: 0.57, y: 0.3, width: 0.24, height: 0.2 }, { group: 'Tour steps' }),
        textVar('stepThree', 'Step 3 instruction', 'Share the result', { group: 'Tour steps' }),
        rectVar('focusThree', 'Step 3 target', { x: 0.35, y: 0.62, width: 0.3, height: 0.16 }, { group: 'Tour steps' }),
        textVar('closingLine', 'Closing action', 'Try it with your team', { group: 'Closing' }),
        colorVar('accent', 'Accent colour', '#60a5fa'),
      ],
      composition: [
        {
          primitiveId: 'qeda.core/native-titlecard-lockup',
          primitiveVersion: CORE_VERSION,
          startMs: 0,
          durationMs: 2500,
          vars: { kicker: 'PRODUCT TOUR', label: 'THREE QUICK STEPS' },
          bindings: { wordmark: 'productName', accent: 'accent' },
        },
        {
          primitiveId: 'qeda.core/native-guided-sequence',
          primitiveVersion: CORE_VERSION,
          startMs: 2500,
          durationMs: 10_000,
          vars: {},
          bindings: {
            step1: 'stepOne',
            region1: 'focusOne',
            step2: 'stepTwo',
            region2: 'focusTwo',
            step3: 'stepThree',
            region3: 'focusThree',
            accent: 'accent',
          },
        },
        {
          primitiveId: 'qeda.core/cta-close',
          primitiveVersion: CORE_VERSION,
          startMs: 12_500,
          durationMs: 3500,
          vars: { buttonLabel: 'Get started', accent: '#60a5fa' },
          bindings: { actionLine: 'closingLine' },
        },
      ],
    }),
    manifest({
      slug: 'template-feature-proof',
      title: 'Feature Proof',
      description:
        'A bold hook leads into a guided feature focus, a proof metric and a closing action.',
      kind: 'template',
      category: 'template',
      tags: ['app-showcase', 'feature', 'spotlight', 'metric', 'launch'],
      durationMs: 14_500,
      useWhen: 'One feature and a measurable outcome should anchor a prerecorded demo.',
      avoidWhen: 'There is no real result to support the metric or the footage lacks the feature.',
      capabilities: { recordingAware: true },
      entry: 'template/composition',
      space: 'content',
      variables: [
        textVar('headline', 'Opening headline', 'Built for the way you work', { group: 'Opening' }),
        textVar('featureName', 'Feature label', 'Smart workspace', { group: 'Feature' }),
        rectVar('focusFrom', 'Starting focus area', { x: 0.24, y: 0.26, width: 0.28, height: 0.2 }, { group: 'Feature' }),
        rectVar('focusTo', 'Ending focus area', { x: 0.48, y: 0.32, width: 0.3, height: 0.22 }, { group: 'Feature' }),
        percentVar('focusX', 'Zoom focus X', 62, { group: 'Feature' }),
        percentVar('focusY', 'Zoom focus Y', 42, { group: 'Feature' }),
        numberVar('improvement', 'Improvement', 38, { min: -9999, max: 9999, step: 1, group: 'Proof' }),
        textVar('metricLabel', 'Metric label', 'Less time spent switching', { group: 'Proof' }),
        textVar('closingLine', 'Closing action', 'See what your team can do', { group: 'Closing' }),
        colorVar('accent', 'Accent colour', '#a5b4fc'),
      ],
      composition: [
        {
          primitiveId: 'qeda.core/native-headline-slam',
          primitiveVersion: CORE_VERSION,
          startMs: 0,
          durationMs: 2500,
          vars: { accentWord: 1 },
          bindings: { text: 'headline', accent: 'accent' },
        },
        {
          primitiveId: 'qeda.core/native-target-spotlight',
          primitiveVersion: CORE_VERSION,
          startMs: 2300,
          durationMs: 5000,
          vars: {},
          bindings: { from: 'focusFrom', to: 'focusTo', label: 'featureName', accent: 'accent' },
        },
        {
          primitiveId: 'qeda.core/zoom-feature-push',
          primitiveVersion: CORE_VERSION,
          startMs: 2400,
          durationMs: 2800,
          vars: { scale: 1.8 },
          bindings: { targetX: 'focusX', targetY: 'focusY' },
        },
        {
          primitiveId: 'qeda.core/native-count-up',
          primitiveVersion: CORE_VERSION,
          startMs: 7800,
          durationMs: 3000,
          vars: { start: 0, suffix: '%', x: 50, y: 50 },
          bindings: { end: 'improvement', label: 'metricLabel', accent: 'accent' },
        },
        {
          primitiveId: 'qeda.core/cta-close',
          primitiveVersion: CORE_VERSION,
          startMs: 11_000,
          durationMs: 3500,
          vars: { buttonLabel: 'Learn more' },
          bindings: { actionLine: 'closingLine', accent: 'accent' },
        },
      ],
    }),
  ];
}

// ── Pack ─────────────────────────────────────────────────────────────────────

registerBuiltinCodePrimitives();

function buildCorePack(): PrimitivePack {
  return {
    id: CORE_PACK_ID,
    name: 'Qeda Core',
    version: CORE_VERSION,
    author: 'Qeda',
    license: 'MIT',
    primitives: [
      ...effectManifests(),
      ...zoomManifests(),
      ...textStyleManifests(),
      ...shapeManifests(),
      ...recipeManifests(),
      ...nativeManifests(),
      ...codeManifests(),
      ...templateManifests(),
    ],
  };
}

/** The compiled-in pack. Read-only; everything else layers on top of it. */
export const CORE_PACK: PrimitivePack = buildCorePack();

export const BUILTIN_PACKS: PrimitivePack[] = [CORE_PACK];
