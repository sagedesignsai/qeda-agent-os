/**
 * lib/studio/editing/primitives.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure primitive insertion and variable editing over a `StudioTake`.
 *
 *   - `planPrimitiveInsertion` is the one place that validates variables and
 *     expands a primitive into the clips it adds. The content dock, the
 *     suggestion path and the agent tools all insert through it.
 *   - `recipe` primitives expand into ordinary clips and land atomically.
 *   - `native` and `code` primitives land as a single `itemType: 'primitive'`
 *     clip whose `payload.primitive` carries `{ primitiveId, primitiveVersion,
 *     vars }`.
 *   - `buildPrimitiveVarsUpdate` is the one place that turns a variable change
 *     on a placed clip into a clip patch. Editing a pinned clip whose version is
 *     not installed is refused, because resolving against another manifest would
 *     drop the stored settings.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  resolvePrimitiveVars,
  type PrimitiveManifest,
  type ResolvedPrimitiveVars,
} from '../primitives/manifest';
import {
  materializePrimitive,
  type PrimitiveClipSpec,
} from '../primitives/materialize';
import { getNativePrimitiveHandler } from '../primitives/native/registry';
import { hasCodePrimitiveSource } from '../primitives/code/sources';
import {
  getPrimitiveRegistry,
  type PrimitiveRegistry,
  type PrimitiveResolution,
} from '../primitives/registry';
import type {
  PrimitiveClipPayload,
  StudioClip,
  StudioClipPayload,
  StudioTake,
} from '../types';
import { addClip, findClip, updateClip } from './clips';

export interface InsertPrimitiveInput {
  primitiveId: string;
  /** Pin a version; omitted resolves the highest available. */
  version?: string;
  vars?: Record<string, unknown>;
  /** Track for the primitive's primary clip; siblings find their own lanes. */
  trackId?: string;
  /** Composition-time insertion point. */
  startMs?: number;
}

export interface InsertPrimitiveResult {
  take: StudioTake;
  primitive?: PrimitiveManifest;
  clipIds?: string[];
  error?: string;
}

export interface SetPrimitiveVarsInput {
  clipId: string;
  vars: Record<string, unknown>;
}

export interface SetPrimitiveVarsResult {
  take: StudioTake;
  clip?: StudioClip;
  vars?: Record<string, unknown>;
  error?: string;
}

export type PrimitiveInsertPlan =
  | {
      ok: true;
      manifest: PrimitiveManifest;
      vars: Record<string, unknown>;
      /** Clips to add. `startMs` is relative to the insertion point. */
      clips: PrimitiveClipSpec[];
    }
  | { ok: false; error: string };

export interface PrimitiveVarsUpdatePatch {
  durationMs?: number;
  payload: StudioClipPayload;
}

export type PrimitiveVarsUpdate =
  | {
      ok: true;
      manifest: PrimitiveManifest;
      vars: Record<string, unknown>;
      patch: PrimitiveVarsUpdatePatch;
    }
  | { ok: false; error: string };

const NATIVE_CLIP_COLOR = '#6366f1';

function resolveDurationMs(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): number {
  const raw = vars.durationMs;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 100) {
    return Math.round(raw);
  }
  return manifest.durationMs;
}

function describeVariableProblems(
  manifest: PrimitiveManifest,
  resolved: ResolvedPrimitiveVars,
): string | null {
  if (resolved.unknown.length > 0) {
    return `Unknown variable${resolved.unknown.length === 1 ? '' : 's'} for ${manifest.id}: ${resolved.unknown.join(', ')}`;
  }
  if (resolved.invalid.length > 0) {
    return `Invalid variable value${resolved.invalid.length === 1 ? '' : 's'}: ${resolved.invalid.join('; ')}`;
  }
  return null;
}

/** Explains why a placed clip's pinned primitive cannot be edited or rendered as pinned. */
export function describePinnedPrimitiveProblem(
  primitive: PrimitiveClipPayload,
  resolution: Exclude<PrimitiveResolution, { status: 'exact' }>,
): string {
  const pinned = `${primitive.primitiveId}@${primitive.primitiveVersion}`;
  if (resolution.status === 'missing') {
    return `${pinned} is not installed or its pack is disabled. The clip will not render until the pack is re-enabled.`;
  }
  return `${pinned} is not available. Rendering ${resolution.manifest.version} instead; re-enable the pinned pack to edit this clip.`;
}

/**
 * Validate variables and expand a primitive into the clips it should add.
 * Recipes expand into ordinary clips. Native and code primitives become one
 * versioned clip.
 */
