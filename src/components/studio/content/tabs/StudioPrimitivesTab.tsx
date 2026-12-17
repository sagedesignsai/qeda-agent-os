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

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BlocksIcon,
  ChevronRightIcon,
  Clock3Icon,
  Code2Icon,
  Layers3Icon,
  PackageCheckIcon,
  SearchIcon,
  ShapesIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TypeIcon,
  ZoomInIcon,
  WorkflowIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { AddClipHandler } from '../items/ContentCardItem';
import { PrimitiveInsertDialog } from '../primitives/PrimitiveInsertDialog';
import { PrimitivePackBrowser } from '../primitives/PrimitivePackBrowser';
import { ProceduralScoreControl } from '../primitives/ProceduralScoreControl';
import type {
  PrimitiveCategory,
  PrimitiveManifest,
} from '@/lib/studio/primitives/manifest';
import type { PrimitiveClipSpec } from '@/lib/studio/primitives/materialize';
import { planPrimitiveInsertion } from '@/lib/studio/editing/primitives';
import type { PrimitiveRegistry } from '@/lib/studio/primitives/registry';
import { timelineStore } from '@/hooks/use-timeline-store';
import type { StudioTake, TraceProgramSnapshot } from '@/lib/studio/types';
import {
  createTraceProgramClipPayload,
  createTraceProgramSnapshot,
  traceProgramExternalMediaReferences,
} from '@/lib/studio/primitives/trace/render';
import {
  createMotionProgramClipPayload,
  createMotionProgramSnapshot,
  motionProgramSnapshotDurationMs,
} from '@/lib/studio/primitives/motion/render';

interface TraceProjectListItem {
  id: string;
  name: string;
  durationMs: number;
  missing: boolean;
}

interface MotionProjectListItem {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  missing: boolean;
}

function toContentPayload(
  spec: PrimitiveClipSpec,
): Parameters<AddClipHandler>[0] {
  return {
    trackType: spec.trackType,
    itemType: spec.itemType,
    name: spec.name,
    durationMs: spec.durationMs,
    color: spec.color,
    payload: spec.payload,
  };
}

