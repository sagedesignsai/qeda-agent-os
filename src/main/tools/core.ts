/**
 * main/tools/core.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared core toolkit for Qeda agents (Motion, Chat, Studio, Trace, etc.).
 *
 * Groups:
 *   - coreProjectTools      (getProjectBrief, projectFilesTools)
 *   - coreWebTools          (webSearch, fetchUrl, libraryDocs)
 *   - coreVisionTools       (analyzeViewport, scorePreview, validateComposition, checkConsistency)
 *   - coreVectorGraphicTools (generateVectorGraphic: shared Vector Graphics Specialist)
 *   - coreAgentTools        (union of the above)
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { tool } from 'ai';
import { z } from 'zod';
import sharp from 'sharp';

import { illustrationUrl } from '../../lib/illustration-media.js';
import { projectFilesTools } from './project-files.js';
import { createVectorGraphicSubagentTool } from '../ai/vector-graphic-agent.js';
import { createProjectBriefSubagentTool } from '../ai/project-brief-agent.js';
import { reviewCompositionFrames } from '../trace/vision-review.js';
import { libraryDocsTool } from './services.js';
import { visionTools } from './vision.js';
import { fetchUrlTool, webSearchTool } from './web.js';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strip scripts, event handlers, foreignObject, and external references from
 * model-authored SVG before passing it to sharp or serving it over qeda-media.
 */
