/**
 * lib/studio/primitives/manifest.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The content-primitive contract.
 *
 * A primitive is a versioned, parameterised unit of content — not a media file.
 * It declares typed variables with defaults, selection metadata (`useWhen` /
 * `avoidWhen` / `pairsWith`) and an execution tier:
 *
 *   - `recipe` — materialises into existing timeline clips. No render change.
 *   - `native` — a single clip rendered by a future native dispatch.
 *   - `code`   — sandboxed HTML/Canvas/WebGL composition captured per frame.
 *   - `template` — version-pinned composition of other primitives.
 *
 * The rules every manifest must obey are encoded in `primitiveManifestSchema`
 * and enforced at module load for built-in packs:
 *
 *   - Variables are typed and always have a valid default.
 *   - Recipes are deterministic by construction (clips only).
 *   - Code primitives may not request the network at render time.
 *
 * Manifest validation uses Zod, mirroring `showcase-presets.ts`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { z } from 'zod';

export const PRIMITIVE_SCHEMA_VERSION = 1;

export const PRIMITIVE_KINDS = ['recipe', 'native', 'code', 'template'] as const;
export type PrimitiveKind = (typeof PRIMITIVE_KINDS)[number];

export const PRIMITIVE_CATEGORIES = [
  'product-demo',
  'typography',
  'transition',
  'effect',
  'background',
  'data',
  'audio',
  'template',
  'shape',
  'motion',
] as const;
export type PrimitiveCategory = (typeof PRIMITIVE_CATEGORIES)[number];

export const PRIMITIVE_VARIABLE_TYPES = [
  'string',
  'text',
  'number',
  'percent',
  'boolean',
  'enum',
  'color',
  'asset',
  'time',
  'rect',
  'list',
] as const;
export type PrimitiveVariableType = (typeof PRIMITIVE_VARIABLE_TYPES)[number];

/** Coordinate space a primitive paints in. `screen` stays legible under zoom. */
export type PrimitiveSpace = 'content' | 'screen';

export const PRIMITIVE_LAYERS = [
  'background',
  'content',
  'overlay',
  'foreground',
] as const;
export type PrimitiveLayer = (typeof PRIMITIVE_LAYERS)[number];

export const PRIMITIVE_ASPECTS = ['16:9', '9:16', '1:1', '4:3'] as const;
export type PrimitiveAspect = (typeof PRIMITIVE_ASPECTS)[number];

export interface PrimitiveRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const variableOptionSchema = z.object({
  value: z.string(),
  label: z.string().min(1),
});

const rectValueSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const primitiveTemplateComponentSchema = z.object({
  primitiveId: z.string().regex(/^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9-]*$/),
  primitiveVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  startMs: z.number().int().min(0),
  durationMs: z.number().int().min(100).optional(),
  /** Literal child values, overridden by any `bindings` below. */
  vars: z.record(z.string(), z.unknown()).default({}),
  /** Child variable id → variable id on the parent template. */
  bindings: z.record(z.string(), z.string()).default({}),
});

export const primitiveVariableSchema = z.object({
  id: z
    .string()
    .regex(
      /^[a-zA-Z][a-zA-Z0-9_]*$/,
      'Variable ids must be camelCase identifiers',
    ),
  label: z.string().min(1),
  type: z.enum(PRIMITIVE_VARIABLE_TYPES),
  /** Default value; must satisfy `type` (checked at manifest level). */
  default: z.unknown(),
  group: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  options: z.array(variableOptionSchema).min(1).optional(),
  description: z.string().optional(),
  /** Render `text` variables as a multi-line field. */
  multiline: z.boolean().optional(),
});

