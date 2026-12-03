/**
 * main/tools/model-builder-subagent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Model Builder as a subagent (AI SDK 7 pattern).
 *
 * The Model Builder `ToolLoopAgent` is exposed to a parent agent (Motion
 * Copilot, Desktop Agent) as a single `buildModel` tool. The parent delegates
 * context-heavy 3D construction to an isolated subagent; only a concise
 * summary returns to the parent context.
 *
 * Since Model Builder now produces a model package instead of editing the
 * project scene directly, the subagent runs against an ephemeral preview
 * document and imports the resulting package into the live project once, as
 * ordinary undoable ops. That keeps the parent's scene untouched while the
 * builder works and preserves the grouped-collection import contract.
 */
import { readUIMessageStream, toUIMessageStream, tool } from 'ai';
import { z } from 'zod';
import { createModelBuilderAgent } from '../ai/model-builder-agent';
import type { ModelTarget } from '../ai/fallback';
import { createBlankMotionDocument } from '../../lib/motion/defaults';
import { applyMotionOps } from '../../lib/motion/ops';
import type { MotionApplyResult } from '../../lib/motion/plan';
import { planMotionCommand } from '../../lib/motion/engine-contract';
import {
  buildBuilderPackageImportOps,
  collectLatestBuilderPackage,
} from '../../lib/builder/model-package';
import type { MotionToolContext } from './motion';

export interface ModelBuilderSubagentOptions {
  getDocument: MotionToolContext['getDocument'];
  apply: MotionToolContext['apply'];
  /** Optional model target for the subagent; defaults to activeProvider/Model. */
  target?: ModelTarget;
  /** Real project id for staging generated GLBs into the project bundle. */
  projectId?: string;
}

export interface ModelBuilderSubagentSummary {
  success: boolean;
  summary: string;
  nodesAdded: number;
  assetsAdded: number;
  revision: number;
  packageId?: string;
  collections?: number;
  text?: string;
}

const buildModelInputSchema = z.object({
  task: z
    .string()
    .min(3)
    .max(4000)
    .describe('Self-contained modeling task, e.g. "Build a low-poly chair: seat, back, 4 legs, wood material". Include scene context the subagent needs.'),
  mode: z
    .enum(['hard-surface', 'architect'])
    .default('hard-surface')
    .describe('Builder mode: use "architect" for buildings, sports complexes, or architectural structures; "hard-surface" for props/objects.'),
  style: z
    .enum(['lowpoly', 'pbr', 'stylized'])
    .optional()
    .describe('Preferred material style if Blender generation is used.'),
});

function previewDocument(projectId: string | undefined, name: string) {
  const doc = createBlankMotionDocument({
    id: projectId ?? `model-builder-subagent-${Date.now()}`,
    name: 'Model Builder',
  });
  // The preview is a viewer; the starter headline is not part of the package.
  const nodes = doc.scene.nodes.filter((node) => node.type !== 'text.title');
  doc.scene.nodes = nodes;
  doc.scenes = doc.scenes.map((scene) =>
    scene.id === doc.activeSceneId ? { ...scene, nodes } : scene,
  );
  return doc;
}

export function createModelBuilderSubagentTool(opts: ModelBuilderSubagentOptions) {
  return tool({
    description:
      'Delegate a complex 3D modeling task to the Model Builder subagent. ' +
      'The subagent autonomously plans and builds a model package (geometry, materials, optional collections) and imports it into the current scene as one grouped collection. ' +
      'Use for hero assets or multi-part models; for simple node tweaks use motion.scene.director directly.',
    inputSchema: buildModelInputSchema,
    // Streaming subagent per SDK docs 06-subagents.mdx: generator yields
    // accumulated UIMessages as preliminary results so the UI shows progress.
    execute: async function* ({ task, mode }, { abortSignal }) {
      const before = opts.getDocument();
      const beforeNodes = before.scenes.reduce((s, sc) => s + sc.nodes.length, 0);
      const beforeAssets = before.assets.length;
      const beforeRevision = before.revision;

      // The builder works against its own preview; the user's project is only
      // touched by the final package import after the agent has finished.
      let preview = previewDocument(opts.projectId, task.slice(0, 80));
      const packageId = `builder-package:${opts.projectId ?? before.meta.id}:subagent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const applyPreview = (plan: ReturnType<typeof planMotionCommand>): MotionApplyResult => {
        const next = applyMotionOps(preview, plan.ops);
        preview = next;
        return {
          document: next,
          revision: next.revision,
          applied: plan.ops.length,
          diff: plan.diff,
          warnings: [],
        };
      };

      const subagent = await createModelBuilderAgent({
        getDocument: () => preview,
        apply: applyPreview,
        target: opts.target,
        projectId: opts.projectId,
        mode,
        builderPackageId: packageId,
        forSubagent: true,
      });

      try {
        const result = await subagent.stream({
          prompt: task,
          abortSignal,
        });

        for await (const message of readUIMessageStream({
          stream: toUIMessageStream({ stream: result.stream as never }),
        })) {
          yield message;
        }

        const text = (await result.text)?.trim() ?? 'Model build complete.';
        const builderPackage = collectLatestBuilderPackage(preview);
        let importError: string | undefined;
        let imported = false;
        if (builderPackage) {
          try {
            const projectNow = opts.getDocument();
            const importPlan = buildBuilderPackageImportOps(
              projectNow,
              builderPackage,
            );
            const applied = opts.apply(
              planMotionCommand(projectNow, importPlan.ops, {
                now: new Date().toISOString(),
              }),
            );
            imported = applied.applied > 0;
            const applyError = applied.warnings.find(
              (warning) => warning.code === 'APPLY_ERROR',
            );
            if (applyError) importError = applyError.message;
          } catch (error) {
            importError = error instanceof Error ? error.message : String(error);
          }
        }

        const after = opts.getDocument();
        const afterNodes = after.scenes.reduce((s, sc) => s + sc.nodes.length, 0);
        const afterAssets = after.assets.length;
        const success = Boolean(builderPackage) && imported && !importError;

        const summary: ModelBuilderSubagentSummary = {
          success,
          summary:
            `Built task: ${task.slice(0, 120)}.` +
            ` Package ${builderPackage?.collections.length ?? 0} collection(s);` +
            ` nodes ${beforeNodes}→${afterNodes}, assets ${beforeAssets}→${afterAssets}, revision ${beforeRevision}→${after.revision}.` +
            (importError ? ` Import failed: ${importError}.` : '') +
            ` Subagent said: ${text.slice(0, 800)}`,
          nodesAdded: afterNodes - beforeNodes,
          assetsAdded: afterAssets - beforeAssets,
          revision: after.revision,
          packageId: builderPackage?.packageId,
          collections: builderPackage?.collections.length,
          text,
        };
        return summary;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          summary: `Model Builder subagent failed: ${message}`,
          nodesAdded: 0,
          assetsAdded: 0,
          revision: beforeRevision,
        } as ModelBuilderSubagentSummary;
      }
    },
    // Keep the parent context clean: the model sees only the summary.
    // Preliminary (streamed) messages are replaced by the final summary.
    toModelOutput: ({ output }) => {
      const s = output as unknown as ModelBuilderSubagentSummary | undefined;
      if (!s || typeof s !== 'object' || !('summary' in s)) {
        return { type: 'text' as const, value: 'Model Builder subagent completed.' };
      }
      return { type: 'text' as const, value: s.summary };
    },
  });
}

export type ModelBuilderSubagentTool = ReturnType<typeof createModelBuilderSubagentTool>;