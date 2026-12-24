/**
 * lib/studio/primitives/native/motion-program.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Motion programs are rasterized by the offscreen R3F host and composited by
 * `rasterize-2d`. This handler reserves the native primitive entry so insertion
 * and program planning can validate it through the normal Showcase path.
 */

import type { NativePrimitiveHandler } from './types';

export const motionProgramHandler: NativePrimitiveHandler = {
  entry: 'native/motion-program',
  layer: 'content',
  space: 'content',
  layout: () => ({}),
  paint: () => {
    // The corresponding Motion frame bitmap is painted by the rasterizer.
  },
};