interface StudioPrimitivesTabProps {
  onAddClip: AddClipHandler;
  registry: PrimitiveRegistry;
  activeTake?: StudioTake | null;
  onUpdateTracePrograms?: (
    programs: NonNullable<StudioTake['tracePrograms']>,
  ) => Promise<void>;
  onUpdateMotionPrograms?: (
    programs: NonNullable<StudioTake['motionPrograms']>,
  ) => Promise<void>;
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

const KIND_DETAILS = {
  recipe: {
    label: 'Recipe',
    description: 'Builds editable timeline clips',
    icon: Layers3Icon,
    className: 'text-sky-300',
  },
  native: {
    label: 'Native',
    description: 'Stays editable as one primitive clip',
    icon: PackageCheckIcon,
    className: 'text-violet-300',
  },
  code: {
    label: 'Code',
    description: 'Runs in Studio’s restricted visual runtime',
    icon: Code2Icon,
    className: 'text-amber-300',
  },
} as const;

export function StudioPrimitivesTab({
  onAddClip,
  registry,
  activeTake,
  onUpdateTracePrograms,
  onUpdateMotionPrograms,
}: StudioPrimitivesTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<'all' | PrimitiveCategory>('all');
  const [kind, setKind] = useState<'all' | PrimitiveManifest['kind']>('all');
  const [pending, setPending] = useState<PrimitiveManifest | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [traceProjects, setTraceProjects] = useState<TraceProjectListItem[]>([]);
  const [traceProjectsLoading, setTraceProjectsLoading] = useState(false);
  const [importingTraceId, setImportingTraceId] = useState<string | null>(null);
  const [motionProjects, setMotionProjects] = useState<MotionProjectListItem[]>([]);
  const [motionProjectsLoading, setMotionProjectsLoading] = useState(false);
  const [importingMotionId, setImportingMotionId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!window.electron?.ipc) {
      setTraceProjectsLoading(false);
      return () => {
        active = false;
      };
    }
    setTraceProjectsLoading(true);
    void window.electron.ipc
      .invoke<{ projects: TraceProjectListItem[] }>('trace:list-projects', {
        includeMissing: false,
      })
      .then(({ projects }) => {
        if (active) setTraceProjects(projects.filter((project) => !project.missing));
      })
      .catch((error) => {
        if (active) {
          toast.error(
            error instanceof Error
              ? `Could not load Trace projects: ${error.message}`
              : 'Could not load Trace projects.',
          );
        }
      })
      .finally(() => {
        if (active) setTraceProjectsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!window.electron?.ipc) {
      setMotionProjectsLoading(false);
      return () => {
        active = false;
      };
    }
    setMotionProjectsLoading(true);
    void window.electron.ipc
      .invoke<{ projects: MotionProjectListItem[] }>('motion:list-projects', {
        includeMissing: false,
      })
      .then(({ projects }) => {
        if (active && Array.isArray(projects)) {
          setMotionProjects(projects.filter((project) => !project.missing));
        }
      })
      .catch((error) => {
        if (active) {
          toast.error(
            error instanceof Error
              ? `Could not load Motion projects: ${error.message}`
              : 'Could not load Motion projects.',
          );
        }
      })
      .finally(() => {
        if (active) setMotionProjectsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(() => registry.categories(), [registry]);
  const manifests = useMemo(() => {
    const listed = registry.list({
      query: searchQuery,
      category: category === 'all' ? undefined : category,
    });
    return kind === 'all'
      ? listed
      : listed.filter((item) => item.kind === kind);
  }, [registry, searchQuery, category, kind]);
  const categoryManifests = useMemo(
    () =>
      registry.list({ category: category === 'all' ? undefined : category }),
    [registry, category],
  );
  const kindCounts = useMemo(() => {
    const counts = {
      all: categoryManifests.length,
      recipe: 0,
      native: 0,
      code: 0,
    };
    for (const item of categoryManifests) counts[item.kind] += 1;
    return counts;
  }, [categoryManifests]);
  const activeFilterCount =
    Number(category !== 'all') + Number(kind !== 'all');

  const handleCategoryChange = (value: string) => {
    if (value === 'all') {
      setCategory('all');
      return;
    }

    const match = categories.find((item) => item.category === value);
    if (match) setCategory(match.category);
  };

  const handleKindChange = (value: string) => {
    if (value === 'all' || value === 'recipe' || value === 'native' || value === 'code') {
      setKind(value);
    }
  };

  const insert = async (
    manifest: PrimitiveManifest,
    vars: Record<string, unknown>,
  ) => {
    const startMs = timelineStore.getState().currentTimeMs;
    const plan = planPrimitiveInsertion(manifest, vars);
    if (!plan.ok) {
      toast.error(plan.error);
      return;
    }

    if (manifest.kind !== 'recipe') {
      const [spec] = plan.clips;
      const inserted = await onAddClip(toContentPayload(spec), startMs);
      if (inserted === false) return;
      toast.success(`Added ${manifest.title}`);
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
      for (const item of plan.clips) {
        const inserted = await onAddClip(
          toContentPayload(item),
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
      `Added ${manifest.title} (${plan.clips.length} clip${
        plan.clips.length === 1 ? '' : 's'
      })`,
    );
  };

  const openEditor = (manifest: PrimitiveManifest) => {
    setPending(manifest);
    setDialogOpen(true);
  };

  const importTraceProgram = async (projectId: string) => {
    if (!activeTake || !onUpdateTracePrograms) {
      toast.error('Open a Showcase project before adding a Trace program.');
      return;
    }
    setImportingTraceId(projectId);
    try {
      const packaged = await window.electron.ipc.invoke<{
        project: import('@/lib/trace/types').TraceProject;
        revision: number;
        bundledMediaCount: number;
        unresolvedMedia: string[];
      }>('trace:package-for-showcase', { projectId });
      const snapshot = createTraceProgramSnapshot(
        packaged.project,
        packaged.revision,
      );
      const currentPrograms = activeTake?.tracePrograms ?? [];
      const hasPinnedVersion = currentPrograms.some(
        (program: TraceProgramSnapshot) =>
          program.id === snapshot.id && program.version === snapshot.version,
      );
      if (!hasPinnedVersion) {
        await onUpdateTracePrograms([...currentPrograms, snapshot]);
      }
      const inserted = await onAddClip(
        {
          trackType: 'overlays',
          itemType: 'primitive',
          name: `${packaged.project.name} · Trace`,
          durationMs: Math.max(100, packaged.project.durationMs),
          color: '#0ea5e9',
          payload: {
            primitive: createTraceProgramClipPayload(snapshot),
          },
        },
        timelineStore.getState().currentTimeMs,
      );
      if (inserted === false) return;
      const unresolvedMedia =
        packaged.unresolvedMedia.length > 0
          ? packaged.unresolvedMedia
          : traceProgramExternalMediaReferences(snapshot.project);
      if (unresolvedMedia.length > 0) {
        toast.warning(
          `Added ${packaged.project.name}; ${unresolvedMedia.length} image ${
            unresolvedMedia.length === 1 ? 'link remains' : 'links remain'
          } external.`,
        );
      } else if (packaged.bundledMediaCount > 0) {
        toast.success(
          `Added ${packaged.project.name} and bundled ${packaged.bundledMediaCount} image${
            packaged.bundledMediaCount === 1 ? '' : 's'
          }.`,
        );
      } else {
        toast.success(`Added ${packaged.project.name} as a Trace program`);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not add Trace program: ${error.message}`
          : 'Could not add Trace program.',
      );
    } finally {
      setImportingTraceId(null);
    }
  };

  const importMotionProgram = async (projectId: string) => {
    if (!activeTake || !onUpdateMotionPrograms) {
      toast.error('Open a Showcase project before adding a Motion program.');
      return;
    }
    setImportingMotionId(projectId);
    try {
      const packaged = await window.electron.ipc.invoke<{
        document: import('@/lib/motion/types').MotionDocument;
        revision: number;
        storageId: string;
        bundledAssetCount: number;
        unresolvedAssets: string[];
      }>('motion:package-for-showcase', { projectId });
      const snapshot = createMotionProgramSnapshot(
        packaged.document,
        packaged.revision,
        { unresolvedAssets: packaged.unresolvedAssets },
      );
      const currentPrograms = activeTake?.motionPrograms ?? [];
      const hasPinnedVersion = currentPrograms.some(
        (program) =>
          program.id === snapshot.id && program.version === snapshot.version,
      );
      if (!hasPinnedVersion) {
        await onUpdateMotionPrograms([...currentPrograms, snapshot]);
      }
      const durationMs = motionProgramSnapshotDurationMs(snapshot);
      const inserted = await onAddClip(
        {
          trackType: 'overlays',
          itemType: 'primitive',
          name: `${packaged.document.meta.name} · Motion`,
          durationMs,
          color: '#a855f7',
          payload: {
            primitive: createMotionProgramClipPayload(snapshot),
          },
        },
        timelineStore.getState().currentTimeMs,
      );
      if (inserted === false) return;
      if (packaged.unresolvedAssets.length > 0) {
        toast.warning(
          `Added ${packaged.document.meta.name}; ${packaged.unresolvedAssets.length} asset ${
            packaged.unresolvedAssets.length === 1 ? 'is' : 's are'
          } unresolved.`,
        );
      } else if (packaged.bundledAssetCount > 0) {
        toast.success(
          `Added ${packaged.document.meta.name} and bundled ${packaged.bundledAssetCount} asset${
            packaged.bundledAssetCount === 1 ? '' : 's'
          }.`,
        );
      } else {
        toast.success(`Added ${packaged.document.meta.name} as a Motion program`);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not add Motion program: ${error.message}`
          : 'Could not add Motion program.',
      );
    } finally {
      setImportingMotionId(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto overflow-x-hidden pr-1">
      <section className="shrink-0 border-b border-border/50 pb-2">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight">
            Build with primitives
          </h2>
          <span className="shrink-0 rounded-md border border-border/50 bg-muted/30 px-1.5 py-1 text-[10px] tabular-nums text-muted-foreground">
            {registry.list().length} available
          </span>
        </div>
      </section>

      <section className="shrink-0 rounded-md border border-sky-500/20 bg-sky-500/[0.035] p-2">
        <div className="mb-1.5 flex items-center gap-1.5">
          <WorkflowIcon className="size-3.5 text-sky-300" />
          <h3 className="text-[11px] font-semibold">Trace programs</h3>
          <span className="ml-auto text-[9px] text-muted-foreground">
            versioned program package
          </span>
        </div>
        {traceProjectsLoading ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            Loading Trace projects…
          </p>
        ) : traceProjects.length === 0 ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            No saved Trace projects found.
          </p>
        ) : (
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {traceProjects.map((project) => (
              <Button
                key={project.id}
                type="button"
                variant="ghost"
                size="sm"
                disabled={importingTraceId !== null}
                onClick={() => void importTraceProgram(project.id)}
                className="h-7 w-full justify-start gap-2 px-2 text-left text-[10px]"
              >
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                  {(project.durationMs / 1000).toFixed(1)}s
                </span>
                {importingTraceId === project.id && (
                  <span className="shrink-0 text-[9px] text-sky-300">
                    Importing…
                  </span>
                )}
              </Button>
            ))}
          </div>
        )}
      </section>

      <section className="shrink-0 rounded-md border border-violet-500/20 bg-violet-500/[0.035] p-2">
        <div className="mb-1.5 flex items-center gap-1.5">
          <WorkflowIcon className="size-3.5 text-violet-300" />
          <h3 className="text-[11px] font-semibold">Motion programs</h3>
          <span className="ml-auto text-[9px] text-muted-foreground">
            versioned program package
          </span>
        </div>
        {motionProjectsLoading ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            Loading Motion projects…
          </p>
        ) : motionProjects.length === 0 ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            No saved Motion projects found.
          </p>
        ) : (
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {motionProjects.map((project) => (
              <Button
                key={project.id}
                type="button"
                variant="ghost"
                size="sm"
                disabled={importingMotionId !== null}
                onClick={() => void importMotionProgram(project.id)}
                className="h-7 w-full justify-start gap-2 px-2 text-left text-[10px]"
              >
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                  {project.duration.toFixed(1)}s
                </span>
                {importingMotionId === project.id && (
                  <span className="shrink-0 text-[9px] text-violet-300">
                    Importing…
                  </span>
                )}
              </Button>
            ))}
          </div>
        )}
      </section>

      <div className="relative flex h-8 shrink-0 items-center rounded-md border border-border/40 bg-secondary/30 focus-within:ring-1 focus-within:ring-ring/50">
        <SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search primitives…"
          aria-label="Search primitives"
          className="h-full min-w-0 flex-1 border-0 bg-transparent pl-8 pr-1 text-xs shadow-none focus-visible:ring-0"
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Filter primitives"
              title="Filter primitives"
              className="relative mr-0.5 size-7 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
            >
              <SlidersHorizontalIcon className="size-3.5" />
              {activeFilterCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full bg-primary text-[8px] leading-none text-primary-foreground"
                >
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            side="bottom"
            className="w-72 gap-0 overflow-hidden p-0"
          >
            <div className="flex items-center justify-between border-b border-border/50 px-3 py-2">
              <span className="text-xs font-semibold">Filters</span>
              {activeFilterCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCategory('all');
                    setKind('all');
                  }}
                  className="h-6 px-2 text-[10px] text-muted-foreground"
                >
                  Clear
                </Button>
              )}
            </div>
            <div className="max-h-[60vh] space-y-3 overflow-y-auto p-2.5">
              <fieldset className="space-y-1">
                <legend className="mb-1 text-[10px] font-semibold text-muted-foreground">
                  Category
                </legend>
                <RadioGroup
                  aria-label="Category"
                  value={category}
                  onValueChange={handleCategoryChange}
                  className="gap-0.5"
                >
                  <div className="flex items-center justify-between rounded px-2 py-1.5 hover:bg-accent">
                    <div className="flex items-center gap-2">
                      <RadioGroupItem
                        id="primitive-category-all"
                        value="all"
                        className="size-3.5"
                      />
                      <label
                        htmlFor="primitive-category-all"
                        className="flex-1 cursor-pointer text-xs"
                      >
                        All categories
                      </label>
                    </div>
                    <span className="font-mono text-[9px] text-muted-foreground">
                      {registry.list().length}
                    </span>
                  </div>
                  {categories.map(({ category: value, count }) => {
                    const id = `primitive-category-${value}`;
                    return (
                      <div
                        key={value}
                        className="flex items-center justify-between rounded px-2 py-1.5 hover:bg-accent"
                      >
                        <div className="flex items-center gap-2">
                          <RadioGroupItem
                            id={id}
                            value={value}
                            className="size-3.5"
                          />
                          <label
                            htmlFor={id}
                            className="flex-1 cursor-pointer text-xs"
                          >
                            {CATEGORY_LABELS[value]}
                          </label>
                        </div>
                        <span className="font-mono text-[9px] text-muted-foreground">
                          {count}
                        </span>
                      </div>
                    );
                  })}
                </RadioGroup>
              </fieldset>

              <fieldset className="space-y-1 border-t border-border/50 pt-2">
                <legend className="mb-1 text-[10px] font-semibold text-muted-foreground">
                  Type
                </legend>
                <RadioGroup
                  aria-label="Type"
                  value={kind}
                  onValueChange={handleKindChange}
                  className="gap-0.5"
                >
                  {(['all', 'recipe', 'native', 'code'] as const).map(
                    (value) => {
                      const id = `primitive-kind-${value}`;
                      return (
                        <div
                          key={value}
                          className="flex items-center justify-between rounded px-2 py-1.5 hover:bg-accent"
                        >
                          <div className="flex items-center gap-2">
                            <RadioGroupItem
                              id={id}
                              value={value}
                              className="size-3.5"
                            />
                            <label
                              htmlFor={id}
                              className="flex-1 cursor-pointer text-xs"
                            >
                              {value === 'all'
                                ? 'All types'
                                : KIND_DETAILS[value].label}
                            </label>
                          </div>
                          <span className="font-mono text-[9px] text-muted-foreground">
                            {kindCounts[value]}
                          </span>
                        </div>
                      );
                    },
                  )}
                </RadioGroup>
              </fieldset>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-col gap-1.5">
        {manifests.map((manifest) => (
          <button
            key={manifest.id}
            type="button"
            onClick={() => openEditor(manifest)}
            className="group flex w-full items-center gap-2 rounded-md border border-border/40 bg-card/35 p-2 text-left transition-colors hover:border-primary/40 hover:bg-card/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Configure ${manifest.title}`}
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded bg-secondary/70">
              {CATEGORY_ICONS[manifest.category]}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[11px] font-medium text-foreground">
                  {manifest.title}
                </span>
                <span className="shrink-0 text-[9px] text-muted-foreground">
                  {CATEGORY_LABELS[manifest.category]}
                </span>
              </span>
              <span className="mt-0.5 block line-clamp-1 text-[10px] leading-snug text-muted-foreground">
                {manifest.description}
              </span>
              <span className="mt-1 flex items-center gap-2 text-[9px] text-muted-foreground">
                <span
                  className={`inline-flex items-center gap-1 ${KIND_DETAILS[manifest.kind].className}`}
                >
                  {(() => {
                    const KindIcon = KIND_DETAILS[manifest.kind].icon;
                    return <KindIcon className="size-3" aria-hidden="true" />;
                  })()}
                  {KIND_DETAILS[manifest.kind].label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock3Icon className="size-3" aria-hidden="true" />
                  {(manifest.durationMs / 1000).toFixed(1)}s
                </span>
                <span>
                  {manifest.variables.length} setting
                  {manifest.variables.length === 1 ? '' : 's'}
                </span>
              </span>
            </span>
            <span className="flex size-7 shrink-0 items-center justify-center rounded border border-border/50 text-muted-foreground group-hover:border-primary/40 group-hover:text-primary">
              <ChevronRightIcon className="size-3.5" aria-hidden="true" />
              <span className="sr-only">Configure</span>
            </span>
          </button>
        ))}
      </div>

      {manifests.length === 0 && (
        <p className="py-6 text-center text-[11px] text-muted-foreground">
          No primitives match these filters.
        </p>
      )}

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
