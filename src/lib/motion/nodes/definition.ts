/**
 * lib/motion/nodes/definition.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The contract every node primitive implements: one Zod prop schema, defaults,
 * animatable paths, and inspector hints.
 *
 * This lives apart from `node-registry.ts` so that the per-category definition
 * modules in `nodes/*` can be imported by the registry without a cycle: the
 * registry imports definitions, definitions import only this file.
 */

import { z } from 'zod';

import type { MotionAssetKind, MotionNodeTransform } from '../types';

/**
 * A three-number vector used by node props and tool input schemas.
 *
 * Deliberately `z.array(...).length(3)` rather than `z.tuple(...)`: Zod's
 * draft-07 tuple representation emits an array-valued `items`, which strict
 * OpenAI-compatible backends (notably Alibaba Model Studio) reject with
 * `invalid_parameter_error`. The length bounds preserve the exact arity; the
 * cast keeps the tuple type at call sites.
 */
export const motionVector3Schema = z
  .array(z.number())
  .length(3) as unknown as z.ZodType<[number, number, number]>;

export const MOTION_NODE_CATEGORIES = [
  'geometry',
  'product',
  'graphics',
  'data',
  'surface',
  'ui',
  'model',
  'procedural',
  'lighting',
  'camera',
  'scene',
  'stage',
  'world',
  'fx',
] as const;

export type MotionNodeCategory = (typeof MOTION_NODE_CATEGORIES)[number];

export const MOTION_CATEGORY_LABELS: Record<MotionNodeCategory, string> = {
  geometry: 'Geometry',
  product: 'Merch',
  graphics: 'Graphics',
  data: 'Data',
  surface: 'Surfaces & Text',
  ui: 'Software UI',
  model: '3D Models',
  procedural: 'Procedural',
  lighting: 'Lighting',
  camera: 'Camera',
  scene: 'Containers',
  stage: 'Stage',
  world: 'Worldbuilder',
  fx: 'Look & FX',
};

/**
 * Declarative inspector metadata. The inspector renders `propertyHints` in
 * `group` order and derives each control from `control`; a prop without a hint
 * is deliberately not editable, so every user-facing prop must carry one.
 */
export type MotionPropertyHint = {
  label?: string;
  control?: 'text' | 'textarea' | 'number' | 'slider' | 'color' | 'vector3' | 'asset' | 'select' | 'segmented' | 'toggle' | 'node';
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  assetKind?: MotionAssetKind;
  /** The prop may be absent, so the asset picker offers an explicit "No asset". */
  optional?: boolean;
  /** Shown as secondary help under the control. */
  description?: string;
  options?: Array<{ value: string; label: string }>;
};

export type MotionNodeTypeDefinition = {
  id: string;
  label: string;
  category: MotionNodeCategory;
  description: string;
  propsSchema: z.ZodType<Record<string, unknown>>;
  defaultProps: Record<string, unknown>;
  animatableProperties: Readonly<Record<string, { description: string }>>;
  defaultTransform?: Partial<MotionNodeTransform>;
  defaultName: string;
  allowedParents?: readonly string[];
  propertyHints?: Readonly<Record<string, MotionPropertyHint>>;
};

export type MotionNodeTypeDescription = Pick<
  MotionNodeTypeDefinition,
  'id' | 'label' | 'category' | 'description' | 'animatableProperties'
> & {
  defaultProps: Record<string, unknown>;
  defaultTransform?: Partial<MotionNodeTransform>;
  properties: Record<string, unknown>;
  allowedParents?: readonly string[];
  propertyHints?: Readonly<Record<string, MotionPropertyHint>>;
};
