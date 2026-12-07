/**
 * main/tools/illustration.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * `illustrate` — deterministic drawing for every agent, with a visual review.
 *
 * WHY SVG, NOT A DIFFUSION MODEL
 * ──────────────────────────────
 * Agents need to make diagrams, charts, annotated mockups and simple vector
 * art. A diffusion model is the wrong tool for that: it cannot place a label
 * reliably, it cannot keep a bar height tied to a number, and it costs money on
 * every iteration. SVG is text, deterministic, resolution-independent, and
 * cheap to edit — the model writes the geometry, `sharp` rasterizes it, and the
 * user can keep the editable source.
 *
 * "SEE WHAT THEY ILLUSTRATED"
 * ───────────────────────────
 * A text-only model cannot look at the PNG it just produced. After rasterizing,
 * the tool therefore runs the app's vision chain (`ai/vision-system.ts`) over
 * the PNG and returns a written review — match score, specific issues,
 * strengths, and suggestions. That is the tight loop: illustrate → read the
 * review → fix the markup/data → illustrate again. If no vision model is
 * configured the illustration still succeeds; `reviewed` is false and the
 * caller can use `scorePreview` / `validateComposition` later.
 *
 * TWO INPUT MODES
 * ───────────────
 *   • `svg`   — full SVG markup. Use for diagrams, icons, flowcharts, annotated
 *               scenes, and freeform vector art.
 *   • `chart` — structured labels + series. Use for data. The tool owns scales,
 *               axes and legends so the bars/lines actually match the numbers.
 *
 * SAFETY
 * ──────
 * SVG is sanitized before writing (see `illustration/svg.ts`): scripts, event
 * handlers, `foreignObject`, and external references are removed so neither
 * `sharp` nor the renderer will execute or fetch anything. Filenames are
 * generated ids, never model-authored paths, and `qeda-media://illustration/…`
 * resolves only those ids.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';
import { visionSystem } from '../ai/vision-system.js';
import {
  ILLUSTRATION_DIR_NAME,
  illustrationUrl,
} from '../../lib/illustration.js';
import { illustrationDirectory } from '../media/illustrations.js';
import { renderChartSvg, type ChartSpec } from './illustration/chart.js';
import { sanitizeSvg } from './illustration/svg.js';

/** Longest edge of the rasterized PNG. Keeps vision calls cheap and legible. */
const MAX_RASTER_EDGE = 2048;

const chartSchema = z.object({
  type: z
    .enum(['bar', 'line', 'area', 'pie'])
    .describe(
      'bar = grouped/stacked bars, line = trend, area = filled trend, pie = shares of a whole.',
    ),
  title: z.string().optional().describe('Chart title, drawn inside the image.'),
  labels: z
    .array(z.string().min(1))
    .min(1)
    .max(40)
    .describe('Category labels, one per data point.'),
  series: z
    .array(
      z.object({
        name: z.string().min(1).describe('Legend label for this series.'),
        values: z
          .array(z.number().min(0))
          .min(1)
          .describe('One non-negative value per label.'),
        color: z
          .string()
          .optional()
          .describe('Optional hex colour, e.g. "#6366f1".'),
      }),
    )
    .min(1)
    .max(8)
    .describe('One or more data series. A pie chart needs exactly one.'),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  stacked: z
    .boolean()
    .optional()
    .describe('Stack bars instead of grouping them. Ignored by line/area/pie.'),
});