export const primitiveManifestSchema = z
  .object({
    schemaVersion: z.literal(PRIMITIVE_SCHEMA_VERSION),
    /** Namespaced id: `<publisher>.<pack>/<slug>`, e.g. `qeda.core/lower-third`. */
    id: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9-]*$/,
        'Primitive ids must be namespaced, e.g. "qeda.core/lower-third"',
      ),
    version: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/, 'Primitive versions must be semver (x.y.z)'),
    kind: z.enum(PRIMITIVE_KINDS),
    category: z.enum(PRIMITIVE_CATEGORIES),
    title: z.string().min(1),
    description: z.string().min(1),
    tags: z.array(z.string().min(1)),
    /** Default on-timeline length. */
    durationMs: z.number().int().min(100).max(600_000),
    aspects: z.array(z.enum(PRIMITIVE_ASPECTS)).optional(),
    variables: z.array(primitiveVariableSchema),
    /** Ordered, version-pinned composition for whole-template primitives. */
    composition: z.array(primitiveTemplateComponentSchema).optional(),
    useWhen: z.string().min(1),
    avoidWhen: z.string().min(1),
    pairsWith: z.array(z.string()).optional(),
    capabilities: z
      .object({
        media: z.boolean().optional(),
        audio: z.boolean().optional(),
        network: z.boolean().optional(),
        recordingAware: z.boolean().optional(),
      })
      .optional(),
    execution: z.object({
      /** Recipe materialiser id, native module id, or code entry file. */
      entry: z.string().min(1),
      /** Concrete preset inside the materialiser (catalog-derived primitives). */
      preset: z.string().optional(),
      files: z.array(z.string()).optional(),
    }),
    preview: z
      .object({
        thumbnail: z.string().optional(),
        animated: z.string().optional(),
        posterFrameMs: z.number().min(0).optional(),
      })
      .optional(),
    /** Painted in content space (scales with the frame) or screen space. */
    space: z.enum(['content', 'screen']).optional(),
    /** Paint slot in the display-list stack (defaults to `overlay`). */
    layer: z.enum(PRIMITIVE_LAYERS).optional(),
    license: z.string().optional(),
    author: z.string().optional(),
  })
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    manifest.variables.forEach((variable, index) => {
      if (seen.has(variable.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['variables', index, 'id'],
          message: `Duplicate variable id "${variable.id}"`,
        });
      }
      seen.add(variable.id);

      const problem = validatePrimitiveVariable(variable);
      if (problem) {
        ctx.addIssue({
          code: 'custom',
          path: ['variables', index, 'default'],
          message: `${variable.id}: ${problem}`,
        });
      }
    });

    if (manifest.kind === 'code' && manifest.capabilities?.network === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['capabilities', 'network'],
        message: 'Code primitives must not require the network while rendering',
      });
    }
    if (manifest.kind === 'template' && (!manifest.composition || manifest.composition.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['composition'],
        message: 'Template primitives need at least one composed primitive.',
      });
    }
    if (manifest.kind !== 'template' && manifest.composition !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['composition'],
        message: 'Only template primitives can declare a composition.',
      });
    }
    manifest.composition?.forEach((component, index) => {
      if (component.startMs >= manifest.durationMs) {
        ctx.addIssue({
          code: 'custom',
          path: ['composition', index, 'startMs'],
          message: 'Template components must start before the template ends.',
        });
      }
      if (
        component.durationMs !== undefined &&
        component.startMs + component.durationMs > manifest.durationMs
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['composition', index, 'durationMs'],
          message: 'Template component timing must fit inside the template duration.',
        });
      }
    });
  });

export type PrimitiveVariable = z.infer<typeof primitiveVariableSchema>;
export type PrimitiveManifest = z.infer<typeof primitiveManifestSchema>;

/** A distributable collection of primitives. */
export interface PrimitivePack {
  id: string;
  name: string;
  version: string;
  author?: string;
  license?: string;
  primitives: PrimitiveManifest[];
}

export type PrimitiveSource = 'builtin' | 'pack' | 'project';

export interface PrimitiveRegistryEntry {
  manifest: PrimitiveManifest;
  packId: string;
  source: PrimitiveSource;
}

// ── Variable validation & resolution ─────────────────────────────────────────

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate one variable's default (or user value).
 * Returns a human-readable problem, or null when the value is usable.
 */
export function validatePrimitiveVariable(
  variable: Pick<
    PrimitiveVariable,
    'type' | 'default' | 'min' | 'max' | 'options'
  >,
): string | null {
  const value = variable.default;
  switch (variable.type) {
    case 'number':
    case 'percent':
    case 'time': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 'expected a finite number';
      }
      if (variable.min !== undefined && value < variable.min) {
        return `must be >= ${variable.min}`;
      }
      if (variable.max !== undefined && value > variable.max) {
        return `must be <= ${variable.max}`;
      }
      return null;
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : 'expected a boolean';
    case 'enum': {
      if (typeof value !== 'string') return 'expected a string';
      const allowed = (variable.options ?? []).map((option) => option.value);
      if (allowed.length === 0) return 'enum variables need options';
      return allowed.includes(value)
        ? null
        : `expected one of ${allowed.join(', ')}`;
    }
    case 'color':
    case 'asset':
    case 'string':
      return typeof value === 'string' ? null : 'expected a string';
    case 'text':
      return typeof value === 'string' ? null : 'expected a string';
    case 'rect':
      return rectValueSchema.safeParse(value).success
        ? null
        : 'expected { x, y, width, height }';
    case 'list':
      return Array.isArray(value) && value.every((item) => typeof item === 'string')
        ? null
        : 'expected a list of strings';
    default:
      return null;
  }
}

