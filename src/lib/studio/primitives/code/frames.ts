/**
 * lib/studio/primitives/code/frames.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure frame addressing for code primitives.
 *
 * Code primitives are sampled on a fixed 30 fps grid regardless of the export
 * frame rate. That makes the cache key (and therefore the pixels) independent of
 * how fast the project is exported or previewed, and lets a 60 fps export reuse
 * each code frame twice instead of re-running the sandbox.
 *
 * Deterministic by construction: no clocks, no randomness.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { primitiveVarsHash } from '../manifest';

/** Sampling rate for sandboxed code primitives. */
export const CODE_PRIMITIVE_FPS = 30;
export const CODE_PRIMITIVE_FRAME_MS = 1000 / CODE_PRIMITIVE_FPS;

/** Frame index for a clip-local time, clamped at zero. */
export function codePrimitiveFrameIndex(localTimeMs: number): number {
  if (!Number.isFinite(localTimeMs) || localTimeMs <= 0) return 0;
  // Epsilon guards 33.333… ms landing one ulp below the next index.
  return Math.floor((localTimeMs + 1e-6) / CODE_PRIMITIVE_FRAME_MS);
}

/** Clip-local time the sandbox is asked to render for a frame index. */
export function codePrimitiveFrameTimeMs(frameIndex: number): number {
  return Math.max(0, Math.round(frameIndex * CODE_PRIMITIVE_FRAME_MS));
}

/** Number of frames a clip of `durationMs` needs (inclusive of frame zero). */
export function codePrimitiveFrameCount(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 1;
  return codePrimitiveFrameIndex(durationMs) + 1;
}

export interface CodePrimitiveFrameAddress {
  primitiveId: string;
  primitiveVersion: string;
  vars: Record<string, unknown>;
  width: number;
  height: number;
  frameIndex: number;
  /** Identity of a recording texture supplied to the sandbox for this frame. */
  inputFrameKey?: string;
}

export type CodePrimitiveHostAddress = Omit<
  CodePrimitiveFrameAddress,
  'frameIndex' | 'inputFrameKey'
>;

/** Identity of the sandbox instance: manifest + vars + resolution. */
export function codePrimitiveHostKey(
  address: CodePrimitiveHostAddress,
): string {
  const varsHash = primitiveVarsHash(
    address.primitiveId,
    address.primitiveVersion,
    address.vars,
  );
  return [
    address.primitiveId,
    address.primitiveVersion,
    `${address.width}x${address.height}`,
    varsHash,
  ].join('|');
}

/**
 * Content-addressed frame key.
 *
 * Includes the manifest version and a hash of the resolved variables, so
 * editing a variable or upgrading a primitive can never reuse a stale bitmap.
 */
export function codePrimitiveFrameKey(
  address: CodePrimitiveFrameAddress,
): string {
  const inputFrame = address.inputFrameKey
    ? `|i${encodeURIComponent(address.inputFrameKey)}`
    : '';
  return `${codePrimitiveHostKey(address)}|f${address.frameIndex}${inputFrame}`;
}
