/**
 * main/tools/illustration/svg.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Validate and sanitize model-authored SVG before it is rasterized or served.
 *
 * The `illustrate` tool deliberately accepts SVG text: it is resolution
 * independent, deterministic, cheap to generate, and needs no diffusion model.
 * But the text comes from a model, so it is treated as untrusted input:
 *
 *   • `<script>`, `<foreignObject>`, `<iframe>`, `<object>` and `<embed>` are
 *     removed. `foreignObject` is the SVG-equivalent of an iframe and can carry
 *     arbitrary HTML.
 *   • Event-handler attributes (`onload`, `onclick`, …) are removed.
 *   • `href` / `xlink:href` values are removed unless they are same-document
 *     (`#id`) or inline data images. That keeps `librsvg` from making network
 *     requests while rasterizing, which would turn "draw a diagram" into an
 *     outbound fetch.
 *   • `@import` and external `url(http…)` references are stripped for the same
 *     reason.
 *
 * Sanitization is conservative but not a full XML parser: it is paired with a
 * size cap and a root-element check, and the output is only ever rendered by
 * `sharp` (librsvg) or the app's own `<img>` tag. It is not a general-purpose
 * HTML sanitizer and should not be reused as one.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const MAX_SVG_BYTES = 512 * 1024;
const DEFAULT_WIDTH = 1200;
const DEFAULT_HEIGHT = 800;

export interface SanitizedSvg {
  ok: true;
  svg: string;
  width: number;
  height: number;
  warnings: string[];
}

export interface SvgError {
  ok: false;
  error: string;
}

export type SanitizeSvgResult = SanitizedSvg | SvgError;

function stripElement(svg: string, tag: string): string {
  const paired = new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
  const selfClosing = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
  return svg.replace(paired, '').replace(selfClosing, '');
}

function stripEventHandlerAttributes(svg: string): string {
  return svg.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function stripUnsafeHrefs(svg: string): string {
  return svg.replace(
    /((?:xlink:)?href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (
      match,
      _attr: string,
      quotedDouble?: string,
      quotedSingle?: string,
      bare?: string,
    ) => {
      const value = (quotedDouble ?? quotedSingle ?? bare ?? '').trim();
      if (value.startsWith('#') || /^data:image\//i.test(value)) return match;
      return '';
    },
  );
}

function stripCssEgress(svg: string): string {
  return svg
    .replace(/@import[^;]+;?/gi, '')
    .replace(/url\(\s*(['"]?)\s*https?:\/\/[^)]*\)/gi, 'none');
}

/**
 * Remove a document type declaration and any entity declarations.
 *
 * External entities are an XXE vector and internal ones a billion-laughs
 * vector for the rasterizer's XML parser. Illustrations have no legitimate need
 * for either, and the SVG namespace is added separately when missing.
 */
function stripDoctype(svg: string): string {
  return svg
    .replace(/<!DOCTYPE[\s\S]*?\]\s*>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!ENTITY[^>]*>/gi, '');
}

function numeric(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Read width/height/viewBox without a DOM, for layout and resizing. */
export function svgDimensions(svg: string): { width: number; height: number } {
  const width = numeric(svg.match(/\bwidth\s*=\s*["']([^"']+)["']/i)?.[1]);
  const height = numeric(svg.match(/\bheight\s*=\s*["']([^"']+)["']/i)?.[1]);

  const viewBox = svg.match(
    /\bviewBox\s*=\s*["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i,
  );
  const viewWidth = viewBox ? Number(viewBox[1]) : null;
  const viewHeight = viewBox ? Number(viewBox[2]) : null;

  return {
    width: width ?? (viewWidth && viewWidth > 0 ? viewWidth : DEFAULT_WIDTH),
    height:
      height ?? (viewHeight && viewHeight > 0 ? viewHeight : DEFAULT_HEIGHT),
  };
}

/**
 * Sanitize one model-authored SVG document.
 *
 * Returns a result object rather than throwing so the tool can hand the model
 * an actionable error ("your markup does not start with <svg>") instead of a
 * stack trace.
 */
export function sanitizeSvg(input: string): SanitizeSvgResult {
  if (typeof input !== 'string' || input.trim().length === 0) {
    return { ok: false, error: 'svg must be a non-empty string.' };
  }
  if (Buffer.byteLength(input, 'utf8') > MAX_SVG_BYTES) {
    return {
      ok: false,
      error: `svg is larger than ${Math.round(MAX_SVG_BYTES / 1024)} KB. Simplify the drawing or split it.`,
    };
  }

  const warnings: string[] = [];
  let svg = input
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/^<\?xml[^>]*>\s*/i, '')
    .replace(/^<!--[\s\S]*?-->\s*/, '')
    .trim();

  // A leading doctype would fail the root-element check below, and SVG needs
  // neither an external nor an internal subset.
  svg = stripDoctype(svg).trim();

  if (!/^<svg[\s>]/i.test(svg)) {
    return {
      ok: false,
      error:
        'svg must be a complete SVG document whose first element is <svg>. Wrap the drawing in <svg xmlns="http://www.w3.org/2000/svg" viewBox="...">…</svg>.',
    };
  }

  const before = svg;
  for (const tag of ['script', 'foreignObject', 'iframe', 'object', 'embed']) {
    svg = stripElement(svg, tag);
  }
  svg = stripEventHandlerAttributes(svg);
  svg = stripUnsafeHrefs(svg);
  svg = stripCssEgress(svg);

  if (svg !== before) {
    warnings.push(
      'Removed active content (scripts, event handlers, embedded HTML) and external references. If the drawing depended on them, it will render differently.',
    );
  }

  if (!/\bxmlns\s*=/.test(svg)) {
    svg = svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    warnings.push('Added the SVG namespace (xmlns).');
  }

  const { width, height } = svgDimensions(svg);
  return { ok: true, svg, width, height, warnings };
}
