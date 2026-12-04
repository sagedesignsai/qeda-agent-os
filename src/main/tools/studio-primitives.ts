/**
 * tools/studio-primitives.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Agent-facing composer tools over the primitive registry.
 *
 * These follow the same resolve → pure edit → persist → notify pattern as
 * `studio-editing.ts`. The composer can only use registered primitives: there
 * is no "write arbitrary clip code" tool, which is what keeps agent output
 * editable and deterministic.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { tool } from 'ai';
import { z } from 'zod';
import {
  insertPrimitive,
  materializeProjectTracks,
  setPrimitiveVars,
} from '../../lib/studio/editing/index.js';
import type { StudioTake } from '../../lib/studio/types.js';
import {
  PRIMITIVE_CATEGORIES,
  PRIMITIVE_KINDS,
  PRIMITIVE_ASPECTS,
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from '../../lib/studio/primitives/manifest.js';
import { getPrimitiveRegistry } from '../../lib/studio/primitives/registry.js';
import type { StudioEditingToolContext } from './studio-editing.js';

const takeIdSchema = z
  .string()
  .optional()
  .describe('Take/project id (defaults to the active take)');

const varsSchema = z
  .record(z.string(), z.unknown())
  .optional()
  .describe(
    'Variable overrides keyed by variable id. Unknown ids are rejected; omitted ids use the manifest defaults.',
  );

function compactPrimitive(manifest: PrimitiveManifest) {
  return {
    id: manifest.id,
    version: manifest.version,
    kind: manifest.kind,
    category: manifest.category,
    title: manifest.title,
    description: manifest.description,
    durationMs: manifest.durationMs,
    tags: manifest.tags,
    useWhen: manifest.useWhen,
    avoidWhen: manifest.avoidWhen,
    capabilities: manifest.capabilities ?? {},
  };
}

export function createStudioPrimitiveTools(ctx: StudioEditingToolContext) {
  const persist = (take: StudioTake): StudioTake => ctx.persist?.(take) ?? take;

  const resolve = (takeId?: string) => {
    const take = ctx.resolveTake(takeId);
    if (!take) {
      return {
        take: null,
        error: `Take ${takeId || '(active)'} not found. Record or open a Studio project first.`,
      } as const;
    }
    return { take, error: null } as const;
  };

  return {
    listPrimitives: tool({
      description:
        'List the content primitive shelf (effects, zooms, text styles, shapes and product-demo recipes) with selection metadata. Call this before insertPrimitive; use useWhen/avoidWhen to choose, not the title alone.',
      inputSchema: z.object({
        query: z.string().optional().describe('Free-text search'),
        category: z.enum(PRIMITIVE_CATEGORIES).optional(),
        kind: z.enum(PRIMITIVE_KINDS).optional(),
        tags: z.array(z.string()).optional(),
        aspect: z.enum(PRIMITIVE_ASPECTS).optional(),
      }),
      execute: async ({ query, category, kind, tags, aspect }) => {
        const registry = getPrimitiveRegistry();
        const primitives = registry.list({ query, category, kind, tags, aspect });
        return {
          success: true,
          count: primitives.length,
          primitives: primitives.map(compactPrimitive),
        };
      },
    }),

    describePrimitive: tool({
      description:
        'Describe one primitive: typed variables with defaults and selection guidance. Call before inserting so variable ids and enum options are exact.',
      inputSchema: z.object({
        id: z.string().describe('Primitive id from listPrimitives'),
        version: z.string().optional().describe('Pin an exact version'),
      }),
      execute: async ({ id, version }) => {
        const registry = getPrimitiveRegistry();
        const manifest = registry.get(id, version);
        if (!manifest) {
          return { success: false, error: `Unknown primitive "${id}"` };
        }
        const entry = registry.getEntry(id, version);
        return {
          success: true,
          primitive: {
            ...compactPrimitive(manifest),
            packId: entry?.packId ?? null,
            source: entry?.source ?? null,
            variables: manifest.variables.map((variable) => ({
              id: variable.id,
              label: variable.label,
              type: variable.type,
              default: variable.default,
              group: variable.group,
              min: variable.min,
              max: variable.max,
              step: variable.step,
              options: variable.options,
              description: variable.description,
            })),
            defaults: resolvePrimitiveVars(manifest).vars,
            pairsWith: manifest.pairsWith ?? [],
          },
        };
      },
    }),

    insertPrimitive: tool({
      description:
        'Insert a recipe or native primitive into the project timeline. Recipe primitives materialise into editable clips; native primitives land as a single editable primitive clip. Provide only the variables the user chose; unknown variable ids are rejected.',
      inputSchema: z.object({
        takeId: takeIdSchema,
        primitiveId: z.string().describe('Primitive id from listPrimitives'),
        version: z.string().optional(),
        vars: varsSchema,
        startMs: z
          .number()
          .min(0)
          .optional()
          .describe('Composition-time insertion point (defaults to 0)'),
        trackId: z
          .string()
          .optional()
          .describe('Track for the primary clip; siblings choose their own lanes'),
      }),
      execute: async ({ takeId, primitiveId, version, vars, startMs, trackId }) => {
        const { take, error } = resolve(takeId);
        if (!take) return { success: false, error };

        const result = insertPrimitive(materializeProjectTracks(take), {
          primitiveId,
          version,
          vars,
          startMs,
          trackId,
        });
        if (!result.primitive || !result.clipIds) {
          return { success: false, error: result.error ?? 'Insert failed' };
        }

        const saved = persist(result.take);
        ctx.notify();
        return {
          success: true,
          primitive: compactPrimitive(result.primitive),
          clipIds: result.clipIds,
          project: {
            takeId: saved.id,
            trackCount: saved.tracks?.length ?? 0,
            clipCount: (saved.tracks ?? []).reduce(
              (count, track) => count + track.clips.length,
              0,
            ),
          },
        };
      },
    }),

    setPrimitiveVars: tool({
      description:
        'Update variable values on an inserted native primitive clip. Unknown variable ids or out-of-range values are rejected.',
      inputSchema: z.object({
        takeId: takeIdSchema,
        clipId: z.string().describe('Clip id of the native primitive clip'),
        vars: z
          .record(z.string(), z.unknown())
          .describe('Partial map of variable overrides keyed by variable id'),
      }),
      execute: async ({ takeId, clipId, vars }) => {
        const { take, error } = resolve(takeId);
        if (!take) return { success: false, error };

        const result = setPrimitiveVars(materializeProjectTracks(take), {
          clipId,
          vars,
        });
        if (!result.clip || !result.vars) {
          return { success: false, error: result.error ?? 'Update failed' };
        }

        const saved = persist(result.take);
        ctx.notify();
        return {
          success: true,
          clipId: result.clip.id,
          vars: result.vars,
          project: {
            takeId: saved.id,
            trackCount: saved.tracks?.length ?? 0,
          },
        };
      },
    }),

    suggestPrimitivesForTake: tool({
      description:
        'Rank primitives for the current project from its recording, audio and transcript signals. Returns each suggestion with a reason so you can explain the choice. Accept a suggestion by calling insertPrimitive with its id.',
      inputSchema: z.object({
        takeId: takeIdSchema,
        intent: z
          .string()
          .optional()
          .describe('What the viewer should take away, e.g. "show the onboarding steps"'),
        limit: z.number().int().min(1).max(20).optional(),
      }),
      execute: async ({ takeId, intent, limit }) => {
        const { take, error } = resolve(takeId);
        if (!take) return { success: false, error };

        const clips = (take.tracks ?? []).flatMap((track) => track.clips);
        const assets = take.mediaAssets ?? [];
        const recommendations = getPrimitiveRegistry().suggest(
          {
            aspectRatio: take.styling.aspectRatio,
            durationMs: take.durationMs,
            hasRecording:
              assets.some((asset) => asset.kind === 'video') ||
              Boolean(take.videoPath) ||
              clips.some((clip) => clip.itemType === 'video'),
            hasAudio:
              assets.some((asset) => asset.kind === 'audio') ||
              clips.some((clip) => clip.itemType === 'audio'),
            transcript: take.captions
              .map((caption) => caption.text)
              .join(' ')
              .slice(0, 2000),
            intent,
          },
          limit ?? 8,
        );

        return {
          success: true,
          suggestions: recommendations.map((recommendation) => ({
            id: recommendation.entry.manifest.id,
            version: recommendation.entry.manifest.version,
            title: recommendation.entry.manifest.title,
            category: recommendation.entry.manifest.category,
            durationMs: recommendation.entry.manifest.durationMs,
            score: recommendation.score,
            reasons: recommendation.reasons,
            useWhen: recommendation.entry.manifest.useWhen,
          })),
        };
      },
    }),
  };
}