export interface IllustrationReview {
  score?: number;
  issues?: string[];
  strengths?: string[];
  suggestions?: string[];
  model?: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const nodeRequire = createRequire(__filename);

/**
 * `sharp` is a native module, so it is loaded on the first illustration rather
 * than at process startup. Node's native `import()` works in the packaged CJS
 * main process, but Jest's VM refuses a dynamic import without
 * `--experimental-vm-modules`; the `require` fallback keeps this tool testable
 * end-to-end without changing the test runner flags.
 */
type SharpFactory = typeof import('sharp');

async function loadSharp(): Promise<SharpFactory> {
  try {
    const mod = await import('sharp');
    return ((mod as { default?: SharpFactory }).default ?? mod) as SharpFactory;
  } catch {
    return nodeRequire('sharp') as SharpFactory;
  }
}

function svgFor(input: {
  svg?: string;
  chart?: z.infer<typeof chartSchema>;
  width: number;
  height: number;
  theme: 'light' | 'dark';
}): { svg: string; warnings: string[]; width: number; height: number } {
  if (input.svg && input.chart) {
    throw new Error(
      'Pass either `svg` or `chart`, not both. Use `chart` for data and `svg` for diagrams/illustrations.',
    );
  }
  if (!input.svg && !input.chart) {
    throw new Error(
      'Pass `svg` (a complete <svg> document) or `chart` (structured labels + series).',
    );
  }

  if (input.chart) {
    const spec: ChartSpec = {
      type: input.chart.type,
      title: input.chart.title,
      labels: input.chart.labels,
      series: input.chart.series,
      xLabel: input.chart.xLabel,
      yLabel: input.chart.yLabel,
      stacked: input.chart.stacked,
    };
    const svg = renderChartSvg(spec, {
      width: input.width,
      height: input.height,
      theme: input.theme,
    });
    return {
      svg,
      warnings: [],
      width: input.width,
      height: input.height,
    };
  }

  const sanitized = sanitizeSvg(input.svg as string);
  if (!sanitized.ok) throw new Error(sanitized.error);
  return {
    svg: sanitized.svg,
    warnings: sanitized.warnings,
    width: sanitized.width,
    height: sanitized.height,
  };
}

export const illustrateTool = tool({
  description:
    'Create a deterministic illustration WITHOUT a diffusion model. ' +
    'Pass `chart` with labels + series for data visuals (bar/line/area/pie) — the tool computes scales, axes and legends. ' +
    'Pass `svg` with a complete <svg> document for diagrams, flowcharts, icons, annotated mockups or freeform vector art. ' +
    'The tool rasterizes the result to PNG and, when a vision model is configured, returns a written review of what is actually visible ' +
    '(match score, issues, suggestions). Iterate: illustrate → read the review → fix → illustrate again. ' +
    'Use the returned `url` (qeda-media://illustration/…) in your answer.',
  inputSchema: z.object({
    brief: z
      .string()
      .min(3)
      .describe(
        'What the illustration must communicate. Used as the brief for the visual review.',
      ),
    svg: z
      .string()
      .optional()
      .describe(
        'A complete SVG document beginning with <svg>. Prefer viewBox + width/height. Use text elements for labels, not HTML. Keep it under 512 KB.',
      ),
    chart: chartSchema
      .optional()
      .describe(
        'Structured chart data. Use instead of `svg` when the image is primarily data.',
      ),
    width: z
      .number()
      .int()
      .min(240)
      .max(4096)
      .default(1200)
      .describe('Output width in pixels.'),
    height: z
      .number()
      .int()
      .min(180)
      .max(4096)
      .default(800)
      .describe('Output height in pixels.'),
    theme: z
      .enum(['light', 'dark'])
      .default('light')
      .describe('Background/text theme.'),
    review: z
      .boolean()
      .default(true)
      .describe(
        'Run a vision model over the rendered PNG and return a written review. Disable only when iterating quickly and you do not need the check.',
      ),
  }),
  execute: async ({ brief, svg, chart, width, height, theme, review }) => {
    let rendered: ReturnType<typeof svgFor>;
    try {
      rendered = svgFor({ svg, chart, width, height, theme });
    } catch (err) {
      return { success: false as const, error: errorMessage(err) };
    }

    const id = `ill-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    const svgName = `${id}.svg`;
    const pngName = `${id}.png`;

    try {
      const directory = illustrationDirectory();
      await fs.mkdir(directory, { recursive: true });

      const svgPath = path.join(directory, svgName);
      const pngPath = path.join(directory, pngName);
      await fs.writeFile(svgPath, rendered.svg, 'utf8');

      // Dynamic import keeps `sharp` (a native module) out of the module graph
      // that the capability tests and renderer imports walk at startup.
      const sharp = await loadSharp();
      const png = await sharp(Buffer.from(rendered.svg, 'utf8'), {
        density: 72,
      })
        // Honour the requested width (the tool's contract) while preserving the
        // drawing's aspect ratio, then cap the long edge so vision calls stay
        // cheap. Charts are generated at exactly width×height, so this is a
        // no-op for them; hand-authored SVGs may have any aspect ratio.
        .resize({
          width: Math.min(width, MAX_RASTER_EDGE),
          fit: 'inside',
        })
        .resize({
          width: MAX_RASTER_EDGE,
          height: MAX_RASTER_EDGE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .png()
        .toBuffer();
      await fs.writeFile(pngPath, png);

      const meta = await sharp(png).metadata();

      let reviewResult:
        | { reviewed: true; review: IllustrationReview }
        | { reviewed: false; reviewError?: string } = {
        reviewed: false,
      };

      if (review) {
        const scored = await visionSystem.scoreAsset(
          pngPath,
          brief,
          'composition',
        );
        if (scored.success && scored.data) {
          reviewResult = {
            reviewed: true,
            review: {
              score: scored.data.match,
              issues: scored.data.issues,
              strengths: scored.data.strengths,
              suggestions: scored.data.suggestions,
              model: scored.modelUsed,
            },
          };
        } else {
          reviewResult = {
            reviewed: false,
            reviewError: scored.error ?? 'Vision review unavailable.',
          };
        }
      }

      return {
        success: true as const,
        id,
        brief,
        mode: chart ? 'chart' : 'svg',
        width: meta.width ?? rendered.width,
        height: meta.height ?? rendered.height,
        bytes: png.byteLength,
        svgPath,
        pngPath,
        url: illustrationUrl(pngName),
        svgUrl: illustrationUrl(svgName),
        ...reviewResult,
        warnings: rendered.warnings,
        note:
          'The PNG is renderer-addressable via `url`; the editable source is `svgUrl`. ' +
          'If the review found issues, correct the SVG or chart data and call illustrate again. ' +
          'Do not claim you attached, emailed or exported the image — only link it.',
      };
    } catch (err) {
      return {
        success: false as const,
        error: `Illustration failed: ${errorMessage(err)}`,
      };
    }
  },
});

export { ILLUSTRATION_DIR_NAME, renderChartSvg, sanitizeSvg, type ChartSpec };
