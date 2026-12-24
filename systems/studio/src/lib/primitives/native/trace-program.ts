/**
 * Trace programs are rasterized by the async frame preparation stage and
 * composited by `rasterize-2d`. This handler reserves the native primitive
 * entry so insertion and program planning can validate it through the normal
 * Showcase primitive path.
 */

import type { NativePrimitiveHandler } from './types';

export const traceProgramHandler: NativePrimitiveHandler = {
  entry: 'native/trace-program',
  layer: 'content',
  space: 'content',
  layout: () => ({}),
  paint: () => {
    // The corresponding Trace SVG bitmap is painted by the rasterizer.
  },
};
