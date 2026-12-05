/**
 * main/tools/builder-package.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Package-level tools shared by every Model Builder mode.
 *
 * The preview document is a viewer, but its tagged model assets are the package.
 * These tools let the agent inspect the package it has produced, audit it
 * against the mode budget, and give it a final display name before the user
 * imports it into Motion.
 */

import { tool } from 'ai';
import { z } from 'zod';
import type { MotionToolContext } from './motion';
import { planMotionCommand } from '../../lib/motion/engine-contract.js';
import {
  collectLatestBuilderPackage,
  readBuilderPackageMetadata,
  summarizeBuilderPackage,
} from '../../lib/builder/model-package';
import { getBuilderModeConfig } from '../builder/modes/index.js';

function latestPackage(context: MotionToolContext) {
  return collectLatestBuilderPackage(context.getDocument());
}

function assetTriangles(metadata: Record<string, unknown> | undefined): number | null {
  if (!metadata) return null;
  const report = metadata.report;
  if (report && typeof report === 'object' && !Array.isArray(report)) {
    const count = (report as Record<string, unknown>).tri_count;
    if (typeof count === 'number' && Number.isFinite(count)) return count;
  }
  const stats = metadata.stats;
  if (stats && typeof stats === 'object' && !Array.isArray(stats)) {
    const count = (stats as Record<string, unknown>).triangles;
    if (typeof count === 'number' && Number.isFinite(count)) return count;
  }
  return null;
}

