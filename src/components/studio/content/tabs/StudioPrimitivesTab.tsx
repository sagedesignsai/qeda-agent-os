/**
 * components/studio/content/tabs/StudioPrimitivesTab.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The primitive shelf: one searchable dock over every parameterised piece of
 * content the app can insert.
 *
 * Content comes from the primitive registry, not from arrays in this file, so
 * effects, text styles, shapes and product-demo recipes all appear — and new
 * primitives (including installed packs) show up without touching the UI.
 *
 * Clicking `+` opens the generic variable editor, then materialises the recipe
 * into ordinary clips through the same insertion path as hand-built content.
 *
 * Cards are deliberately not draggable: a recipe expands into several clips with
 * relative timing and needs its variables resolved first, so dropping the card
 * would either insert one stray clip or bypass the editor entirely.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BlocksIcon,
  SearchIcon,
  ShapesIcon,
  SparklesIcon,
  TypeIcon,
  ZoomInIcon,
  WandSparklesIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  ContentCardItem,
  type AddClipHandler,
  type ContentItemPayload,
} from '../items/ContentCardItem';
import { PrimitiveInsertDialog } from '../primitives/PrimitiveInsertDialog';
import { PrimitivePackBrowser } from '../primitives/PrimitivePackBrowser';
import { ProceduralScoreControl } from '../primitives/ProceduralScoreControl';
import {
  resolvePrimitiveVars,
  type PrimitiveCategory,
  type PrimitiveManifest,
} from '@/lib/studio/primitives/manifest';
import { materializePrimitive } from '@/lib/studio/primitives/materialize';
import { getNativePrimitiveHandler } from '@/lib/studio/primitives/native/registry';
import { hasCodePrimitiveSource } from '@/lib/studio/primitives/code/sources';
import type {
  PrimitiveRegistry,
  PrimitiveSelectionContext,
} from '@/lib/studio/primitives/registry';
import { timelineStore } from '@/hooks/use-timeline-store';
import type { StudioTake } from '@/lib/studio/types';
import type { MouseTrackerEvent } from '@/lib/studio/types';
import { extractRecordingSignals } from '@/lib/studio/primitives/signals';
import {
  suggestForTake,
  type RecordingSuggestion,
} from '@/lib/studio/primitives/suggest';

interface StudioPrimitivesTabProps {
  onAddClip: AddClipHandler;
  registry: PrimitiveRegistry;
  selectionContext?: PrimitiveSelectionContext;
  activeTake?: StudioTake | null;
  onApplySuggestion?: (suggestion: RecordingSuggestion) => Promise<boolean>;
  onAutoCompose?: (intent?: string) => Promise<{
    count: number;
    suggestionIds: string[];
  }>;
}

const CATEGORY_LABELS: Record<PrimitiveCategory, string> = {
  'product-demo': 'Product demo',
  typography: 'Type',
  transition: 'Transitions',
  effect: 'Effects',
  background: 'Backgrounds',
  data: 'Data',
  audio: 'Audio',
  template: 'Templates',
  shape: 'Shapes',
  motion: 'Motion',
};

const CATEGORY_ICONS: Record<PrimitiveCategory, ReactNode> = {
  'product-demo': <BlocksIcon className="size-5 text-indigo-300" />,
  typography: <TypeIcon className="size-5 text-teal-300" />,
  transition: <SparklesIcon className="size-5 text-pink-300" />,
  effect: <SparklesIcon className="size-5 text-amber-300" />,
  background: <BlocksIcon className="size-5 text-sky-300" />,
  data: <BlocksIcon className="size-5 text-emerald-300" />,
  audio: <SparklesIcon className="size-5 text-violet-300" />,
  template: <BlocksIcon className="size-5 text-indigo-300" />,
  shape: <ShapesIcon className="size-5 text-orange-300" />,
  motion: <ZoomInIcon className="size-5 text-purple-300" />,
};

/** Payload for a card's immediate-insert path; the dialog owns real insertion. */
function previewPayload(manifest: PrimitiveManifest): ContentItemPayload {
  const resolved = resolvePrimitiveVars(manifest);
  if (manifest.kind === 'native' || manifest.kind === 'code') {
    const durationMs =
      typeof resolved.vars.durationMs === 'number' &&
      resolved.vars.durationMs >= 100
        ? Math.round(resolved.vars.durationMs)
        : manifest.durationMs;
    return {
      trackType: 'overlays',
      itemType: 'primitive',
      name: manifest.title,
      durationMs,
      color: '#6366f1',
      payload: {
        primitive: {
          primitiveId: manifest.id,
          primitiveVersion: manifest.version,
          vars: resolved.vars,
        },
      },
    };
  }
  const result = materializePrimitive(manifest, resolved.vars);
  if (!result.success) {
    return {
      trackType: 'captions',
      name: manifest.title,
      durationMs: manifest.durationMs,
      payload: { text: manifest.title },
    };
  }
  const first = result.primitive.items[0];
  return {
    trackType: first.trackType,
    itemType: first.itemType,
    name: first.name,
    durationMs: first.durationMs,
    color: first.color,
    payload: first.payload,
  };
}

