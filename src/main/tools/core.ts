/**
 * main/tools/core.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared core toolkit for Qeda agents (Motion, Chat, Studio, Trace, etc.).
 *
 * Groups:
 *   - coreProjectTools      (getProjectContext, projectFilesTools, repoTools)
 *   - coreWebTools          (webSearch, fetchUrl, libraryDocs)
 *   - coreVisionTools       (analyzeViewport, scorePreview, validateComposition, checkConsistency)
 *   - coreIllustrationTools (illustrate: deterministic SVG/chart → sharp PNG)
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
import { renderProjectContext, resolveActiveProjectId } from '../ai/project-context.js';
import { getProject, projectResources, projectRollup } from '../db/projects.js';
import { getRecentProjectMemories } from './rag.js';
import { projectFilesTools } from './project-files.js';
import { repoTools } from './repo.js';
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

export const getProjectContextTool = tool({
  description:
    'Read structured context for the active (or specified) Qeda project: project metadata, task/activity rollup, linked resources (notebook, repo, motion/studio/music counts), and recent project memories.',
  inputSchema: z.object({
    projectId: z.string().optional().describe('Optional project ID; defaults to the active project.'),
  }),
  execute: async ({ projectId }) => {
    const resolvedId = resolveActiveProjectId(projectId);
    if (!resolvedId) {
      return { ok: false as const, error: 'No active project found.' };
    }
    const project = getProject(resolvedId);
    if (!project) {
      return { ok: false as const, error: `Project "${resolvedId}" not found.` };
    }
    const rollup = projectRollup(resolvedId);
    const resources = projectResources(resolvedId);
    const memories = getRecentProjectMemories(resolvedId, 5);
    const summary = renderProjectContext({ projectId: resolvedId });
    return {
      ok: true as const,
      projectId: resolvedId,
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
        status: project.status,
        deadline: project.deadline,
        repoPath: project.repo_path,
        notebookId: project.notebook_id,
      },
      rollup,
      resources,
      memories,
      summary,
    };
  },
});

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
  getProjectContext: getProjectContextTool,
  ...projectFilesTools,
  ...repoTools,
};

export const coreWebTools = {
  webSearch: webSearchTool,
  fetchUrl: fetchUrlTool,
  libraryDocs: libraryDocsTool,
};

export const coreVisionTools = {
  ...visionTools,
};

export const coreIllustrationTools = {
  illustrate: illustrateTool,
};

export const coreAgentTools = {
  ...coreProjectTools,
  ...coreWebTools,
  ...coreVisionTools,
  ...coreIllustrationTools,
};

export const CORE_AGENT_GUIDE = `## Shared Core Toolkit
You also have Qeda's shared core tools:
- **Project**: \`getProjectContext\`, \`listProjectFiles\`, \`readProjectFile\`, \`gitStatus\`, \`gitLog\`, \`gitDiffStat\`, \`grepSearch\`.
- **Web**: \`webSearch\`, \`fetchUrl\`, \`libraryDocs\` (for external references or APIs).
- **Vision**: \`analyzeViewport\`, \`scorePreview\`, \`validateComposition\`, \`checkConsistency\`.
- **Illustration**: \`illustrate\` (deterministic SVG/chart rasterizer; never diffusion).`;
