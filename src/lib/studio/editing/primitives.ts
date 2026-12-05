/**
 * lib/studio/editing/primitives.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure primitive insertion and variable editing over a `StudioTake`.
 *
 *   - `recipe` primitives expand into ordinary clips via `materializePrimitive`,
 *     then land atomically through `addClip`.
 *   - `native` primitives land as a single `itemType: 'primitive'` clip whose
 *     `payload.primitive` carries `{ primitiveId, primitiveVersion, vars }`,
 *     rendered deterministically by the display-list pipeline.
 *   - `code` primitives land the same way and are rendered by the sandboxed
 *     iframe runtime through pre-captured `ImageBitmap` frames.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from '../primitives/manifest';
import { materializePrimitive } from '../primitives/materialize';
import { getNativePrimitiveHandler } from '../primitives/native/registry';
import { hasCodePrimitiveSource } from '../primitives/code/sources';
import {
  getPrimitiveRegistry,
  type PrimitiveRegistry,
} from '../primitives/registry';
import type { StudioClip, StudioTake } from '../types';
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

const SOURCE_PADDING_MS = 0;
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

  const resolved = resolvePrimitiveVars(manifest, input.vars ?? {});
  if (resolved.unknown.length > 0) {
    return {
      take,
      error: `Unknown variable${resolved.unknown.length === 1 ? '' : 's'} for ${manifest.id}: ${resolved.unknown.join(', ')}`,
    };
  }
  if (resolved.invalid.length > 0) {
    return {
      take,
      error: `Invalid variable value${resolved.invalid.length === 1 ? '' : 's'}: ${resolved.invalid.join('; ')}`,
    };
  }

  if (manifest.kind === 'native' || manifest.kind === 'code') {
    if (manifest.kind === 'native' && !getNativePrimitiveHandler(manifest.execution.entry)) {
      return {
        take,
        error: `No native renderer registered for "${manifest.execution.entry}" (${manifest.id})`,
      };
    }
    if (manifest.kind === 'code' && !hasCodePrimitiveSource(manifest.execution.entry)) {
      return {
        take,
        error: `No sandboxed source registered for "${manifest.execution.entry}" (${manifest.id})`,
      };
    }
    const durationMs = resolveDurationMs(manifest, resolved.vars);
    const result = addClip(take, {
      ...(input.trackId ? { trackId: input.trackId } : {}),
      trackType: 'overlays',
      clip: {
        itemType: 'primitive',
        name: manifest.title,
        startMs,
        durationMs,
        sourceInMs: 0,
        sourceDurationMs: durationMs,
        color: NATIVE_CLIP_COLOR,
        payload: {
          primitive: {
            primitiveId: manifest.id,
            primitiveVersion: manifest.version,
            vars: resolved.vars,
          },
        },
      },
    });
    if (!result.clip) {
      return {
        take,
        error: `Inserting "${manifest.title}" failed: ${result.error ?? 'unknown error'}`,
      };
    }
    return { take: result.take, primitive: manifest, clipIds: [result.clip.id] };
  }

  const materialized = materializePrimitive(manifest, resolved.vars);
  if (!materialized.success) {
    return { take, error: materialized.error };
  }

  let current = take;
  const clipIds: string[] = [];
  for (const [index, spec] of materialized.primitive.items.entries()) {
    const result = addClip(current, {
      ...(index === 0 && input.trackId ? { trackId: input.trackId } : {}),
      // The recipe names the lane for each clip; `itemType` is only a fallback
      // for hand-built content, so do not let it override the spec here.
      trackType: spec.trackType,
      clip: {
        itemType: spec.itemType,
        name: spec.name,
        startMs: startMs + spec.startMs,
        durationMs: spec.durationMs,
        sourceInMs: 0,
        sourceDurationMs: Math.max(SOURCE_PADDING_MS, spec.durationMs),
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
 * Update variables on an inserted native `primitive` clip, validating against
 * its manifest so unknown keys and out-of-range values are rejected cleanly.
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

  const primitive = found.clip.payload?.primitive;
  if (!primitive) {
    return {
      take,
      error: `Clip ${input.clipId} is not a primitive clip`,
    };
  }

  const manifest =
    registry.get(primitive.primitiveId, primitive.primitiveVersion) ??
    registry.get(primitive.primitiveId);
  if (!manifest) {
    return {
      take,
      error: `Manifest "${primitive.primitiveId}@${primitive.primitiveVersion}" not found`,
    };
  }

  const merged = { ...primitive.vars, ...input.vars };
  const resolved = resolvePrimitiveVars(manifest, merged);
  if (resolved.unknown.length > 0) {
    return {
      take,
      error: `Unknown variable${resolved.unknown.length === 1 ? '' : 's'} for ${manifest.id}: ${resolved.unknown.join(', ')}`,
    };
  }
  if (resolved.invalid.length > 0) {
    return {
      take,
      error: `Invalid variable value${resolved.invalid.length === 1 ? '' : 's'}: ${resolved.invalid.join('; ')}`,
    };
  }

  const durationPatch =
    'durationMs' in input.vars &&
    typeof resolved.vars.durationMs === 'number' &&
    resolved.vars.durationMs >= 100
      ? { durationMs: Math.round(resolved.vars.durationMs) }
      : {};

  const updated = updateClip(take, input.clipId, {
    ...durationPatch,
    payload: {
      ...found.clip.payload,
      primitive: {
        ...primitive,
        vars: resolved.vars,
      },
    },
  });

  if (!updated.clip) {
    return { take, error: updated.error ?? 'Failed to update primitive vars' };
  }

  return { take: updated.take, clip: updated.clip, vars: resolved.vars };
}