export function StudioPrimitivesTab({
  onAddClip,
  registry,
  selectionContext,
  activeTake,
  onApplySuggestion,
  onAutoCompose,
}: StudioPrimitivesTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<'all' | PrimitiveCategory>('all');
  const [pending, setPending] = useState<PrimitiveManifest | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [intent, setIntent] = useState('');
  const [suggestions, setSuggestions] = useState<RecordingSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [composerBusy, setComposerBusy] = useState(false);
  const appliedSuggestionIdsRef = useRef(new Map<string, Set<string>>());

  const rememberAppliedSuggestions = useCallback(
    (takeId: string, ids: readonly string[]) => {
      const applied =
        appliedSuggestionIdsRef.current.get(takeId) ?? new Set<string>();
      ids.forEach((id) => applied.add(id));
      appliedSuggestionIdsRef.current.set(takeId, applied);
    },
    [],
  );

  const withoutAppliedSuggestions = useCallback(
    (takeId: string, items: RecordingSuggestion[]) => {
      const applied = appliedSuggestionIdsRef.current.get(takeId);
      return applied ? items.filter((item) => !applied.has(item.id)) : items;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    if (!activeTake) {
      setSuggestions([]);
      return () => {
        cancelled = true;
      };
    }

    setSuggestionsLoading(true);
    const timer = window.setTimeout(() => {
      void window.electron.ipc
        .invoke<MouseTrackerEvent[]>('studio:get-mouse-events', {
          takeId: activeTake.id,
        })
        .then((mouseEvents) => {
          if (cancelled) return;
          const signals = extractRecordingSignals(
            activeTake,
            mouseEvents ?? [],
          );
          setSuggestions(
            withoutAppliedSuggestions(
              activeTake.id,
              suggestForTake(
                signals,
                { intent: intent.trim() || undefined, limit: 8 },
                registry,
              ),
            ),
          );
        })
        .catch(() => {
          if (cancelled) return;
          const signals = extractRecordingSignals(activeTake, []);
          setSuggestions(
            withoutAppliedSuggestions(
              activeTake.id,
              suggestForTake(
                signals,
                { intent: intent.trim() || undefined, limit: 8 },
                registry,
              ),
            ),
          );
        })
        .finally(() => {
          if (!cancelled) setSuggestionsLoading(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTake, intent, registry, withoutAppliedSuggestions]);

  const categories = useMemo(() => registry.categories(), [registry]);
  const recommendations = useMemo(
    () =>
      selectionContext && !searchQuery.trim() && category === 'all'
        ? registry.suggest(selectionContext, 4)
        : [],
    [registry, selectionContext, searchQuery, category],
  );
  const manifests = useMemo(
    () =>
      registry.list({
        query: searchQuery,
        category: category === 'all' ? undefined : category,
      }),
    [registry, searchQuery, category],
  );
  const previews = useMemo(
    () =>
      new Map(
        registry
          .list()
          .map((manifest) => [manifest.id, previewPayload(manifest)]),
      ),
    [registry],
  );

  const insert = async (
    manifest: PrimitiveManifest,
    vars: Record<string, unknown>,
  ) => {
    const startMs = timelineStore.getState().currentTimeMs;

    if (manifest.kind === 'native' || manifest.kind === 'code') {
      if (
        manifest.kind === 'native' &&
        !getNativePrimitiveHandler(manifest.execution.entry)
      ) {
        toast.error(`Native renderer unavailable for ${manifest.title}`);
        return;
      }
      if (
        manifest.kind === 'code' &&
        !hasCodePrimitiveSource(manifest.execution.entry)
      ) {
        toast.error(`Sandboxed source unavailable for ${manifest.title}`);
        return;
      }
      const durationMs =
        typeof vars.durationMs === 'number' && vars.durationMs >= 100
          ? Math.round(vars.durationMs)
          : manifest.durationMs;
      const inserted = await onAddClip(
        {
          trackType: 'overlays',
          itemType: 'primitive',
          name: manifest.title,
          durationMs,
          color: '#6366f1',
          payload: {
            primitive: {
              primitiveId: manifest.id,
              primitiveVersion: manifest.version,
              vars,
            },
          },
        },
        startMs,
      );
      if (inserted === false) return;
      toast.success(`Added ${manifest.title}`);
      return;
    }

    const result = materializePrimitive(manifest, vars);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    // Recipe clips are relative to one insertion point, so each clip keeps the
    // spec's own offset from the playhead. Passing the playhead to every clip
    // would collapse a staggered recipe (e.g. step counter) onto one frame.
    // One primitive is one undo step: bracket the whole recipe in a single
    // transaction so undo removes it as a unit instead of one clip at a time.
    let failed = false;
    timelineStore.beginUndoTransaction();
    try {
      for (const item of result.primitive.items) {
        const inserted = await onAddClip(
          {
            trackType: item.trackType,
            itemType: item.itemType,
            name: item.name,
            durationMs: item.durationMs,
            color: item.color,
            payload: item.payload,
          },
          startMs + item.startMs,
        );
        if (inserted === false) {
          failed = true;
          break;
        }
      }
    } finally {
      timelineStore.endUndoTransaction();
    }
    if (failed) {
      // Drop the half-inserted recipe; the transaction's single snapshot makes
      // the rollback one step, not one per clip.
      timelineStore.undo();
      return;
    }
    toast.success(
      `Added ${manifest.title} (${result.primitive.items.length} clip${
        result.primitive.items.length === 1 ? '' : 's'
      })`,
    );
  };

  const openEditor = (manifest: PrimitiveManifest) => {
    setPending(manifest);
    setDialogOpen(true);
  };

  const acceptSuggestion = async (suggestion: RecordingSuggestion) => {
    if (!onApplySuggestion) return;
    setComposerBusy(true);
    try {
      const accepted = await onApplySuggestion(suggestion);
      if (accepted) {
        if (activeTake)
          rememberAppliedSuggestions(activeTake.id, [suggestion.id]);
        setSuggestions((current) =>
          current.filter((item) => item.id !== suggestion.id),
        );
      }
    } catch {
      toast.error('Could not add this suggestion');
    } finally {
      setComposerBusy(false);
    }
  };

  const autoCompose = async () => {
    if (!onAutoCompose) return;
    setComposerBusy(true);
    try {
      const result = await onAutoCompose(intent.trim() || undefined);
      if (activeTake && result.suggestionIds.length > 0) {
        rememberAppliedSuggestions(activeTake.id, result.suggestionIds);
        setSuggestions((current) =>
          current.filter((item) => !result.suggestionIds.includes(item.id)),
        );
      }
    } catch {
      toast.error('Could not compose this take');
    } finally {
      setComposerBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto overflow-x-hidden pr-1">
      <div className="relative shrink-0">
        <SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search primitives…"
          aria-label="Search primitives"
          className="h-8 border-border/40 bg-secondary/30 pl-8 text-xs focus-visible:ring-1"
        />
      </div>

      {activeTake && (
        <div
          aria-label="Recording composer"
          className="flex shrink-0 flex-col gap-2 rounded-md border border-indigo-500/25 bg-indigo-500/[0.06] p-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-200">
              <WandSparklesIcon className="size-3.5" />
              Compose this take
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void autoCompose()}
              disabled={!onAutoCompose || composerBusy}
              className="h-6 px-2 text-[10px]"
            >
              <WandSparklesIcon className="mr-1 size-3" />
              Auto compose
            </Button>
          </div>
          <Input
            value={intent}
            onChange={(event) => setIntent(event.target.value)}
            placeholder="Style or intent (optional)"
            aria-label="Composer intent"
            className="h-7 border-indigo-500/20 bg-background/70 text-[11px]"
          />

          {suggestionsLoading ? (
            <p className="py-1 text-[10px] text-muted-foreground">
              Reading recording signals…
            </p>
          ) : suggestions.length === 0 ? (
            <p className="py-1 text-[10px] text-muted-foreground">
              No strong suggestions for this take yet.
            </p>
          ) : (
            <div className="flex max-h-32 flex-col gap-1 overflow-y-auto">
              {suggestions.map((suggestion) => (
                <div
                  key={suggestion.id}
                  className="flex items-center gap-2 rounded border border-border/40 bg-background/55 px-1.5 py-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="truncate text-[10px] font-medium">
                        {suggestion.title}
                      </span>
                      <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                        {(suggestion.startMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <p className="line-clamp-1 text-[9px] text-muted-foreground">
                      {suggestion.reason}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void acceptSuggestion(suggestion)}
                    disabled={!onApplySuggestion || composerBusy}
                    className="h-6 shrink-0 px-2 text-[9px]"
                  >
                    Accept
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex shrink-0 flex-wrap gap-1">
        <Button
          variant={category === 'all' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setCategory('all')}
          className="h-5 rounded-full px-2 text-[10px]"
        >
          All
        </Button>
        {categories.map(({ category: value, count }) => (
          <Button
            key={value}
            variant={category === value ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setCategory(value)}
            className="h-5 rounded-full px-2 text-[10px]"
          >
            {CATEGORY_LABELS[value]}
            <span className="ml-1 font-mono text-[9px] text-muted-foreground">
              {count}
            </span>
          </Button>
        ))}
      </div>

      {recommendations.length > 0 && (
        <div
          aria-label="Recommended for this recording"
          className="flex shrink-0 flex-col gap-1.5 rounded-md border border-indigo-500/25 bg-indigo-500/5 p-2"
        >
          <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
            <SparklesIcon className="size-3" />
            Recommended for recording
          </span>
          <div className="flex flex-wrap gap-1">
            {recommendations.map((rec) => (
              <Button
                key={rec.entry.manifest.id}
                type="button"
                variant="outline"
                size="sm"
                title={rec.reasons.join(' · ') || rec.entry.manifest.useWhen}
                onClick={() => openEditor(rec.entry.manifest)}
                className="h-6 border-indigo-500/30 bg-background/60 px-2 text-[10px] hover:bg-indigo-500/15"
              >
                {rec.entry.manifest.title}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {manifests.map((manifest) => (
          <ContentCardItem
            key={manifest.id}
            id={manifest.id}
            title={manifest.title}
            subtitle={
              manifest.kind === 'native'
                ? `${CATEGORY_LABELS[manifest.category]} · Native`
                : manifest.kind === 'code'
                  ? `${CATEGORY_LABELS[manifest.category]} · Code`
                  : CATEGORY_LABELS[manifest.category]
            }
            badge={`${(manifest.durationMs / 1000).toFixed(0)}s`}
            tooltip={`${manifest.useWhen}\n\nAvoid when: ${manifest.avoidWhen}`}
            previewNode={
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center">
                {CATEGORY_ICONS[manifest.category]}
                <span className="line-clamp-2 px-1 text-[9px] font-medium leading-tight text-muted-foreground">
                  {manifest.description}
                </span>
              </div>
            }
            itemData={previews.get(manifest.id) as ContentItemPayload}
            draggable={false}
            onAdd={() => openEditor(manifest)}
          />
        ))}
      </div>

      {manifests.length === 0 && (
        <p className="py-6 text-center text-[11px] text-muted-foreground">
          No primitives match “{searchQuery}”.
        </p>
      )}

      <p className="rounded-md border border-border/40 bg-muted/20 px-2 py-1.5 text-[9px] leading-relaxed text-muted-foreground">
        Primitives insert as ordinary, fully editable clips. Use{' '}
        <span className="font-medium text-foreground">+</span> to set their
        variables before inserting — every primitive stays parameterised.
      </p>

      <ProceduralScoreControl takeId={activeTake?.id ?? null} />
      <PrimitivePackBrowser />

      <PrimitiveInsertDialog
        manifest={pending}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onInsert={insert}
      />
    </div>
  );
}
