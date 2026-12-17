/**
 * Portable frame adapter for embedding a native Trace document in another
 * renderer. The Trace project remains the source of truth; callers request a
 * frame at local time and choose the output raster size.
 */

import type { TraceProject } from './types';
import { staticSvgMarkup } from './serialize/svg-markup';

export interface TraceProgramFrameRequest {
  project: TraceProject;
  /** Time relative to the start of the Trace program. */
  localTimeMs: number;
  width: number;
  height: number;
  /** Trace's spoken subtitles are normally represented by Showcase captions. */
  includeSubtitles?: boolean;
}

/**
 * Serialize one deterministic Trace frame as a self-contained SVG image.
 *
 * The output SVG uses the requested raster dimensions while retaining Trace's
 * original viewBox and aspect-ratio behavior. This makes it suitable for
 * conversion to an ImageBitmap by the Showcase preview/export renderers.
 */
export function traceProgramFrameSvg({
  project,
  localTimeMs,
  width,
  height,
  includeSubtitles = false,
}: TraceProgramFrameRequest): string {
  if (!Number.isFinite(width) || Math.round(width) < 1) {
    throw new RangeError('Trace program frame width must be a positive number.');
  }
  if (!Number.isFinite(height) || Math.round(height) < 1) {
    throw new RangeError('Trace program frame height must be a positive number.');
  }
  if (!Number.isFinite(localTimeMs)) {
    throw new RangeError('Trace program frame time must be finite.');
  }
  if (!Number.isFinite(project.width) || project.width <= 0 ||
      !Number.isFinite(project.height) || project.height <= 0) {
    throw new RangeError('Trace program must have positive canvas dimensions.');
  }

  const timeMs = Math.max(0, Math.min(project.durationMs, localTimeMs));
  const source = staticSvgMarkup(project, timeMs, {
    size: false,
    subtitles: includeSubtitles,
  });
  const openingTagEnd = source.indexOf('>');
  if (!source.startsWith('<svg ') || openingTagEnd < 0) {
    throw new Error('Trace frame serializer did not produce an SVG root.');
  }

  const root = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(
    width,
  )}" height="${Math.round(height)}" viewBox="0 0 ${project.width} ${project.height}" preserveAspectRatio="xMidYMid meet">`;

  // Keep the serializer's children (defs, backgrounds, camera and element
  // graph) intact; only the outer raster dimensions differ for the host.
  const sourceRoot = source.slice(0, openingTagEnd + 1);
  const sourceViewBox = `viewBox="0 0 ${project.width} ${project.height}"`;
  if (!sourceRoot.includes(sourceViewBox)) {
    throw new Error('Trace frame serializer returned an unexpected viewBox.');
  }
  return root + source.slice(openingTagEnd + 1);
}