export function createBuilderPackageTools(context: MotionToolContext) {
  const status = tool({
    description:
      'Inspect the model package the builder has produced so far: collections, bytes, triangle counts and the package id Motion will use when importing.',
    inputSchema: z.object({}),
    execute: async () => {
      const pkg = latestPackage(context);
      if (!pkg) {
        return {
          success: false as const,
          error:
            'No builder package yet. Generate or import a model first; the package is derived from tagged model assets in the preview document.',
        };
      }
      const summary = summarizeBuilderPackage(pkg);
      const mode = getBuilderModeConfig(pkg.mode);
      const bytesFraction = summary.bytes / mode.packageByteBudget;
      const trianglesFraction =
        summary.triangles == null ? null : summary.triangles / mode.triangleBudget;
      return {
        success: true as const,
        packageId: pkg.packageId,
        name: pkg.name,
        mode: pkg.mode,
        collectionCount: summary.collectionCount,
        collections: pkg.collections.map((collection) => ({
          name: collection.name,
          bytes: collection.asset.byteSize,
          triangles: assetTriangles(collection.asset.metadata),
          path: collection.asset.path,
        })),
        bytes: summary.bytes,
        triangles: summary.triangles,
        budgets: {
          bytes: mode.packageByteBudget,
          triangles: mode.triangleBudget,
          bytesFraction,
          trianglesFraction,
          withinBudget:
            bytesFraction <= 1 &&
            (trianglesFraction == null || trianglesFraction <= 1),
        },
      };
    },
  });

  const audit = tool({
    description:
      'Audit the current builder package against its mode budget. Use before finalizing. Reports missing collections, triangle/byte overruns and per-collection metadata. This does not run Blender; use builder.architect.audit for geometry-level checks.',
    inputSchema: z.object({}),
    execute: async () => {
      const pkg = latestPackage(context);
      if (!pkg) {
        return {
          success: false as const,
          issues: ['No tagged model assets in the preview document.'],
        };
      }
      const mode = getBuilderModeConfig(pkg.mode);
      const summary = summarizeBuilderPackage(pkg);
      const issues: string[] = [];
      if (summary.collectionCount === 0) {
        issues.push('The package has no collections.');
      }
      if (summary.bytes > mode.packageByteBudget) {
        issues.push(
          `Package is ${(summary.bytes / 1024 / 1024).toFixed(1)} MB; budget is ${(mode.packageByteBudget / 1024 / 1024).toFixed(0)} MB. Split or simplify the model.`,
        );
      }
      if (summary.triangles != null && summary.triangles > mode.triangleBudget) {
        issues.push(
          `Package has ${summary.triangles.toLocaleString()} triangles; budget is ${mode.triangleBudget.toLocaleString()}.`,
        );
      }
      for (const collection of pkg.collections) {
        const triangles = assetTriangles(collection.asset.metadata);
        if (triangles == null) {
          issues.push(
            `Collection "${collection.name}" has no triangle report. Run the Blender audit or re-generate with a report.`,
          );
        }
        if (!collection.asset.hash || collection.asset.hash === 'builtin') {
          issues.push(
            `Collection "${collection.name}" has no content hash; Motion cannot resolve it as a bundled asset.`,
          );
        }
      }
      return {
        success: issues.length === 0,
        packageId: pkg.packageId,
        name: pkg.name,
        mode: pkg.mode,
        collections: summary.collectionCount,
        bytes: summary.bytes,
        triangles: summary.triangles,
        budgets: {
          bytes: mode.packageByteBudget,
          triangles: mode.triangleBudget,
        },
        issues,
      };
    },
  });

  const reset = tool({
    description:
      'Remove the current package’s model nodes from the preview so the next generation starts clean. Use before rebuilding an asset you are replacing. This does not touch the user’s Motion project.',
    inputSchema: z.object({}),
    execute: async () => {
      const pkg = latestPackage(context);
      if (!pkg) {
        return {
          success: true as const,
          removed: 0,
          message: 'No tagged package nodes to reset.',
        };
      }
      const doc = context.getDocument();
      const nodes = doc.scenes.find((scene) => scene.id === doc.activeSceneId)?.nodes ??
        doc.scene.nodes;
      const assetIds = new Set(pkg.collections.map((collection) => collection.asset.id));
      const nodeIds = new Set(pkg.collections.map((collection) => collection.nodeId));
      const operations: Array<{ op: string; [key: string]: unknown }> = [];
      for (const node of nodes) {
        if (nodeIds.has(node.id)) {
          operations.push({ op: 'scene.node.remove', nodeId: node.id });
        }
      }
      for (const assetId of assetIds) {
        operations.push({ op: 'asset.remove', assetId });
      }
      if (operations.length === 0) {
        return { success: true as const, removed: 0 };
      }
      const plan = planMotionCommand(doc, operations as never, {
        now: new Date().toISOString(),
      });
      const result = context.apply(plan);
      return {
        success: true as const,
        removed: pkg.collections.length,
        ...result,
      };
    },
  });

  const finalize = tool({
    description:
      'Name the model package before the user imports it into Motion. Updates the package metadata on every collection asset. This does not create a Motion scene.',
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(80)
        .describe('Human-readable package/group name, e.g. "Solomon Morewa Sports Complex".'),
    }),
    execute: async ({ name }) => {
      const pkg = latestPackage(context);
      if (!pkg) {
        return {
          success: false as const,
          error: 'No builder package to name. Generate a model first.',
        };
      }
      const operations = pkg.collections.map((collection) => {
        const metadata = collection.asset.metadata ?? {};
        const builder = readBuilderPackageMetadata(collection.asset);
        return {
          op: 'asset.update-metadata' as const,
          assetId: collection.asset.id,
          metadata: {
            ...metadata,
            builderPackage: {
              ...(builder ?? {
                packageId: pkg.packageId,
                mode: pkg.mode,
                collection: collection.name,
              }),
              packageId: pkg.packageId,
              name,
              mode: pkg.mode,
              collection: collection.name,
              createdAt: builder?.createdAt ?? collection.asset.createdAt,
            },
          },
        };
      });
      const result = context.apply(
        planMotionCommand(context.getDocument(), operations, {
          now: new Date().toISOString(),
        }),
      );
      return {
        success: true as const,
        packageId: pkg.packageId,
        name,
        collections: pkg.collections.length,
        ...result,
      };
    },
  });

  return {
    'builder.package.status': status,
    'builder.package.audit': audit,
    'builder.package.reset': reset,
    'builder.package.finalize': finalize,
  };
}