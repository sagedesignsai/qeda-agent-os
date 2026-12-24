/**
 * components/studio/content/tabs/StudioProgramsTab.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * First-class Programs workspace for Showcase Studio.
 *
 * Trace and Motion stay editable sources outside the show. This tab owns the
 * show-facing bridge: refreshable source project lists, package preflight,
 * source links, and the take-level pinned snapshot library with explicit
 * update-all/fork/cleanup actions and persistent unresolved diagnostics.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  Clock3Icon,
  ExternalLinkIcon,
  FilmIcon,
  GitForkIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  WorkflowIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@qeda/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qeda/ui/dialog';
import { Input } from '@qeda/ui/input';
import type { AddClipHandler } from '../items/ContentCardItem';
import type {
  MotionProjectSummary,
  TraceProjectSummary,
} from '@qeda/ipc-contracts';
import type {
  MotionProgramSnapshot,
  StudioTake,
  TraceProgramSnapshot,
} from '../../../../lib/types';
import {
  countPinnedProgramUsage,
  programSnapshotName,
  programUnresolvedReferences,
  type StudioProgramKind,
  type StudioProgramPinRef,
  type StudioProgramSnapshot,
} from '../../../../lib/programs';
import { getActiveStudioScene } from '../../../../lib/scenes';
import {
  createTraceProgramClipPayload,
  createTraceProgramSnapshot,
} from '../../../../lib/primitives/trace/render';
import {
  createMotionProgramClipPayload,
  createMotionProgramSnapshot,
  motionProgramSnapshotDurationMs,
} from '../../../../lib/primitives/motion/render';
import { timelineStore } from '../../../hooks/use-timeline-store';

interface StudioProgramsTabProps {
  onAddClip: AddClipHandler;
  activeTake?: StudioTake | null;
  onUpdateTracePrograms?: (
    programs: NonNullable<StudioTake['tracePrograms']>,
  ) => Promise<void>;
  onUpdateMotionPrograms?: (
    programs: NonNullable<StudioTake['motionPrograms']>,
  ) => Promise<void>;
  onOpenSourceProject?: (
    kind: StudioProgramKind,
    projectId?: string,
  ) => void;
  onReplaceProgramPin?: (
    kind: StudioProgramKind,
    previous: StudioProgramPinRef,
    next: StudioProgramSnapshot,
  ) => Promise<StudioTake | null>;
}

interface PackagedProgram {
  kind: StudioProgramKind;
  snapshot: StudioProgramSnapshot;
  unresolved: string[];
  bundledCount: number;
  durationMs: number;
  name: string;
}

interface PlacementDraft extends PackagedProgram {
  projectId: string;
}

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function formatDate(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

async function packageTraceProject(projectId: string): Promise<PackagedProgram> {
  const packaged = await window.electron.ipc.invoke<{
    project: import('@/lib/trace/types').TraceProject;
    revision: number;
    bundledMediaCount: number;
    unresolvedMedia: string[];
  }>('trace:package-for-showcase', { projectId });
  const snapshot = createTraceProgramSnapshot(packaged.project, packaged.revision);
  const unresolved =
    packaged.unresolvedMedia.length > 0
      ? packaged.unresolvedMedia
      : programUnresolvedReferences('trace', snapshot);
  return {
    kind: 'trace',
    snapshot,
    unresolved,
    bundledCount: packaged.bundledMediaCount,
    durationMs: Math.max(100, Math.round(packaged.project.durationMs) || 100),
    name: packaged.project.name,
  };
}

async function packageMotionProject(projectId: string): Promise<PackagedProgram> {
  const packaged = await window.electron.ipc.invoke<{
    document: import('@qeda/ipc-contracts').MotionDocument;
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
  return {
    kind: 'motion',
    snapshot,
    unresolved: [...packaged.unresolvedAssets],
    bundledCount: packaged.bundledAssetCount,
    durationMs: Math.max(100, motionProgramSnapshotDurationMs(snapshot)),
    name: packaged.document.meta.name,
  };
}

export function StudioProgramsTab({
  onAddClip,
  activeTake,
  onUpdateTracePrograms,
  onUpdateMotionPrograms,
  onOpenSourceProject,
  onReplaceProgramPin,
}: StudioProgramsTabProps) {
  const [traceProjects, setTraceProjects] = useState<TraceProjectSummary[]>([]);
  const [motionProjects, setMotionProjects] = useState<MotionProjectSummary[]>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [placement, setPlacement] = useState<PlacementDraft | null>(null);
  const [placementStartMs, setPlacementStartMs] = useState('0');
  const [createKind, setCreateKind] = useState<StudioProgramKind | null>(null);
  const [createName, setCreateName] = useState('');
  const [creating, setCreating] = useState(false);
  const requestIdRef = useRef(0);
  const [expandedDiagnostics, setExpandedDiagnostics] = useState<string | null>(
    null,
  );

  const refreshProjects = useCallback(async (options?: { quiet?: boolean }) => {
    const ipc = window.electron?.ipc;
    if (!ipc) {
      setLoading(false);
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    if (!options?.quiet) setLoading(true);
    try {
      const [traceResult, motionResult] = await Promise.all([
        ipc.invoke<{ projects: TraceProjectSummary[] }>('trace:list-projects', {
          includeMissing: true,
        }),
        ipc.invoke<{ projects: MotionProjectSummary[] }>('motion:list-projects', {
          includeMissing: true,
        }),
      ]);
      if (requestIdRef.current !== requestId) return;
      setTraceProjects(
        Array.isArray(traceResult.projects) ? traceResult.projects : [],
      );
      setMotionProjects(
        Array.isArray(motionResult.projects) ? motionResult.projects : [],
      );
    } catch (error) {
      if (requestIdRef.current === requestId) {
        toast.error(
          error instanceof Error
            ? `Could not load program projects: ${error.message}`
            : 'Could not load program projects.',
        );
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProjects();
    const ipc = window.electron?.ipc;
    const cleanups: Array<() => void> = [];
    if (ipc && typeof ipc.on === 'function') {
      cleanups.push(
        ipc.on('trace:changed', () => {
          void refreshProjects({ quiet: true });
        }),
      );
      cleanups.push(
        ipc.on('motion:changed', () => {
          void refreshProjects({ quiet: true });
        }),
      );
    }
    const onFocus = () => void refreshProjects({ quiet: true });
    window.addEventListener('focus', onFocus);
    return () => {
      cleanups.forEach((cleanup) => cleanup());
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshProjects]);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredTrace = useMemo(
    () =>
      traceProjects.filter(
        (project) =>
          !normalizedQuery ||
          project.name.toLowerCase().includes(normalizedQuery),
      ),
    [normalizedQuery, traceProjects],
  );
  const filteredMotion = useMemo(
    () =>
      motionProjects.filter(
        (project) =>
          !normalizedQuery ||
          project.name.toLowerCase().includes(normalizedQuery),
      ),
    [normalizedQuery, motionProjects],
  );

  const traceSourceById = useMemo(
    () => new Map(traceProjects.map((project) => [project.id, project])),
    [traceProjects],
  );
  const motionSourceById = useMemo(
    () => new Map(motionProjects.map((project) => [project.id, project])),
    [motionProjects],
  );

  const pinnedPrograms = useMemo(
    () => [
      ...(activeTake?.tracePrograms ?? []).map((snapshot) => ({
        kind: 'trace' as const,
        snapshot: snapshot as StudioProgramSnapshot,
      })),
      ...(activeTake?.motionPrograms ?? []).map((snapshot) => ({
        kind: 'motion' as const,
        snapshot: snapshot as StudioProgramSnapshot,
      })),
    ],
    [activeTake?.motionPrograms, activeTake?.tracePrograms],
  );

  const activeSceneName = activeTake
    ? activeTake.scenes?.length
      ? getActiveStudioScene(activeTake).name
      : 'Scene 1'
    : 'current scene';

  const openPlacementDialog = async (
    kind: StudioProgramKind,
    project: TraceProjectSummary | MotionProjectSummary,
  ) => {
    const key = `${kind}:${project.id}`;
    setBusyKey(key);
    try {
      const packaged =
        kind === 'trace'
          ? await packageTraceProject(project.id)
          : await packageMotionProject(project.id);
      setPlacement({ ...packaged, projectId: project.id });
      setPlacementStartMs(String(timelineStore.getState().currentTimeMs));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not package program: ${error.message}`
          : 'Could not package program.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const confirmPlacement = async () => {
    if (!placement || !activeTake || !onAddClip) return;
    if (
      (placement.kind === 'trace' && !onUpdateTracePrograms) ||
      (placement.kind === 'motion' && !onUpdateMotionPrograms)
    ) {
      toast.error('Open a Showcase project before placing a program.');
      return;
    }
    const libraryKey =
      placement.kind === 'trace' ? 'tracePrograms' : 'motionPrograms';
    const currentPrograms = (activeTake[libraryKey] ?? []) as StudioProgramSnapshot[];
    const hasPinned = currentPrograms.some(
      (entry) =>
        entry.id === placement.snapshot.id &&
        entry.version === placement.snapshot.version,
    );
    const startMs = Math.max(0, Math.round(Number(placementStartMs) || 0));
    setBusyKey(`place:${placement.projectId}`);
    try {
      if (!hasPinned) {
        if (placement.kind === 'trace') {
          await onUpdateTracePrograms?.(
            [...currentPrograms, placement.snapshot] as TraceProgramSnapshot[],
          );
        } else {
          await onUpdateMotionPrograms?.(
            [...currentPrograms, placement.snapshot] as MotionProgramSnapshot[],
          );
        }
      }
      const inserted = await onAddClip(
        {
          trackType: 'overlays',
          itemType: 'primitive',
          name: `${placement.name} · ${
            placement.kind === 'trace' ? 'Trace' : 'Motion'
          }`,
          durationMs: placement.durationMs,
          color: placement.kind === 'trace' ? '#0ea5e9' : '#a855f7',
          payload: {
            primitive:
              placement.kind === 'trace'
                ? createTraceProgramClipPayload(
                    placement.snapshot as TraceProgramSnapshot,
                  )
                : createMotionProgramClipPayload(
                    placement.snapshot as MotionProgramSnapshot,
                  ),
          },
        },
        startMs,
      );
      if (inserted === false) return;
      if (placement.unresolved.length > 0) {
        toast.warning(
          `Placed ${placement.name}; ${placement.unresolved.length} dependency ${
            placement.unresolved.length === 1 ? 'remains' : 'remain'
          } unresolved.`,
        );
      } else if (placement.bundledCount > 0) {
        toast.success(
          `Placed ${placement.name} and bundled ${placement.bundledCount} ${
            placement.kind === 'trace' ? 'image' : 'asset'
          }${placement.bundledCount === 1 ? '' : 's'}.`,
        );
      } else {
        toast.success(`Placed ${placement.name} in ${activeSceneName}.`);
      }
      setPlacement(null);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not place program: ${error.message}`
          : 'Could not place program.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleForkPinned = async (
    kind: StudioProgramKind,
    snapshot: StudioProgramSnapshot,
  ) => {
    const key = `fork:${kind}:${snapshot.id}:${snapshot.version}`;
    setBusyKey(key);
    try {
      if (kind === 'trace') {
        const trace = snapshot as TraceProgramSnapshot;
        const name = `${trace.project.name} (Showcase fork)`;
        const created = await window.electron.ipc.invoke<{ projectId: string }>(
          'trace:create-project',
          {
            name,
            width: trace.project.width,
            height: trace.project.height,
          },
        );
        const forkedProject = {
          ...trace.project,
          id: created.projectId,
          name,
        };
        await window.electron.ipc.invoke('trace:save-project', {
          projectId: created.projectId,
          project: forkedProject,
          expectedRevision: 0,
        });
        toast.success(`Forked Trace program as ${name}`);
        await refreshProjects({ quiet: true });
        onOpenSourceProject?.('trace', created.projectId);
      } else {
        const motion = snapshot as MotionProgramSnapshot;
        const name = `${motion.document.meta.name} (Showcase fork)`;
        const forked = await window.electron.ipc.invoke<{
          projectId: string;
        }>('motion:fork-showcase-program', {
          document: motion.document,
          name,
        });
        toast.success(`Forked Motion program as ${name}`);
        await refreshProjects({ quiet: true });
        onOpenSourceProject?.('motion', forked.projectId);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not fork program: ${error.message}`
          : 'Could not fork program.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const updateAllPlacements = async (
    kind: StudioProgramKind,
    snapshot: StudioProgramSnapshot,
  ) => {
    if (!onReplaceProgramPin) return;
    const key = `update:${kind}:${snapshot.id}:${snapshot.version}`;
    setBusyKey(key);
    try {
      const packaged =
        kind === 'trace'
          ? await packageTraceProject(snapshot.sourceProjectId)
          : await packageMotionProject(snapshot.sourceProjectId);
      if (
        packaged.snapshot.id === snapshot.id &&
        packaged.snapshot.version === snapshot.version
      ) {
        toast.info('This pin already matches the latest source revision.');
        return;
      }
      const saved = await onReplaceProgramPin(
        kind,
        { programId: snapshot.id, programVersion: snapshot.version },
        packaged.snapshot,
      );
      if (!saved) return;
      if (packaged.unresolved.length > 0) {
        toast.warning(
          `Updated placements to revision ${packaged.snapshot.sourceRevision}; ${packaged.unresolved.length} dependency ${
            packaged.unresolved.length === 1 ? 'remains' : 'remain'
          } unresolved.`,
        );
      } else {
        toast.success(
          `Updated all placements to revision ${packaged.snapshot.sourceRevision}.`,
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not update pin: ${error.message}`
          : 'Could not update pin.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const removeUnusedPin = async (
    kind: StudioProgramKind,
    snapshot: StudioProgramSnapshot,
  ) => {
    const library =
      kind === 'trace'
        ? activeTake?.tracePrograms ?? []
        : activeTake?.motionPrograms ?? [];
    const filtered = library.filter(
      (entry) =>
        !(entry.id === snapshot.id && entry.version === snapshot.version),
    );
    if (kind === 'trace') {
      if (!onUpdateTracePrograms) return;
      await onUpdateTracePrograms(filtered as TraceProgramSnapshot[]);
    } else {
      if (!onUpdateMotionPrograms) return;
      await onUpdateMotionPrograms(filtered as MotionProgramSnapshot[]);
    }
    toast.success(`Removed unused pinned program ${programSnapshotName(kind, snapshot)}.`);
  };

  const submitCreate = async () => {
    if (!createKind) return;
    const name = createName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const result = await window.electron.ipc.invoke<{ projectId: string }>(
        createKind === 'trace' ? 'trace:create-project' : 'motion:create-project',
        createKind === 'trace'
          ? { name, width: 1920, height: 1080 }
          : {
              name,
              blank: true,
              output: { width: 1920, height: 1080, fps: 30 },
              duration: 5,
            },
      );
      setCreateKind(null);
      setCreateName('');
      await refreshProjects({ quiet: true });
      onOpenSourceProject?.(createKind, result.projectId);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not create project: ${error.message}`
          : 'Could not create project.',
      );
    } finally {
      setCreating(false);
    }
  };

  const renderProjectCard = (
    kind: StudioProgramKind,
    project: TraceProjectSummary | MotionProjectSummary,
  ) => {
    const durationMs =
      kind === 'trace'
        ? (project as TraceProjectSummary).durationMs
        : ((project as MotionProjectSummary).duration || 0) * 1000;
    const revision = project.revision;
    const dimensions =
      project.width && project.height
        ? `${project.width}×${project.height}`
        : '';
    const missing = Boolean(project.missing);
    const busy = busyKey === `${kind}:${project.id}`;
    return (
      <div
        key={`${kind}:${project.id}`}
        className="rounded-md border border-border/50 bg-card/40 p-2"
      >
        <div className="flex items-start gap-2">
          <span
            className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded ${
              kind === 'trace'
                ? 'bg-sky-500/15 text-sky-300'
                : 'bg-violet-500/15 text-violet-300'
            }`}
          >
            {kind === 'trace' ? (
              <WorkflowIcon className="size-3.5" />
            ) : (
              <FilmIcon className="size-3.5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[11px] font-medium text-foreground">
                {project.name}
              </p>
              {missing && (
                <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.5 text-[8px] font-medium text-amber-300">
                  Missing
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Clock3Icon className="size-2.5" />
                {formatSeconds(durationMs)}
              </span>
              {dimensions && <span>{dimensions}</span>}
              {typeof revision === 'number' && (
                <span className="font-mono">rev {revision}</span>
              )}
              {formatDate(project.updatedAt) && (
                <span>{formatDate(project.updatedAt)}</span>
              )}
            </div>
          </div>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          <Button
            type="button"
            size="sm"
            className="h-6 gap-1 px-2 text-[9px]"
            disabled={busy || missing}
            onClick={() => void openPlacementDialog(kind, project)}
          >
            <PlusIcon className="size-2.5" />
            {busy ? 'Packaging…' : 'Place in scene'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 gap-1 px-2 text-[9px]"
            disabled={missing}
            onClick={() => onOpenSourceProject?.(kind, project.id)}
          >
            <ExternalLinkIcon className="size-2.5" />
            Open source
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto overflow-x-hidden pr-1">
      <section className="shrink-0 border-b border-border/50 pb-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Programs</h2>
            <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
              Package Trace and Motion sources into pinned Showcase placements.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
            title="Refresh source projects"
            aria-label="Refresh source projects"
            onClick={() => void refreshProjects()}
          >
            <RefreshCwIcon
              className={`size-3.5 ${loading ? 'animate-spin' : ''}`}
            />
          </Button>
        </div>
        <div className="mt-2 flex gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 flex-1 gap-1 px-2 text-[9px]"
            onClick={() => {
              setCreateKind('trace');
              setCreateName('Untitled Trace program');
            }}
          >
            <PlusIcon className="size-2.5" />
            New Trace
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 flex-1 gap-1 px-2 text-[9px]"
            onClick={() => {
              setCreateKind('motion');
              setCreateName('Untitled Motion program');
            }}
          >
            <PlusIcon className="size-2.5" />
            New Motion
          </Button>
        </div>
        <div className="mt-2 flex gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-5 flex-1 gap-1 px-1 text-[9px] text-muted-foreground"
            onClick={() => onOpenSourceProject?.('trace')}
          >
            Browse Trace projects
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-5 flex-1 gap-1 px-1 text-[9px] text-muted-foreground"
            onClick={() => onOpenSourceProject?.('motion')}
          >
            Browse Motion projects
          </Button>
        </div>
      </section>

      <section className="shrink-0 rounded-md border border-sky-500/20 bg-sky-500/[0.035] p-2">
        <div className="mb-1.5 flex items-center gap-1.5">
          <WorkflowIcon className="size-3.5 text-sky-300" />
          <h3 className="text-[11px] font-semibold">Pinned library</h3>
          <span className="ml-auto text-[9px] text-muted-foreground">
            {activeTake?.id ? 'take-level' : 'open a take'}
          </span>
        </div>
        {!activeTake ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            Open a Showcase project to manage pinned programs.
          </p>
        ) : pinnedPrograms.length === 0 ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            No pinned programs yet. Place a source project to pin its revision.
          </p>
        ) : (
          <div className="space-y-1.5">
            {pinnedPrograms.map(({ kind, snapshot }) => {
              const name = programSnapshotName(kind, snapshot);
              const usage = countPinnedProgramUsage(
                activeTake,
                kind,
                snapshot.id,
                snapshot.version,
              );
              const unresolved = programUnresolvedReferences(kind, snapshot);
              const source =
                kind === 'trace'
                  ? traceSourceById.get(snapshot.sourceProjectId)
                  : motionSourceById.get(snapshot.sourceProjectId);
              const sourceRevision = source?.revision;
              const missingSource = Boolean(source?.missing);
              const drift =
                typeof sourceRevision === 'number' &&
                sourceRevision !== snapshot.sourceRevision;
              const key = `${kind}:${snapshot.id}:${snapshot.version}`;
              const busy = busyKey?.endsWith(key) || busyKey === `place:${snapshot.sourceProjectId}`;
              const unresolvedKey = `${key}:unresolved`;
              return (
                <div
                  key={key}
                  className={`rounded-md border p-1.5 text-[10px] ${
                    kind === 'trace'
                      ? 'border-sky-500/25 bg-sky-500/[0.03]'
                      : 'border-violet-500/25 bg-violet-500/[0.03]'
                  }`}
                >
                  <div className="flex items-start gap-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10px] font-medium">
                        {name}
                      </p>
                      <p className="font-mono text-[8px] text-muted-foreground">
                        {snapshot.sourceProjectId} · {snapshot.version} ·{' '}
                        {usage} placement{usage === 1 ? '' : 's'}
                      </p>
                    </div>
                    {missingSource ? (
                      <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.5 text-[8px] text-amber-300">
                        Source missing
                      </span>
                    ) : drift ? (
                      <span className="shrink-0 rounded bg-sky-500/15 px-1 py-0.5 text-[8px] text-sky-300">
                        Update available
                      </span>
                    ) : source ? (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/15 px-1 py-0.5 text-[8px] text-emerald-300">
                        <CheckCircle2Icon className="size-2.5" />
                        Current
                      </span>
                    ) : null}
                  </div>
                  {source && (
                    <p className="mt-0.5 text-[9px] text-muted-foreground">
                      Source rev {snapshot.sourceRevision}
                      {typeof sourceRevision === 'number' &&
                      drift
                        ? ` · latest rev ${sourceRevision}`
                        : ''}
                    </p>
                  )}
                  {unresolved.length > 0 && (
                    <div className="mt-1 rounded border border-amber-500/25 bg-amber-500/[0.06] px-1.5 py-1 text-[9px] text-amber-200">
                      <button
                        type="button"
                        className="flex w-full items-center gap-1 text-left"
                        onClick={() =>
                          setExpandedDiagnostics(
                            expandedDiagnostics === unresolvedKey
                              ? null
                              : unresolvedKey,
                          )
                        }
                      >
                        <AlertTriangleIcon className="size-2.5 shrink-0" />
                        {unresolved.length}{' '}
                        {kind === 'trace'
                          ? 'external image source'
                          : 'unresolved asset'}
                        {unresolved.length === 1 ? '' : 's'}
                        <span className="ml-auto text-[8px] text-amber-300/80">
                          {expandedDiagnostics === unresolvedKey
                            ? 'Hide'
                            : 'Details'}
                        </span>
                      </button>
                      {expandedDiagnostics === unresolvedKey && (
                        <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto font-mono text-[8px] text-amber-200/90">
                          {unresolved.map((reference) => (
                            <li key={reference} className="break-all">
                              {reference}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {usage > 0 && onReplaceProgramPin && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-5 gap-1 px-1.5 text-[8px]"
                        disabled={busy || missingSource || !drift}
                        title={
                          drift
                            ? 'Update every clip pinned to this version'
                            : 'Pin already matches the listed source revision'
                        }
                        onClick={() => void updateAllPlacements(kind, snapshot)}
                      >
                        <RefreshCwIcon className="size-2.5" />
                        Update all placements
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-5 gap-1 px-1.5 text-[8px]"
                      disabled={busy}
                      onClick={() => void handleForkPinned(kind, snapshot)}
                    >
                      <GitForkIcon className="size-2.5" />
                      Fork
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-5 gap-1 px-1.5 text-[8px]"
                      disabled={missingSource}
                      onClick={() =>
                        onOpenSourceProject?.(kind, snapshot.sourceProjectId)
                      }
                    >
                      <ExternalLinkIcon className="size-2.5" />
                      Open source
                    </Button>
                    {usage === 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-5 gap-1 px-1.5 text-[8px] text-muted-foreground hover:text-destructive"
                        disabled={busy}
                        onClick={() => void removeUnusedPin(kind, snapshot)}
                      >
                        <Trash2Icon className="size-2.5" />
                        Remove unused
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="relative flex h-8 shrink-0 items-center rounded-md border border-border/40 bg-secondary/30 focus-within:ring-1 focus-within:ring-ring/50">
        <SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search source projects…"
          aria-label="Search source projects"
          className="h-full min-w-0 flex-1 border-0 bg-transparent pl-8 pr-2 text-xs shadow-none focus-visible:ring-0"
        />
      </div>

      <section className="shrink-0 rounded-md border border-sky-500/20 bg-sky-500/[0.035] p-2">
        <div className="mb-1.5 flex items-center gap-1.5">
          <WorkflowIcon className="size-3.5 text-sky-300" />
          <h3 className="text-[11px] font-semibold">Trace source projects</h3>
          <span className="ml-auto text-[9px] text-muted-foreground">
            {filteredTrace.length}
          </span>
        </div>
        {loading ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            Loading Trace projects…
          </p>
        ) : filteredTrace.length === 0 ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            {normalizedQuery
              ? 'No Trace projects match this search.'
              : 'No saved Trace projects found.'}
          </p>
        ) : (
          <div className="space-y-1">
            {filteredTrace.map((project) =>
              renderProjectCard('trace', project),
            )}
          </div>
        )}
      </section>

      <section className="shrink-0 rounded-md border border-violet-500/20 bg-violet-500/[0.035] p-2">
        <div className="mb-1.5 flex items-center gap-1.5">
          <WorkflowIcon className="size-3.5 text-violet-300" />
          <h3 className="text-[11px] font-semibold">Motion source projects</h3>
          <span className="ml-auto text-[9px] text-muted-foreground">
            {filteredMotion.length}
          </span>
        </div>
        {loading ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            Loading Motion projects…
          </p>
        ) : filteredMotion.length === 0 ? (
          <p className="px-1 py-2 text-[10px] text-muted-foreground">
            {normalizedQuery
              ? 'No Motion projects match this search.'
              : 'No saved Motion projects found.'}
          </p>
        ) : (
          <div className="space-y-1">
            {filteredMotion.map((project) =>
              renderProjectCard('motion', project),
            )}
          </div>
        )}
      </section>

      <Dialog
        open={Boolean(placement)}
        onOpenChange={(open) => {
          if (!open) setPlacement(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Place program in scene</DialogTitle>
            <DialogDescription>
              Package this source revision once and pin it to the show.
            </DialogDescription>
          </DialogHeader>
          {placement && (
            <div className="space-y-3 text-xs">
              <div className="rounded-md border border-border/60 bg-muted/20 p-2">
                <p className="font-medium">{placement.name}</p>
                <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">
                  {placement.snapshot.sourceProjectId} · rev{' '}
                  {placement.snapshot.sourceRevision} ·{' '}
                  {formatSeconds(placement.durationMs)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <span className="text-[10px] font-medium text-muted-foreground">
                    Destination scene
                  </span>
                  <div className="flex h-8 items-center rounded-md border border-border/60 bg-muted/20 px-2 text-[10px]">
                    {activeSceneName}
                  </div>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="program-placement-start"
                    className="text-[10px] font-medium text-muted-foreground"
                  >
                    Start time (ms)
                  </label>
                  <Input
                    id="program-placement-start"
                    type="number"
                    min={0}
                    step={100}
                    value={placementStartMs}
                    onChange={(event) =>
                      setPlacementStartMs(event.target.value)
                    }
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              {placement.unresolved.length > 0 ? (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/[0.06] p-2 text-[10px] text-amber-200">
                  <p className="flex items-center gap-1 font-medium">
                    <AlertTriangleIcon className="size-3" />
                    {placement.unresolved.length}{' '}
                    {placement.kind === 'trace'
                      ? 'image link'
                      : 'asset'}
                    {placement.unresolved.length === 1 ? '' : 's'} unresolved
                  </p>
                  <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto font-mono text-[8px]">
                    {placement.unresolved.map((reference) => (
                      <li key={reference} className="break-all">
                        {reference}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="rounded-md border border-emerald-500/25 bg-emerald-500/[0.05] px-2 py-1.5 text-[10px] text-emerald-300">
                  No unresolved dependencies.
                  {placement.bundledCount > 0
                    ? ` ${placement.bundledCount} ${
                        placement.kind === 'trace' ? 'image' : 'asset'
                      }${placement.bundledCount === 1 ? '' : 's'} will be bundled.`
                    : ''}
                </p>
              )}
              <p className="text-[10px] leading-snug text-muted-foreground">
                Later edits to the source project will not silently change this
                placement.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPlacement(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => void confirmPlacement()}
              disabled={!placement || busyKey !== null}
            >
              {busyKey !== null ? 'Placing…' : 'Pin & place'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(createKind)}
        onOpenChange={(open) => {
          if (!open) setCreateKind(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              New {createKind === 'trace' ? 'Trace' : 'Motion'} program
            </DialogTitle>
            <DialogDescription>
              Creates an editable source project and opens it in the{' '}
              {createKind === 'trace' ? 'Trace' : 'Motion'} editor.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label
              htmlFor="new-program-name"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Project name
            </label>
            <Input
              id="new-program-name"
              value={createName}
              autoFocus
              maxLength={80}
              onChange={(event) => setCreateName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void submitCreate();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateKind(null)}>
              Cancel
            </Button>
            <Button
              disabled={!createName.trim() || creating}
              onClick={() => void submitCreate()}
            >
              {creating ? 'Creating…' : 'Create & open'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
