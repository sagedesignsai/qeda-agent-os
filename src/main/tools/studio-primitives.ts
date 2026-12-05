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
import type {
  MouseTrackerEvent,
  StudioTake,
} from '../../lib/studio/types.js';
import {
  PRIMITIVE_CATEGORIES,
  PRIMITIVE_KINDS,
  PRIMITIVE_ASPECTS,
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from '../../lib/studio/primitives/manifest.js';
import { getPrimitiveRegistry } from '../../lib/studio/primitives/registry.js';
import { extractRecordingSignals } from '../../lib/studio/primitives/signals.js';
import {
  autoComposeTake,
  applyRecordingSuggestion,
  suggestForTake,
} from '../../lib/studio/primitives/suggest.js';
import type { StudioEditingToolContext } from './studio-editing.js';

export interface StudioPrimitiveToolContext extends StudioEditingToolContext {
  loadMouseEvents?: (take: StudioTake) => Promise<readonly MouseTrackerEvent[]>;
}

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

const MOUSE_EVENT_TYPES = new Set<MouseTrackerEvent['type']>([
  'move',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'wheel',
]);

function isMouseTrackerEvent(value: unknown): value is MouseTrackerEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  return (
    typeof event.t === 'number' &&
    Number.isFinite(event.t) &&
    typeof event.x === 'number' &&
    Number.isFinite(event.x) &&
    typeof event.y === 'number' &&
    Number.isFinite(event.y) &&
    typeof event.type === 'string' &&
    MOUSE_EVENT_TYPES.has(event.type as MouseTrackerEvent['type'])
  );
}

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

export function createStudioPrimitiveTools(ctx: StudioPrimitiveToolContext) {
  const persist = (take: StudioTake): StudioTake => ctx.persist?.(take) ?? take;

  const readMouseEvents = async (
    take: StudioTake,
  ): Promise<readonly MouseTrackerEvent[]> => {
    if (!ctx.loadMouseEvents) return [];
    try {
      const events: unknown = await ctx.loadMouseEvents(take);
      return Array.isArray(events) ? events.filter(isMouseTrackerEvent) : [];
    } catch {
      return [];
    }
  };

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
        'List the content primitive shelf (effects, zooms, text styles, shapes and product-demo recipes) with selection metadata. Use useWhen/avoidWhen to choose, not the title alone; apply recording suggestions with applyPrimitiveSuggestion.',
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
        'Insert a recipe, composition template, native or sandboxed code primitive into the project timeline. Recipes and templates materialise into editable clips; native and code primitives land as a single editable primitive clip. Provide only the variables the user chose; unknown variable ids are rejected.',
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
        'Update variable values on an inserted native or code primitive clip. Unknown variable ids or out-of-range values are rejected.',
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

    analyzeTakeSignals: tool({
      description:
        'Extract capture signals from a take: mouse click clusters, scroll bursts, idle/silence gaps, transcript chapter beats, and step cues. Call before suggestPrimitivesForTake or auto-composing.',
      inputSchema: z.object({
        takeId: takeIdSchema,
      }),
      execute: async ({ takeId }) => {
        const { take, error } = resolve(takeId);
        if (!take) return { success: false, error };

        const mouseEvents = await readMouseEvents(take);
        const signals = extractRecordingSignals(take, mouseEvents);
        return { success: true, signals };
      },
    }),

    suggestPrimitivesForTake: tool({
      description:
        'Rank parameterised primitives for the current project from its recording clicks, scrolls, idle gaps, audio and transcript signals. Each suggestion includes concrete startMs, vars and a reason so you can apply it directly with applyPrimitiveSuggestion.',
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

        const mouseEvents = await readMouseEvents(take);
        const signals = extractRecordingSignals(take, mouseEvents);
        const suggestions = suggestForTake(signals, {
          intent,
          limit: limit ?? 8,
        });

        return {
          success: true,
          signalsSummary: {
            clicks: signals.clicks.length,
            scrolls: signals.scrolls.length,
            idleGaps: signals.idleGaps.length,
            chapters: signals.chapters.length,
          },
          suggestions: suggestions.map((s) => ({
            id: s.id,
            primitiveId: s.primitiveId,
            title: s.title,
            category: s.category,
            kind: s.kind,
            startMs: s.startMs,
            durationMs: s.durationMs,
            vars: s.vars,
            score: s.score,
            reason: s.reason,
            signalType: s.signalType,
            ...(s.proposedCut ? { proposedCut: s.proposedCut } : {}),
          })),
        };
      },
    }),

    applyPrimitiveSuggestion: tool({
      description:
        'Apply a recording-aware suggestion from suggestPrimitivesForTake, inserting the parameterised primitive (or proposed dead-air cut) at the suggested timestamp.',
      inputSchema: z.object({
        takeId: takeIdSchema,
        primitiveId: z.string().describe('Primitive id from suggestPrimitivesForTake'),
        startMs: z.number().min(0).optional(),
        vars: varsSchema,
        proposedCut: z
          .object({
            startMs: z.number().min(0),
            endMs: z.number().min(1),
            reason: z.enum(['silence', 'idle']),
          })
          .optional(),
      }),
      execute: async ({ takeId, primitiveId, startMs, vars, proposedCut }) => {
        const { take, error } = resolve(takeId);
        if (!take) return { success: false, error };

        const result = applyRecordingSuggestion(materializeProjectTracks(take), {
          primitiveId,
          startMs: startMs ?? 0,
          vars: vars ?? {},
          proposedCut,
        });

        if (result.error) {
          return { success: false, error: result.error };
        }

        const saved = persist(result.take);
        ctx.notify();
        return {
          success: true,
          clipIds: result.clipIds,
          cutAdded: Boolean(result.cutAdded),
          project: {
            takeId: saved.id,
            trackCount: saved.tracks?.length ?? 0,
            cutCount: saved.cuts.length,
          },
        };
      },
    }),

    autoComposeTake: tool({
      description:
        'Build a small editable primitive composition from recording signals in one undoable project update. Returns the applied suggestions and clip ids. Dead-air cuts are excluded unless includeCuts is explicitly true.',
      inputSchema: z.object({
        takeId: takeIdSchema,
        intent: z.string().optional(),
        maxItems: z.number().int().min(1).max(12).optional(),
        includeCuts: z.boolean().optional(),
      }),
      execute: async ({ takeId, intent, maxItems, includeCuts }) => {
        const { take, error } = resolve(takeId);
        if (!take) return { success: false, error };

        const mouseEvents = await readMouseEvents(take);
        const signals = extractRecordingSignals(take, mouseEvents);
        const result = autoComposeTake(
          materializeProjectTracks(take),
          signals,
          { intent, maxItems: maxItems ?? 5, includeCuts: includeCuts ?? false },
        );
        if (result.applied.length === 0) {
          return {
            success: true,
            applied: [],
            clipIds: [],
            message: 'No compatible primitive suggestions were available to apply.',
          };
        }

        const saved = persist(result.take);
        ctx.notify();
        return {
          success: true,
          applied: result.applied.map((suggestion) => ({
            primitiveId: suggestion.primitiveId,
            title: suggestion.title,
            startMs: suggestion.startMs,
            durationMs: suggestion.durationMs,
            reason: suggestion.reason,
            cut: suggestion.proposedCut,
          })),
          clipIds: result.clipIds,
          project: {
            takeId: saved.id,
            trackCount: saved.tracks?.length ?? 0,
            clipCount: (saved.tracks ?? []).reduce(
              (count, track) => count + track.clips.length,
              0,
            ),
            cutCount: saved.cuts.length,
          },
        };
      },
    }),
  };
}
