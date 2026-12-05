import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRightIcon,
  Clock3Icon,
  Layers3Icon,
  SearchIcon,
  SparklesIcon,
  WandSparklesIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PrimitivePreview } from '@/components/studio/content/primitives/PrimitivePreview';
import {
  defaultPrimitiveVars,
  PrimitiveVariableGroups,
} from '@/components/studio/content/primitives/PrimitiveVariableFields';
import type { AddClipHandler } from '@/components/studio/content/items/ContentCardItem';
import { planPrimitiveInsertion } from '@/lib/studio/editing/primitives';
import {
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from '@/lib/studio/primitives/manifest';
import type { PrimitiveRegistry } from '@/lib/studio/primitives/registry';
import { timelineStore } from '@/hooks/use-timeline-store';

interface StudioTemplateGalleryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  registry: PrimitiveRegistry;
  onAddClip: AddClipHandler;
}

const TEMPLATE_KIND_LABELS: Record<string, string> = {
  'app-showcase': 'App showcase',
  tour: 'Product tour',
  feature: 'Feature story',
  launch: 'Launch',
};

function formatDuration(durationMs: number): string {
  const seconds = durationMs / 1000;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} sec`;
}

export function StudioTemplateGalleryDialog({
  open,
  onOpenChange,
  registry,
  onAddClip,
}: StudioTemplateGalleryDialogProps) {
  const templates = useMemo(
    () => registry.list({ kind: 'template' }),
    [registry],
  );
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [applying, setApplying] = useState(false);

  const filteredTemplates = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return templates;
    return templates.filter((template) =>
      `${template.title} ${template.description} ${template.tags.join(' ')}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [query, templates]);

  const selectedTemplate =
    filteredTemplates.find((template) => template.id === selectedId) ??
    filteredTemplates[0] ??
    null;

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedId(templates[0]?.id ?? null);
      setValues(defaultPrimitiveVars(templates[0] ?? null));
    }
  }, [open, templates]);

  useEffect(() => {
    if (selectedTemplate?.id !== selectedId) {
      setSelectedId(selectedTemplate?.id ?? null);
      setValues(defaultPrimitiveVars(selectedTemplate));
    }
  }, [selectedId, selectedTemplate]);

  const resolved = selectedTemplate
    ? resolvePrimitiveVars(selectedTemplate, values)
    : null;
  const components = selectedTemplate?.composition ?? [];
  const totalCompositionMs = Math.max(
    1,
    ...components.map(
      (component) =>
        component.startMs +
        (component.durationMs ??
          registry.get(component.primitiveId, component.primitiveVersion)
            ?.durationMs ??
          0),
    ),
  );

  const chooseTemplate = (template: PrimitiveManifest) => {
    setSelectedId(template.id);
    setValues(defaultPrimitiveVars(template));
  };

  const applyTemplate = async () => {
    if (!selectedTemplate || !resolved || applying) return;
    if (resolved.invalid.length > 0 || resolved.unknown.length > 0) return;

    const plan = planPrimitiveInsertion(selectedTemplate, resolved.vars);
    if (!plan.ok) {
      toast.error(plan.error);
      return;
    }

    const startMs = timelineStore.getState().currentTimeMs;
    let failed = false;
    setApplying(true);
    timelineStore.beginUndoTransaction();
    try {
      for (const item of plan.clips) {
        const inserted = await onAddClip(item, startMs + item.startMs);
        if (inserted === false) {
          failed = true;
          break;
        }
      }
    } catch (error) {
      failed = true;
      toast.error(error instanceof Error ? error.message : 'Could not add this template');
    } finally {
      timelineStore.endUndoTransaction();
      setApplying(false);
    }

    if (failed) {
      timelineStore.undo();
      return;
    }

    onOpenChange(false);
    toast.success(`${selectedTemplate.title} added to the timeline`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="h-[min(790px,calc(100dvh-2rem))] w-[min(1180px,calc(100vw-2rem))] max-w-none grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden border-border/70 bg-[#10141c] p-0 shadow-2xl shadow-black/50"
      >
        <div className="grid min-h-0 grid-cols-1 grid-rows-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:grid-rows-1 md:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-b border-border/60 bg-[#0c1017] md:border-b-0 md:border-r">
            <div className="border-b border-border/50 px-5 pb-4 pt-6">
              <div className="mb-3 flex size-9 items-center justify-center rounded-xl border border-indigo-400/25 bg-indigo-400/10 text-indigo-200">
                <Layers3Icon className="size-4" aria-hidden="true" />
              </div>
              <DialogTitle className="text-xl font-semibold tracking-tight text-white">
                Templates
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Start with a complete story. Tune it here, then edit every clip
                on your timeline.
              </DialogDescription>
              <div className="relative mt-4">
                <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Find a template"
                  aria-label="Find a template"
                  className="h-9 border-white/10 bg-white/[0.035] pl-8 text-xs placeholder:text-slate-500 focus-visible:ring-indigo-400/50"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {filteredTemplates.map((template) => {
                const active = selectedTemplate?.id === template.id;
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => chooseTemplate(template)}
                    aria-pressed={active}
                    className={`group w-full rounded-xl border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300/70 ${
                      active
                        ? 'border-indigo-300/45 bg-indigo-300/[0.09]'
                        : 'border-white/[0.07] bg-white/[0.018] hover:border-white/15 hover:bg-white/[0.04]'
                    }`}
                  >
                    <PrimitivePreview
                      manifest={template}
                      vars={defaultPrimitiveVars(template)}
                      className="overflow-hidden rounded-lg border border-white/[0.08]"
                    />
                    <div className="flex items-start justify-between gap-3 px-1 pb-1 pt-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {template.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                          {template.description}
                        </p>
                      </div>
                      <span className="mt-0.5 shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[10px] tabular-nums text-slate-400">
                        {formatDuration(template.durationMs)}
                      </span>
                    </div>
                  </button>
                );
              })}
              {filteredTemplates.length === 0 && (
                <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
                  <p className="text-sm text-slate-300">No matching templates</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Try a different title or product type.
                  </p>
                </div>
              )}
            </div>
            <div className="border-t border-border/50 px-4 py-3 text-[10px] text-slate-500">
              {templates.length} template{templates.length === 1 ? '' : 's'} in your Studio
            </div>
          </aside>

          <section className="flex min-h-0 flex-col">
            {selectedTemplate && resolved ? (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="px-5 pb-5 pt-6 md:px-8">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="max-w-2xl">
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {selectedTemplate.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-indigo-300/20 bg-indigo-300/[0.07] px-2 py-0.5 text-[10px] text-indigo-100/80"
                            >
                              {TEMPLATE_KIND_LABELS[tag] ?? tag}
                            </span>
                          ))}
                        </div>
                        <h2 className="text-2xl font-semibold tracking-tight text-white md:text-[28px]">
                          {selectedTemplate.title}
                        </h2>
                        <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-slate-400">
                          {selectedTemplate.description}
                        </p>
                      </div>
                      <div className="flex gap-2 text-xs text-slate-300">
                        <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.035] px-2.5">
                          <Clock3Icon className="size-3.5 text-indigo-200" />
                          {formatDuration(selectedTemplate.durationMs)}
                        </span>
                        <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.035] px-2.5">
                          <Layers3Icon className="size-3.5 text-cyan-200" />
                          {components.length} parts
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 grid gap-5 xl:grid-cols-[1.08fr_0.92fr]">
                      <div className="min-w-0">
                        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#080b11] shadow-lg shadow-black/20">
                          <PrimitivePreview
                            manifest={selectedTemplate}
                            vars={resolved.vars}
                            className="w-full"
                          />
                        </div>
                        <div className="mt-4">
                          <div className="mb-2 flex items-center justify-between">
                            <h3 className="text-xs font-medium text-slate-200">
                              Story structure
                            </h3>
                            <span className="text-[10px] tabular-nums text-slate-500">
                              {formatDuration(selectedTemplate.durationMs)} total
                            </span>
                          </div>
                          <div className="flex min-h-16 gap-1.5 overflow-x-auto pb-1">
                            {components.map((component, index) => {
                              const child = registry.get(
                                component.primitiveId,
                                component.primitiveVersion,
                              );
                              const duration =
                                component.durationMs ?? child?.durationMs ?? 0;
                              return (
                                <div
                                  key={`${component.primitiveId}-${index}`}
                                  className="flex min-w-[104px] flex-1 flex-col justify-between rounded-lg border border-white/[0.09] bg-white/[0.035] p-2"
                                  style={{
                                    flexGrow: Math.max(0.4, duration / totalCompositionMs),
                                  }}
                                >
                                  <span className="line-clamp-2 text-[10px] font-medium leading-snug text-slate-200">
                                    {child?.title ?? 'Unavailable part'}
                                  </span>
                                  <span className="mt-2 text-[9px] tabular-nums text-slate-500">
                                    {formatDuration(duration)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        <div className="mt-4 rounded-xl border border-cyan-300/15 bg-cyan-300/[0.035] p-3.5">
                          <div className="flex items-center gap-2 text-xs font-medium text-cyan-100">
                            <SparklesIcon className="size-3.5" />
                            Designed for
                          </div>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                            {selectedTemplate.useWhen}
                          </p>
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="mb-3 flex items-start gap-2.5">
                          <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-slate-200">
                            <WandSparklesIcon className="size-3.5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-medium text-slate-100">
                              Make it yours
                            </h3>
                            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                              Set the story details before adding it. Each part
                              stays editable on the timeline.
                            </p>
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/[0.08] bg-white/[0.022] p-4">
                          <PrimitiveVariableGroups
                            manifest={selectedTemplate}
                            values={values}
                            onChange={(id, value) =>
                              setValues((previous) => ({ ...previous, [id]: value }))
                            }
                          />
                          {resolved.invalid.length > 0 && (
                            <p role="alert" className="mt-3 text-xs text-destructive">
                              {resolved.invalid.join('; ')}
                            </p>
                          )}
                        </div>
                        <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
                          Best results come from a recording that shows the
                          feature described in your story.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#0c1017] px-5 py-3.5 md:px-8">
                  <p className="text-[11px] text-slate-500">
                    Adds this sequence at the playhead. Every part stays editable.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenChange(false)}
                      disabled={applying}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void applyTemplate()}
                      disabled={
                        applying ||
                        resolved.invalid.length > 0 ||
                        resolved.unknown.length > 0
                      }
                      className="gap-2 bg-indigo-500 text-white hover:bg-indigo-400"
                    >
                      {applying ? 'Adding…' : 'Add to timeline'}
                      <ArrowUpRightIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl border border-indigo-300/15 bg-indigo-300/[0.06] text-indigo-100">
                  <Layers3Icon className="size-5" />
                </div>
                <h2 className="mt-4 text-base font-medium text-slate-100">
                  {templates.length === 0 ? 'Templates are on the way' : 'No template selected'}
                </h2>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
                  {templates.length === 0
                    ? 'New template collections will appear here when available.'
                    : 'Choose a template from the collection or change your search.'}
                </p>
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
