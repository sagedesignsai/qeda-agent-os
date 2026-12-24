/**
 * main/tools/worldbuilder.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Motion Copilot tools for building map-grounded 3D worlds and swapping
 * instanced property/foliage/traffic GLB pools.
 */

import { tool } from 'ai';
import { z } from 'zod';

import { planMotionCommand } from '../../lib/motion/engine-contract.js';
import type { GeoPoint } from '../../lib/motion/worldbuilder/types.js';
import { getMotionAssetStore, getMotionProjectStore } from '../motion/service.js';
import { WorldbuilderService } from '../motion/worldbuilder/service.js';
import type { MotionToolContext } from './motion.js';

const geoPointSchema: z.ZodType<GeoPoint> = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export function createWorldbuilderTools(context: MotionToolContext) {
  const generateFromLocation = tool({
    description:
      'Generate a real-world 3D site (graded DEM terrain, asphalt roads, sidewalks, instanced houses/apartments/commercial buildings, trees, traffic/pedestrian splines, interactive hotspots, and day/night sky) from a geographic bounding box or center point. ' +
      'Optionally pass a `heroParcel` polygon to clear and flatten the hero development lot for Model Builder.',
    inputSchema: z.object({
      bbox: z
        .object({
          south: z.number().min(-90).max(90),
          west: z.number().min(-180).max(180),
          north: z.number().min(-90).max(90),
          east: z.number().min(-180).max(180),
        })
        .optional()
        .describe('Explicit geographic bounding box. Provide either bbox or center+radiusMeters.'),
      center: geoPointSchema.optional().describe('Center coordinate if bbox is omitted.'),
      radiusMeters: z.number().min(80).max(1500).default(250).describe('Half-width in meters when using center.'),
      heroParcel: z
        .array(geoPointSchema)
        .min(3)
        .optional()
        .describe('Polygon of the Hero Site to clear and flatten for custom architectural staging.'),
      flattenHeroParcel: z.boolean().default(true),
      synthesizeSparseLots: z.boolean().default(true),
      foliageDensity: z.number().min(0).max(1).default(0.5),
      trafficDensity: z.number().min(0).max(1).default(0.6),
      timeOfDay: z.number().min(0).max(24).default(15.5),
      replaceExistingWorld: z.boolean().default(true),
    }),
    execute: async (input) => {
      try {
        const doc = context.getDocument();
        const projectId = context.projectId ?? doc.meta.id;
        let bbox = input.bbox;
        if (!bbox) {
          if (!input.center) {
            return { success: false, error: 'Provide either `bbox` or `center`.' };
          }
          const dLat = input.radiusMeters / 111_320;
          const dLon =
            input.radiusMeters /
            (111_320 * Math.max(0.1, Math.cos((input.center.lat * Math.PI) / 180)));
          bbox = {
            south: input.center.lat - dLat,
            north: input.center.lat + dLat,
            west: input.center.lon - dLon,
            east: input.center.lon + dLon,
          };
        }

        const service = new WorldbuilderService(
          getMotionProjectStore(),
          getMotionAssetStore(),
        );
        const built = await service.buildWorld(
          {
            projectId,
            bbox,
            heroParcel: input.heroParcel,
            flattenHeroParcel: input.flattenHeroParcel,
            synthesizeSparseLots: input.synthesizeSparseLots,
            foliageDensity: input.foliageDensity,
            trafficDensity: input.trafficDensity,
            timeOfDay: input.timeOfDay,
            replaceExistingWorld: input.replaceExistingWorld,
            pools: {},
          },
          doc,
        );

        const plan = planMotionCommand(doc, built.ops, {
          now: new Date().toISOString(),
          summary: 'Build 3D world from map selection',
        });
        const applied = context.apply(plan);
        const failure = applied.warnings.find((w) => w.code === 'APPLY_ERROR');
        return {
          success: !failure,
          ...(failure ? { error: failure.message } : {}),
          worldGroupId: built.worldGroupId,
          dataSource: built.dataSource,
          ...(built.fallbackMessage ? { fallbackMessage: built.fallbackMessage } : {}),
          bounds: built.bounds,
          stats: built.stats,
          applied: applied.applied,
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });

  const swapModelPool = tool({
    description:
      'Swap the instanced GLB model pool on a `world.instanced-props` or `world.traffic-spline` node without rebuilding terrain or roads.',
    inputSchema: z.object({
      nodeId: z.string().min(1),
      poolAssetIds: z.array(z.string().min(1)).min(1),
    }),
    execute: async ({ nodeId, poolAssetIds }) => {
      try {
        const doc = context.getDocument();
        const plan = planMotionCommand(
          doc,
          [{ op: 'world.swapModelPool', nodeId, poolAssetIds }],
          { now: new Date().toISOString(), summary: 'Swap Worldbuilder model pool' },
        );
        const applied = context.apply(plan);
        const failure = applied.warnings.find((w) => w.code === 'APPLY_ERROR');
        return {
          success: !failure,
          ...(failure ? { error: failure.message } : {}),
          applied: applied.applied,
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
    'worldbuilder.generateFromLocation': generateFromLocation,
    'worldbuilder.swapModelPool': swapModelPool,
  };
}
