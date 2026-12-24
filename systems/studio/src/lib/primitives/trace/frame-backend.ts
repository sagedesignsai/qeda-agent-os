/**
 * Injectable Trace frame serializer. The Trace authoring renderer stays in
 * `src/` until that system is extracted; Studio only consumes SVG frames.
 */

import type { TraceProject } from '@qeda/ipc-contracts';

export interface TraceProgramFrameSvgRequest {
  project: TraceProject;
  localTimeMs: number;
  width: number;
  height: number;
  includeSubtitles?: boolean;
}

export type TraceProgramFrameSvg = (
  request: TraceProgramFrameSvgRequest,
) => string;

let renderer: TraceProgramFrameSvg | null = null;

export function setTraceProgramFrameSvg(next: TraceProgramFrameSvg | null): void {
  renderer = next;
}

export function traceProgramFrameSvg(
  request: TraceProgramFrameSvgRequest,
): string {
  if (!renderer) {
    throw new Error(
      'Trace program frame renderer is not bound. Call setTraceProgramFrameSvg() during boot.',
    );
  }
  return renderer(request);
}