export function sanitizeSvg(raw: string): string {
  let svg = raw.trim();
  if (/<!\s*(?:doctype|entity)\b/i.test(svg)) {
    throw new Error('SVG doctypes and entity declarations are not allowed.');
  }
  // CSS is a second URL/reference language inside SVG. Removing style blocks
  // and style attributes is safer than trying to parse every CSS escape form.
  svg = svg.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  svg = svg.replace(/<!--[\s\S]*?-->/g, '');
  svg = svg.replace(/<\?xml[\s\S]*?\?>/gi, '');
  // Remove dangerous elements and their contents.
  for (const tag of ['script', 'foreignObject', 'iframe', 'object', 'embed']) {
    const pair = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const self = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    svg = svg.replace(pair, '').replace(self, '');
  }
  // Remove inline event handlers (onload, onclick, etc.).
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // No linked resources are needed for an editable self-contained drawing.
  // Strip all href/src forms (quoted or unquoted), including file:, protocol-
  // relative URLs and data: payloads. Remove any remaining CSS URL attributes.
  svg = svg.replace(/\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/\s+[a-zA-Z_:][\w:.-]*\s*=\s*(?:"[^"]*url\s*\([^"]*"|'[^']*url\s*\([^']*'|[^\s>]*url\s*\([^\s>]*)/gi, '');
  svg = svg.replace(/url\s*\(\s*(['"]?)[^)]+\1\s*\)/gi, 'none');

  if (!/^\s*<svg\b/i.test(svg) || !/<\/svg\s*>\s*$/i.test(svg)) {
    throw new Error('SVG input must contain an <svg> root element.');
  }
  if (!/\bxmlns\s*=/.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export interface ChartSpec {
  kind: 'bar' | 'line';
  labels: string[];
  values: number[];
  unit?: string;
  accentColor?: string;
}

export function buildChartSvg(
  chart: ChartSpec,
  width: number,
  height: number,
  title?: string,
): string {
  const accent = /^#[0-9a-fA-F]{3,8}$/.test(chart.accentColor ?? '')
    ? chart.accentColor!
    : '#6366f1';
  const padL = 56;
  const padR = 24;
  const padT = title ? 48 : 24;
  const padB = 44;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);
  const count = Math.min(chart.labels.length, chart.values.length);
  const values = chart.values.slice(0, count);
  const labels = chart.labels.slice(0, count);
  const maxVal = Math.max(1e-6, ...values.map((v) => (Number.isFinite(v) ? v : 0)));

  const items: string[] = [];
  if (title) {
    items.push(
      `<text x="${padL}" y="28" fill="#f8fafc" font-family="Inter, system-ui, sans-serif" font-size="16" font-weight="600">${escapeXml(title)}</text>`,
    );
  }
  // Baseline & gridlines
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    const val = Math.round(((4 - i) / 4) * maxVal);
    items.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="#334155" stroke-width="1" />`,
      `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-family="Inter, system-ui, sans-serif" font-size="11">${val}${chart.unit ? escapeXml(chart.unit) : ''}</text>`,
    );
  }

  if (count > 0 && chart.kind === 'bar') {
    const slotW = plotW / count;
    const barW = Math.max(6, slotW * 0.62);
    for (let i = 0; i < count; i++) {
      const v = Math.max(0, values[i] ?? 0);
      const h = (v / maxVal) * plotH;
      const x = padL + i * slotW + (slotW - barW) / 2;
      const y = padT + plotH - h;
      items.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${accent}" />`,
        `<text x="${(x + barW / 2).toFixed(1)}" y="${padT + plotH + 20}" text-anchor="middle" fill="#cbd5e1" font-family="Inter, system-ui, sans-serif" font-size="11">${escapeXml(labels[i] ?? '')}</text>`,
      );
    }
  } else if (count > 0) {
    const pts: string[] = [];
    for (let i = 0; i < count; i++) {
      const v = Math.max(0, values[i] ?? 0);
      const x = padL + (count === 1 ? plotW / 2 : (i / (count - 1)) * plotW);
      const y = padT + plotH - (v / maxVal) * plotH;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      items.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${accent}" />`,
        `<text x="${x.toFixed(1)}" y="${padT + plotH + 20}" text-anchor="middle" fill="#cbd5e1" font-family="Inter, system-ui, sans-serif" font-size="11">${escapeXml(labels[i] ?? '')}</text>`,
      );
    }
    items.unshift(
      `<polyline fill="none" stroke="${accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(' ')}" />`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" rx="12" fill="#0f172a" />
  ${items.join('\n  ')}
</svg>`;
}

/**
 * Legacy deterministic SVG/chart rasterizer. Copilots no longer call this tool;
 * the shared `generateVectorGraphic` specialist replaces it.
 */
export const illustrateTool = tool({
  description:
    'Generate a crisp, deterministic 2D illustration or data chart from SVG or structured chart data, sanitize it, rasterize to PNG via sharp, and return a qeda-media://illustration/... URL. Never uses diffusion models.',
  inputSchema: z.object({
    title: z.string().max(120).optional().describe('Optional title for the chart or illustration.'),
    svg: z.string().max(120_000).optional().describe('Self-contained SVG markup (sanitized before rasterization).'),
    chart: z
      .object({
        kind: z.enum(['bar', 'line']),
        labels: z.array(z.string()).min(1).max(32),
        values: z.array(z.number()).min(1).max(32),
        unit: z.string().max(12).optional(),
        accentColor: z.string().max(16).optional(),
      })
      .optional()
      .describe('Structured chart data when generating a bar or line chart.'),
    width: z.number().int().min(128).max(2048).optional().default(800),
    height: z.number().int().min(128).max(2048).optional().default(480),
  }),
  execute: async ({ title, svg, chart, width, height }) => {
    if (!svg && !chart) {
      return {
        success: false as const,
        error: 'Provide either `svg` markup or a `chart` specification.',
      };
    }
    const rawSvg = chart ? buildChartSvg(chart, width, height, title) : svg!;
    const cleanSvg = sanitizeSvg(rawSvg);
    const hash = createHash('sha256').update(cleanSvg).digest('hex').slice(0, 16);
    const baseName = `ill_${hash}`;
    const pngName = `${baseName}.png`;
    const svgName = `${baseName}.svg`;

    const dir = path.join(app.getPath('userData'), 'illustrations');
    await mkdir(dir, { recursive: true });

    const pngBuffer = await sharp(Buffer.from(cleanSvg, 'utf8'))
      .resize({ width, height, fit: 'inside' })
      .png()
      .toBuffer();

    await writeFile(path.join(dir, svgName), cleanSvg, 'utf8');
    await writeFile(path.join(dir, pngName), pngBuffer);

    return {
      success: true as const,
      url: illustrationUrl(pngName),
      svgUrl: illustrationUrl(svgName),
      width,
      height,
      ...(title ? { title } : {}),
    };
  },
});

export const coreProjectTools = {
  getProjectBrief: createProjectBriefSubagentTool(),
  ...projectFilesTools,
};

export const coreWebTools = {
  webSearch: webSearchTool,
  fetchUrl: fetchUrlTool,
  libraryDocs: libraryDocsTool,
};

export const coreVisionTools = {
  ...visionTools,
};

export const generateGraphicTool = tool({
  description:
    'Save a validated, code-generated SVG graphic and rendered PNG raster illustration directly into the project directory (userData/projects/<projectId>/graphics) without creating a Trace project.',
  inputSchema: z.object({
    projectId: z.string().optional().describe('Target project ID (defaults to inbox).'),
    title: z.string().describe('Short title for the graphic.'),
    kind: z
      .enum(['illustration', 'diagram', 'chart', 'icon', 'pattern'])
      .optional()
      .default('illustration')
      .describe('Type of graphic.'),
    svg: z.string().describe('Valid, self-contained SVG markup (<svg ...>...</svg>).'),
    filename: z.string().optional().describe('Optional base filename (without extension).'),
    width: z.number().int().min(64).max(4096).optional().default(1200).describe('Raster PNG width in pixels.'),
    previewIds: z
      .array(z.string().regex(/^[a-f0-9-]{36}$/))
      .max(3)
      .optional()
      .describe('Temporary concept preview IDs to clean up after the selected final has been saved.'),
  }),
  execute: async ({ projectId, title, kind, svg, filename, width, previewIds }) => {
    try {
      const fs = require('node:fs') as typeof import('node:fs');
      const path = require('node:path') as typeof import('node:path');
      const { app } = require('electron') as typeof import('electron');

      const cleanSvg = sanitizeSvg(svg);
      const rawPid = (projectId || 'inbox').trim();
      if (!/^[a-zA-Z0-9_-]+$/.test(rawPid)) {
        return { success: false, error: 'Invalid projectId.' };
      }
      const safePid = rawPid;

      const projectsRoot = path.resolve(app.getPath('userData'), 'projects');
      const dir = path.resolve(projectsRoot, safePid, 'graphics');
      if (!dir.startsWith(projectsRoot + path.sep)) {
        return { success: false, error: 'Path traversal rejected.' };
      }
      fs.mkdirSync(dir, { recursive: true });

      const base =
        (filename || title)
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'graphic';
      const stamp = Date.now();
      const svgPath = path.join(dir, `${base}-${stamp}.svg`);
      const pngPath = path.join(dir, `${base}-${stamp}.png`);

      fs.writeFileSync(svgPath, cleanSvg, 'utf8');
      const png = await sharp(Buffer.from(cleanSvg, 'utf8'))
        .resize({ width, withoutEnlargement: false })
        .png()
        .toBuffer();
      fs.writeFileSync(pngPath, png);

      let visualReview;
      try {
        const metadata = await sharp(png).metadata();
        visualReview = await reviewCompositionFrames({
          projectName: title,
          canvas: { width: metadata.width ?? width, height: metadata.height ?? width },
          frames: [{ timeMs: 0, label: 'Final graphic', png }],
          focus:
            'Review this finished graphic for concept-to-brief fit, distinctiveness, composition, visual hierarchy, craft, readable details, clipping and empty areas. Flag concrete issues, not subjective stylistic preferences.',
        });
      } catch (error) {
        visualReview = {
          performed: false,
          model: null,
          notes: `Visual review unavailable: ${error instanceof Error ? error.message : String(error)}`,
        };
      }

      if (Array.isArray(previewIds)) {
        for (const previewId of previewIds) {
          if (!/^[a-f0-9-]{36}$/.test(previewId)) continue;
          const previewPath = path.resolve(
            app.getPath('userData'),
            'graphic-previews',
            safePid,
            `${previewId}.png`,
          );
          const previewRoot = path.resolve(
            app.getPath('userData'),
            'graphic-previews',
            safePid,
          );
          if (previewPath.startsWith(previewRoot + path.sep)) {
            try {
              fs.unlinkSync(previewPath);
            } catch {
              // Preview cleanup is best-effort.
            }
          }
        }
      }

      return {
        success: true,
        projectId: safePid,
        title,
        kind,
        svgPath,
        pngPath,
        assetUrl: `qeda-media://illustration/project/${safePid}/${path.basename(svgPath)}`,
        pngUrl: `qeda-media://illustration/project/${safePid}/${path.basename(pngPath)}`,
        visualReview,
      };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  },
});

export const coreVectorGraphicTools = {
  generateVectorGraphic: createVectorGraphicSubagentTool(),
  generateGraphic: generateGraphicTool,
};

export const coreAgentTools = {
  ...coreProjectTools,
  ...coreWebTools,
  ...coreVisionTools,
  ...coreVectorGraphicTools,
};

export const CORE_AGENT_GUIDE = `## Shared Core Toolkit
You also have Qeda's shared core tools:
- **Project**: \`getProjectBrief\` (a read-only subagent that returns a detailed brief for a focused question: status, progress, resources, memories, repo state, files and excerpts), \`listProjectFiles\`, \`readProjectFile\`.
- **Web**: \`webSearch\`, \`fetchUrl\`, \`libraryDocs\` (for external references or APIs).
- **Vision**: \`analyzeViewport\`, \`scorePreview\`, \`validateComposition\`, \`checkConsistency\`.
- **Graphics**: \`proposeGraphicConcepts\` renders three temporary visual directions; after the user chooses, \`generateGraphic\` saves the refined SVG and PNG in the project graphics folder. \`generateVectorGraphic\` is the separate Trace-editable graphics specialist.`;
