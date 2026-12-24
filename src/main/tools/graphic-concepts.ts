import { randomUUID } from 'node:crypto';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { tool } from 'ai';
import { z } from 'zod';
import sharp from 'sharp';

import { sanitizeSvg } from './core.js';
import { reviewCompositionFrames } from '../trace/vision-review.js';

const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const CONCEPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_SVG_BYTES = 24 * 1024;
const PREVIEW_WIDTH = 720;

const conceptSchema = z.object({
  id: z.string().regex(CONCEPT_ID_PATTERN),
  name: z.string().min(1).max(80),
  direction: z.string().min(1).max(240),
  svg: z.string().min(40).max(MAX_SVG_BYTES),
});

function previewRoot(): string {
  return path.join(app.getPath('userData'), 'graphic-previews');
}

async function pruneOldPreviews(root: string): Promise<void> {
  const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
  try {
    for (const projectId of await readdir(root)) {
      if (!PROJECT_ID_PATTERN.test(projectId)) continue;
      const projectDir = path.join(root, projectId);
      for (const filename of await readdir(projectDir)) {
        if (!/^[a-f0-9-]{36}\.png$/.test(filename)) continue;
        const file = path.join(projectDir, filename);
        const info = await stat(file).catch(() => null);
        if (info && info.mtimeMs < cutoff) {
          const { unlink } = await import('node:fs/promises');
          await unlink(file).catch(() => {});
        }
      }
    }
  } catch {
    // Preview cleanup is best-effort; it must not block concept generation.
  }
}

export const proposeGraphicConceptsTool = tool({
  description:
    'Render three distinct art-directed SVG concepts as temporary previews for the user to choose from. Does not save them as project assets. After the user selects a concept, refine it and use generateGraphic to save the finished SVG and PNG.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project receiving the final selected graphic (defaults to inbox).'),
    title: z.string().min(1).max(120).describe('Subject or purpose shared by the concepts.'),
    concepts: z
      .array(conceptSchema)
      .length(3)
      .describe('Exactly three visually distinct directions, each with its own concept idea and complete SVG.'),
  }),
  execute: async ({ projectId, title, concepts }) => {
    try {
      const safeProjectId = (projectId || 'inbox').trim();
      if (!PROJECT_ID_PATTERN.test(safeProjectId)) {
        return { success: false, error: 'Invalid projectId.' };
      }

      const root = path.resolve(previewRoot(), safeProjectId);
      const rootBoundary = path.resolve(previewRoot()) + path.sep;
      if (!root.startsWith(rootBoundary)) {
        return { success: false, error: 'Path traversal rejected.' };
      }
      await mkdir(root, { recursive: true });
      await pruneOldPreviews(previewRoot());

      const frames: Array<{ timeMs: number; label: string; png: Buffer }> = [];
      const rendered = [];
      let canvas = { width: PREVIEW_WIDTH, height: PREVIEW_WIDTH };
      for (const concept of concepts) {
        const svg = sanitizeSvg(concept.svg);
        const id = randomUUID();
        const svgBuffer = Buffer.from(svg, 'utf8');
        const renderer = sharp(svgBuffer);
        const metadata = await renderer.metadata();
        const png = await renderer
          .resize({ width: PREVIEW_WIDTH, withoutEnlargement: true })
          .png()
          .toBuffer();
        if (frames.length === 0) {
          canvas = {
            width: metadata.width ?? PREVIEW_WIDTH,
            height: metadata.height ?? PREVIEW_WIDTH,
          };
        }
        await writeFile(path.join(root, `${id}.png`), png);
        frames.push({ timeMs: frames.length, label: concept.name, png });
        rendered.push({
          id: concept.id,
          previewId: id,
          name: concept.name,
          direction: concept.direction,
          svg,
          previewUrl: `qeda-media://illustration/preview/${safeProjectId}/${id}.png`,
        });
      }

      const review = await reviewCompositionFrames({
        projectName: title,
        canvas,
        frames,
        focus:
          'Compare the three graphic concepts. Identify which directions are genuinely distinct, assess concept-to-brief fit, composition, visual hierarchy, craft and thumbnail readability. Flag literal, generic, empty or template-like execution. Do not choose for the user; give concise observations keyed to each option.',
      });

      return {
        success: true,
        title,
        projectId: safeProjectId,
        concepts: rendered,
        visualReview: review,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
