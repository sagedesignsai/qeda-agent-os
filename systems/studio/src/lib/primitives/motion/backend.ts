/**
 * lib/studio/primitives/motion/backend.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pluggable raster-frame backend for Motion programs. Keeping this registry
 * small lets pure timeline tests resolve Motion frames without loading the
 * WebGL renderer, while the browser installs the real R3F host on first use.
 */

import type { MotionProgramSnapshot } from '../../types';

export interface MotionProgramFrameRequest {
  key: string;
  snapshot: MotionProgramSnapshot;
  /** Program-local time in seconds, already quantized to the document fps. */
  timeSeconds: number;
  width: number;
  height: number;
}

export interface MotionProgramFrameResult {
  key: string;
  bitmap: ImageBitmap;
}

export interface MotionProgramFrameBackend {
  renderFrame(
    request: MotionProgramFrameRequest,
  ): Promise<MotionProgramFrameResult>;
}

let activeBackend: MotionProgramFrameBackend | null = null;

export function setMotionProgramFrameBackend(
  backend: MotionProgramFrameBackend | null,
): void {
  activeBackend = backend;
}

export function getMotionProgramFrameBackend(): MotionProgramFrameBackend | null {
  return activeBackend;
}
