/**
 * tools/vision.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Vision tools for agents — read-only inspection operations.
 *
 * These are exposed to all agents (Studio Copilot, Motion, Trace, Chat, etc.)
 * and require NO user approval (read-only operations).
 */

import { tool } from 'ai';
import { z } from 'zod';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { app } from 'electron';
import { visionSystem } from '../ai/vision-system.js';

async function resolveLocalMediaUrl(value: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('imageUrl must be a local qeda-media URL.');
  }
  if (url.protocol !== 'qeda-media:') {
    throw new Error('Only local qeda-media URLs can be scored through imageUrl.');
  }

  let segments: string[];
  try {
    segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new Error('The media URL contains invalid path encoding.');
  }

  const root = path.join(app.getPath('userData'), url.hostname === 'illustration'
    ? 'illustrations'
    : 'motion-previews');
  let candidate: string;
  if (url.hostname === 'illustration' && segments.length === 1 &&
      /^[A-Za-z0-9_-]+\.(?:png|svg)$/i.test(segments[0])) {
    candidate = path.join(root, segments[0]);
  } else if (url.hostname === 'motion-preview' && segments.length === 2 &&
      /^[A-Za-z0-9_-]+$/.test(segments[0]) &&
      /^[A-Za-z0-9_-]+\.png$/i.test(segments[1])) {
    candidate = path.join(root, segments[0], segments[1]);
  } else {
    throw new Error('imageUrl must refer to a generated illustration or Motion preview.');
  }

  const resolvedRoot = await fs.realpath(root);
  const resolved = await fs.realpath(candidate);
  if (!resolved.startsWith(`${resolvedRoot}${path.sep}`) || !(await fs.stat(resolved)).isFile()) {
    throw new Error('The media URL does not resolve to an allowed local image.');
  }
  return resolved;
}

export const visionTools = {
  /**
   * Inspect what is currently visible in an editor viewport.
   * Read-only: no approval needed.
   */
  analyzeViewport: tool({
    description:
      'Inspect what is currently visible in an editor viewport (Studio, Motion, Trace, Workspace). ' +
      'Returns UI layout, focus area, and any visual issues detected. Use this before making edits to understand context.',
    inputSchema: z.object({
      appName: z
        .enum(['studio', 'motion', 'trace', 'workspace'])
        .describe('Which editor to inspect'),
      question: z
        .string()
        .optional()
        .describe('Optional specific question to answer about the viewport'),
    }),
    execute: async ({ appName, question }) => {
      const result = await visionSystem.analyzeViewport(appName, question);
      if (!result.success) {
        return {
          success: false,
          error: result.error,
          timingMs: result.timingMs,
        };
      }
      return {
        success: true,
        analysis: result.data,
        modelUsed: result.modelUsed,
        timingMs: result.timingMs,
      };
    },
  }),

  /**
   * Score a preview render against a brief.
   * Read-only: no approval needed.
   */
  scorePreview: tool({
    description:
      'Score a rendered preview (3D Blender GLB, Trace SVG, video frame, illustration, Motion preview, etc.) against its intended design brief. ' +
      'Use imageUrl for generated qeda-media://illustration/... or qeda-media://motion-preview/... images; arbitrary URLs are refused. ' +
      'Returns a match score (0–1) and specific issues to refine. Call after generation to validate.',
    inputSchema: z.object({
      imagePath: z.string().optional().describe('Existing local preview image path (PNG/JPG).'),
      imageUrl: z.string().optional().describe('Generated qeda-media:// illustration or Motion preview URL.'),
      brief: z.string().min(3).describe('What the render is supposed to be'),
      criteria: z
        .enum(['geometry', 'animation', 'styling', 'composition'])
        .optional()
        .describe('What aspect to prioritize in scoring'),
    }).refine((input) => Boolean(input.imagePath) !== Boolean(input.imageUrl), {
      message: 'Provide exactly one of imagePath or imageUrl.',
    }),
    execute: async ({ imagePath, imageUrl, brief, criteria }) => {
      let localPath: string;
      try {
        localPath = imageUrl ? await resolveLocalMediaUrl(imageUrl) : imagePath!;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      const result = await visionSystem.scoreAsset(localPath, brief, criteria);
      if (!result.success) {
        return {
          success: false,
          error: result.error,
          timingMs: result.timingMs,
        };
      }
      return {
        success: true,
        match: result.data?.match,
        issues: result.data?.issues,
        strengths: result.data?.strengths,
        suggestions: result.data?.suggestions,
        modelUsed: result.modelUsed,
        timingMs: result.timingMs,
      };
    },
  }),

  /**
   * Validate a composite layout.
   * Read-only: no approval needed.
   */
  validateComposition: tool({
    description:
      'Validate a composite layout: multi-element scene, captions over video, UI mockup, etc. ' +
      'Checks alignment, balance, visual hierarchy. Returns validation report.',
    inputSchema: z.object({
      imagePath: z
        .string()
        .describe('Screenshot of the composition to validate'),
      spec: z
        .string()
        .describe(
          'Specification of what the composition should look like (e.g., "multi-track video with 3 clips and effects")',
        ),
    }),
    execute: async ({ imagePath, spec }) => {
      const result = await visionSystem.validateComposition(imagePath, spec);
      if (!result.success) {
        return {
          success: false,
          error: result.error,
          timingMs: result.timingMs,
        };
      }
      return {
        success: true,
        valid: result.data?.valid,
        warnings: result.data?.warnings,
        errors: result.data?.errors,
        metrics: result.data?.visualMetrics,
        modelUsed: result.modelUsed,
        timingMs: result.timingMs,
      };
    },
  }),

  /**
   * Check if two visuals are consistent.
   * Read-only: no approval needed.
   */
  checkConsistency: tool({
    description:
      'Compare two visual states for consistency: do the colors/styling/scale/alignment match? ' +
      'Used to validate multi-pass iterations match a reference.',
    inputSchema: z.object({
      imagePath1: z.string().describe('Path to reference/first image'),
      imagePath2: z.string().describe('Path to current/second image'),
      dimension: z
        .enum(['color', 'style', 'scale', 'alignment'])
        .describe('Which aspect to check for consistency'),
    }),
    execute: async ({ imagePath1, imagePath2, dimension }) => {
      const result = await visionSystem.checkConsistency(
        imagePath1,
        imagePath2,
        dimension,
      );
      if (!result.success) {
        return {
          success: false,
          error: result.error,
          timingMs: result.timingMs,
        };
      }
      return {
        success: true,
        consistent: result.data?.consistent,
        difference: result.data?.difference,
        modelUsed: result.modelUsed,
        timingMs: result.timingMs,
      };
    },
  }),
};
