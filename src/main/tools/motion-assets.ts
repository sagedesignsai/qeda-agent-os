/**
 * main/tools/motion-assets.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Remote model catalog tools for Motion Copilot. Search and downloads reuse
 * Motion's allow-listed provider client and bundle asset pipeline; URLs from
 * the model are never fetched directly.
 */

import { tool } from 'ai';
import { z } from 'zod';
import { planMotionCommand } from '../../lib/motion/engine-contract.js';
import type { MotionAsset } from '../../lib/motion/types.js';
import { getMotionAssetStore } from '../motion/service.js';
import {
  MotionRemoteAssetClient,
  type MotionRemoteProviderId,
} from '../motion/remote-assets.js';
import type { MotionToolContext } from './motion.js';

export function createMotionAssetTools(
  context: MotionToolContext,
  options: { client?: MotionRemoteAssetClient } = {},
) {
  let client = options.client;
  const remoteClient = () =>
    (client ??= new MotionRemoteAssetClient(getMotionAssetStore()));

  const search = tool({
    description:
      'Search Motion’s supported downloadable 3D model catalogs (Poly Haven or Sketchfab). Returns catalog IDs, license, creator, attribution, and source page. Search results are not imported until motion.asset.import is called.',
    inputSchema: z.object({
      provider: z.enum(['polyhaven', 'sketchfab']),
      query: z.string().min(1).max(200),
      limit: z.number().int().min(1).max(20).optional().default(8),
    }),
    execute: async ({ provider, query, limit }) => {
      try {
        const result = await remoteClient().search({
          provider: provider as MotionRemoteProviderId,
          query,
          kind: 'model',
          limit,
        });
        return {
          success: true,
          providerCredit: result.providerCredit,
          total: result.total,
          hits: result.hits.map((hit) => ({
            id: hit.id,
            provider: hit.provider,
            name: hit.name,
            creator: hit.creator,
            license: hit.license,
            attribution: hit.attribution,
            pageUrl: hit.pageUrl,
            description: hit.description,
            thumbnailUrl: hit.thumbnailUrl,
          })),
          note:
            'Use the exact provider and id from a result with motion.asset.variants, then import a selected GLB variant. Check the license and attribution before using the model.',
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  const variants = tool({
    description:
      'List available downloadable model variants and license/attribution for a Poly Haven or Sketchfab result. Pass the exact provider and asset id returned by motion.asset.search.',
    inputSchema: z.object({
      provider: z.enum(['polyhaven', 'sketchfab']),
      assetId: z.string().min(1).max(200),
    }),
    execute: async ({ provider, assetId }) => {
      try {
        return {
          success: true,
          ...(await remoteClient().variants({
            provider: provider as MotionRemoteProviderId,
            assetId,
            kind: 'model',
          })),
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  const importModel = tool({
    description:
      'Download a selected Poly Haven or Sketchfab 3D model into the active saved Motion project and register it as a Motion asset. This downloads real model data over the network. Use the exact provider, asset id, and variant id returned by the catalog tools; preserve the license and attribution in the project. After import, add a model.gltf node referencing the returned assetId to place it in the scene.',
    inputSchema: z.object({
      provider: z.enum(['polyhaven', 'sketchfab']),
      assetId: z.string().min(1).max(200),
      variantId: z.string().min(1).max(100),
      name: z.string().min(1).max(100).optional(),
    }),
    execute: async ({ provider, assetId, variantId, name }) => {
      const projectId = context.projectId;
      if (!projectId) {
        return {
          success: false,
          error:
            'Remote models can only be imported into a saved Motion project. Save the project and try again.',
        };
      }

      try {
        const staged = await remoteClient().import(projectId, {
          provider: provider as MotionRemoteProviderId,
          assetId,
          kind: 'model',
          variantId,
        });
        if (staged.errors.length || staged.items.length === 0) {
          if (staged.items.length > 0) {
            await getMotionAssetStore().cancelImports(
              projectId,
              staged.items.map((item) => item.importId),
            );
          }
          return {
            success: false,
            errors: staged.errors,
            error: staged.errors.map((item) => item.message).join('; ') || 'The provider returned no model files.',
          };
        }

        const commits = staged.items.map((item) => ({
          importId: item.importId,
          kind: 'model' as const,
          metadata: {
            remoteProvenance: staged.provenance[item.importId],
          },
        }));
        const committed = await getMotionAssetStore().commitAssets(projectId, commits);
        if (committed.errors.length || committed.assets.length !== staged.items.length) {
          return {
            success: false,
            errors: committed.errors,
            error:
              committed.errors.map((item) => item.message).join('; ') ||
              'The staged model could not be committed to the Motion project.',
          };
        }

        const document = context.getDocument();
        const operations = committed.assets.map((asset, index) => {
          const provenance = staged.provenance[staged.items[index].importId];
          const enriched: MotionAsset = {
            ...asset,
            ...(name && committed.assets.length === 1 ? { name } : {}),
            metadata: {
              ...(asset.metadata ?? {}),
              remoteProvenance: provenance,
            },
          };
          return { op: 'asset.add' as const, ...enriched };
        });
        const plan = planMotionCommand(document, operations, {
          now: new Date().toISOString(),
          summary: `Import ${committed.assets.length} remote Motion model${committed.assets.length === 1 ? '' : 's'}`,
        });
        const applied = context.apply(plan);
        const failure = applied.warnings.find((warning) => warning.code === 'APPLY_ERROR');
        if (failure) {
          return {
            success: false,
            error: failure.message,
            committedButUnregistered: committed.assets.map((asset) => asset.name),
          };
        }

        return {
          success: true,
          assets: committed.assets.map((asset, index) => ({
            assetId: asset.id,
            name: name && committed.assets.length === 1 ? name : asset.name,
            kind: asset.kind,
            byteSize: asset.byteSize,
            license: staged.provenance[staged.items[index].importId]?.license,
            creator: staged.provenance[staged.items[index].importId]?.creator,
            attribution: staged.provenance[staged.items[index].importId]?.attribution,
            pageUrl: staged.provenance[staged.items[index].importId]?.sourceUrl,
            providerCredit: staged.provenance[staged.items[index].importId]?.providerCredit,
          })),
          instruction:
            'Place the imported asset with motion.scene.director using type "model.gltf" and props.assetId equal to the returned assetId.',
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  return {
    'motion.asset.search': search,
    'motion.asset.variants': variants,
    'motion.asset.import': importModel,
  };
}

export type MotionAssetTools = ReturnType<typeof createMotionAssetTools>;
