/**
 * main/tools/motion-verify-tool.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Verification in the Motion loop:
 * - lintMotionProject: preflight checks (blocking + warnings).
 * - renderMotionPreview: renders a still PNG frame via the hidden export
 *   window and returns a `qeda-media://motion-preview/...` URL (capped at 6 per turn).
 */

import { tool } from 'ai';
import { z } from 'zod';
import { preflightMotionExport } from '../../lib/motion/export/preflight';
import type { MotionToolContext } from './motion';

const MAX_PREVIEWS_PER_TURN = 6;

export type MotionPreviewRequest = {
  sceneId?: string;
  time?: number;
  width?: number;
};

export type MotionPreviewResponse = {
  url: string;
  width: number;
  height: number;
  sceneId: string;
  time: number;
};

export interface MotionVerifyContext extends MotionToolContext {
  renderPreview?: (req: MotionPreviewRequest) => Promise<MotionPreviewResponse>;
}

export function createMotionVerifyTool(context: MotionVerifyContext) {
  let previewCount = 0;

  const lintMotionProject = tool({
    description:
      'Lint the current Motion document: blocking export issues (missing scene, bad output size/fps, missing assets, unknown node types) and warnings. Call after major changes.',
    inputSchema: z.object({ sceneId: z.string().optional() }),
    execute: async ({ sceneId }) => {
      const doc = context.getDocument();
      const scene = sceneId ? doc.scenes.find((candidate) => candidate.id === sceneId) : undefined;
      if (sceneId && !scene) {
        return {
          ok: false,
          issues: [{
            severity: 'blocking' as const,
            code: 'MOTION_SCENE_MISSING',
            message: `Scene "${sceneId}" is not present in this project.`,
            action: 'Select an existing scene.',
          }],
          nodeCount: doc.scenes.reduce((sum, candidate) => sum + candidate.nodes.length, 0),
          revision: doc.revision,
        };
      }
      const issues = preflightMotionExport(doc, {
        // A fixed six-second window used to fail every scene shorter than six
        // seconds and hid defects after that point.
        ...(scene ? { range: { start: 0, end: scene.timeline.duration, sceneId: scene.id } } : {}),
      });
      return {
        ok: issues.filter((issue) => issue.severity === 'blocking').length === 0,
        issues,
        nodeCount: doc.scenes.reduce((sum, candidate) => sum + candidate.nodes.length, 0),
        revision: doc.revision,
      };
    },
  });

  const renderMotionPreview = tool({
    description:
      'Render a still PNG frame of the active (or specified) scene at a given time in seconds using the hidden export renderer. Returns { url, width, height, sceneId, time }. Capped at 6 per turn. Use for visual verification after major changes; optionally follow with scorePreview.',
    inputSchema: z.object({
      sceneId: z.string().optional().describe('Scene ID to render (defaults to active scene).'),
      time: z.number().min(0).optional().describe('Time in seconds (defaults to 0).'),
      width: z.number().int().min(160).max(1920).optional().describe('Output width in pixels (defaults to 960).'),
    }),
    execute: async ({ sceneId, time, width }) => {
      if (!context.renderPreview) {
        return {
          success: false as const,
          available: false,
          error:
            'Motion preview renderer is unavailable in this context. Use lintMotionProject and the editor viewport.',
        };
      }
      if (previewCount >= MAX_PREVIEWS_PER_TURN) {
        return {
          success: false as const,
          available: true,
          error: `Per-turn preview limit (${MAX_PREVIEWS_PER_TURN}) reached.`,
        };
      }
      previewCount += 1;
      try {
        const result = await context.renderPreview({ sceneId, time, width });
        return {
          success: true as const,
          available: true,
          ...result,
        };
      } catch (err) {
        return {
          success: false as const,
          available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  return { lintMotionProject, renderMotionPreview };
}

export type MotionVerifyTools = ReturnType<typeof createMotionVerifyTool>;