export function planPrimitiveInsertion(
  manifest: PrimitiveManifest,
  overrides: Record<string, unknown> = {},
): PrimitiveInsertPlan {
  const resolved = resolvePrimitiveVars(manifest, overrides);
  const variableProblem = describeVariableProblems(manifest, resolved);
  if (variableProblem) return { ok: false, error: variableProblem };

  if (manifest.kind === 'recipe' || manifest.kind === 'template') {
    const materialized = materializePrimitive(manifest, resolved.vars);
    if (!materialized.success) return { ok: false, error: materialized.error };
    return {
      ok: true,
      manifest,
      vars: resolved.vars,
      clips: materialized.primitive.items,
    };
  }

  if (
    manifest.kind === 'native' &&
    !getNativePrimitiveHandler(manifest.execution.entry)
  ) {
    return {
      ok: false,
      error: `No native renderer registered for "${manifest.execution.entry}" (${manifest.id})`,
    };
  }
  if (
    manifest.kind === 'code' &&
    !hasCodePrimitiveSource(manifest.execution.entry)
  ) {
    return {
      ok: false,
      error: `No sandboxed source registered for "${manifest.execution.entry}" (${manifest.id})`,
    };
  }

  return {
    ok: true,
    manifest,
    vars: resolved.vars,
    clips: [
      {
        trackType: 'overlays',
        itemType: 'primitive',
        name: manifest.title,
        startMs: 0,
        durationMs: resolveDurationMs(manifest, resolved.vars),
        color: NATIVE_CLIP_COLOR,
        payload: {
          primitive: {
            primitiveId: manifest.id,
            primitiveVersion: manifest.version,
            vars: resolved.vars,
          },
        },
      },
    ],
  };
}

export function insertPrimitive(
  take: StudioTake,
  input: InsertPrimitiveInput,
  registry: PrimitiveRegistry = getPrimitiveRegistry(),
): InsertPrimitiveResult {
  const manifest = registry.get(input.primitiveId, input.version);
  if (!manifest) {
    return {
      take,
      error: `Unknown primitive "${input.primitiveId}${input.version ? `@${input.version}` : ''}". Call listPrimitives to see the shelf.`,
    };
  }

  const startMs = input.startMs ?? 0;
  if (!Number.isFinite(startMs) || startMs < 0) {
    return { take, error: 'startMs must be a finite number >= 0' };
  }

  const plan = planPrimitiveInsertion(manifest, input.vars ?? {});
  if (!plan.ok) return { take, error: plan.error };

  let current = take;
  const clipIds: string[] = [];
  for (const [index, spec] of plan.clips.entries()) {
    const result = addClip(current, {
      ...(index === 0 && input.trackId ? { trackId: input.trackId } : {}),
      // The spec names the lane for each clip; `itemType` is only a fallback
      // for hand-built content, so do not let it override the spec here.
      trackType: spec.trackType,
      clip: {
        itemType: spec.itemType,
        name: spec.name,
        startMs: startMs + spec.startMs,
        durationMs: spec.durationMs,
        sourceInMs: 0,
        sourceDurationMs: spec.durationMs,
        color: spec.color,
        payload: spec.payload,
      },
    });
    if (!result.clip) {
      return {
        take,
        error: `Inserting "${spec.name}" failed: ${result.error ?? 'unknown error'}`,
      };
    }
    current = result.take;
    clipIds.push(result.clip.id);
  }

  return { take: current, primitive: manifest, clipIds };
}

/**
 * Build the clip patch for a variable change on a placed primitive. Changes are
 * merged over the stored vars, validated against the pinned manifest, and the
 * existing payload is kept so transforms, keyframes and animations survive.
 */
export function buildPrimitiveVarsUpdate(
  payload: StudioClipPayload | undefined,
  changes: Record<string, unknown>,
  registry: PrimitiveRegistry = getPrimitiveRegistry(),
): PrimitiveVarsUpdate {
  const primitive = payload?.primitive;
  if (!primitive) {
    return { ok: false, error: 'This clip is not a primitive clip' };
  }

  const resolution = registry.resolvePinned(
    primitive.primitiveId,
    primitive.primitiveVersion,
  );
  if (resolution.status !== 'exact') {
    return {
      ok: false,
      error: describePinnedPrimitiveProblem(primitive, resolution),
    };
  }

  const manifest = resolution.manifest;
  const resolved = resolvePrimitiveVars(manifest, {
    ...primitive.vars,
    ...changes,
  });
  const variableProblem = describeVariableProblems(manifest, resolved);
  if (variableProblem) return { ok: false, error: variableProblem };

  return {
    ok: true,
    manifest,
    vars: resolved.vars,
    patch: {
      ...('durationMs' in changes
        ? { durationMs: resolveDurationMs(manifest, resolved.vars) }
        : {}),
      payload: {
        ...payload,
        primitive: { ...primitive, vars: resolved.vars },
      },
    },
  };
}

/**
 * Update variables on an inserted native or code `primitive` clip, validating
 * against its manifest so unknown keys and out-of-range values are rejected.
 */
export function setPrimitiveVars(
  take: StudioTake,
  input: SetPrimitiveVarsInput,
  registry: PrimitiveRegistry = getPrimitiveRegistry(),
): SetPrimitiveVarsResult {
  const found = findClip(take, input.clipId);
  if (!found) {
    return { take, error: `Clip ${input.clipId} not found` };
  }

  const update = buildPrimitiveVarsUpdate(
    found.clip.payload,
    input.vars,
    registry,
  );
  if (!update.ok) return { take, error: update.error };

  const updated = updateClip(take, input.clipId, update.patch);
  if (!updated.clip) {
    return { take, error: updated.error ?? 'Failed to update primitive vars' };
  }

  return { take: updated.take, clip: updated.clip, vars: update.vars };
}