/** Coerce a user-supplied value for one variable, clamping numeric ranges. */
export function coercePrimitiveVariable(
  variable: PrimitiveVariable,
  raw: unknown,
): { value: unknown; error?: string } {
  switch (variable.type) {
    case 'number':
    case 'percent':
    case 'time': {
      const numeric =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && raw.trim() !== ''
            ? Number(raw)
            : Number.NaN;
      if (!Number.isFinite(numeric)) return { value: undefined, error: 'expected a number' };
      let next = numeric;
      if (variable.min !== undefined) next = Math.max(variable.min, next);
      if (variable.max !== undefined) next = Math.min(variable.max, next);
      return { value: next };
    }
    case 'boolean':
      if (typeof raw !== 'boolean') return { value: undefined, error: 'expected a boolean' };
      return { value: raw };
    case 'enum': {
      const allowed = (variable.options ?? []).map((option) => option.value);
      if (typeof raw !== 'string' || !allowed.includes(raw)) {
        return { value: undefined, error: `expected one of ${allowed.join(', ')}` };
      }
      return { value: raw };
    }
    case 'rect': {
      const parsed = rectValueSchema.safeParse(raw);
      if (!parsed.success) {
        return { value: undefined, error: 'expected { x, y, width, height }' };
      }
      return { value: parsed.data };
    }
    case 'list': {
      if (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string')) {
        return { value: undefined, error: 'expected a list of strings' };
      }
      return { value: [...raw] as string[] };
    }
    case 'color':
    case 'asset':
    case 'string':
    case 'text': {
      if (typeof raw !== 'string') return { value: undefined, error: 'expected a string' };
      return { value: raw };
    }
    default:
      return { value: raw };
  }
}

export interface ResolvedPrimitiveVars {
  vars: Record<string, unknown>;
  /** Keys the manifest does not declare — rejected by callers. */
  unknown: string[];
  /** Declared keys whose value failed coercion. */
  invalid: string[];
}

/**
 * Resolve an override bag against a manifest: missing values use defaults,
 * declared-but-invalid values are reported, and undeclared keys are rejected.
 */
export function resolvePrimitiveVars(
  manifest: PrimitiveManifest,
  overrides: Record<string, unknown> = {},
): ResolvedPrimitiveVars {
  const byId = new Map(manifest.variables.map((variable) => [variable.id, variable]));
  const vars: Record<string, unknown> = {};
  for (const variable of manifest.variables) {
    vars[variable.id] = variable.default;
  }

  const unknown: string[] = [];
  const invalid: string[] = [];
  for (const [key, raw] of Object.entries(overrides)) {
    const variable = byId.get(key);
    if (!variable) {
      unknown.push(key);
      continue;
    }
    const result = coercePrimitiveVariable(variable, raw);
    if (result.error) invalid.push(`${key}: ${result.error}`);
    else vars[key] = result.value;
  }

  return { vars, unknown, invalid };
}

// ── Versions & hashes ────────────────────────────────────────────────────────

/** Numeric semver comparison (pre-release tags are treated as lower). */
export function comparePrimitiveVersions(a: string, b: string): number {
  const split = (version: string) => {
    const [core, prerelease] = version.split('-');
    const parts = core.split('.').map((part) => Number.parseInt(part, 10) || 0);
    return { parts, prerelease: prerelease ?? '' };
  };
  const left = split(a);
  const right = split(b);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left.parts[index] ?? 0) - (right.parts[index] ?? 0);
    if (diff !== 0) return diff;
  }
  if (left.prerelease === right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return left.prerelease < right.prerelease ? -1 : 1;
}

/** Stable, content-addressed key for cache lookups. */
export function primitiveVarsHash(manifestId: string, version: string, vars: Record<string, unknown>): string {
  const sortedKeys = Object.keys(vars).sort();
  const payload = JSON.stringify(
    sortedKeys.map((key) => [key, vars[key]]),
  );
  const input = `${manifestId}@${version}:${payload}`;

  // FNV-1a, 32-bit — deterministic across processes and platforms.
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function validatePrimitiveManifest(
  raw: unknown,
): { success: true; manifest: PrimitiveManifest } | { success: false; errors: string[] } {
  const parsed = primitiveManifestSchema.safeParse(raw);
  if (parsed.success) return { success: true, manifest: parsed.data };
  return {
    success: false,
    errors: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    ),
  };
}

/** Parse a manifest or throw — used at module load for compiled-in packs. */
export function parsePrimitiveManifest(raw: unknown): PrimitiveManifest {
  const result = validatePrimitiveManifest(raw);
  if (!result.success) {
    throw new Error(`Invalid primitive manifest:\n${result.errors.join('\n')}`);
  }
  return result.manifest;
}
