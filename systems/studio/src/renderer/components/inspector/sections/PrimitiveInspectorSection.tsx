/**
 * components/studio/inspector/sections/PrimitiveInspectorSection.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Generic variable inspector for native and code `itemType: 'primitive'` clips.
 *
 * Variable changes go through `buildPrimitiveVarsUpdate`, the same builder the
 * agent tools use, so validation and the stored payload stay identical across
 * both paths. When the pinned version is unavailable, the section explains why
 * and disables editing instead of writing against a different manifest.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState } from 'react';
import { GitForkIcon, RefreshCwIcon, RotateCcwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@qeda/ui/button';
import type { TimelineClip } from '../../../../lib/studio-types';
import type {
  MotionProgramSnapshot,
  TraceProgramSnapshot,
} from '../../../../lib/types';
import {
  buildPrimitiveVarsUpdate,
  describePinnedPrimitiveProblem,
} from '../../../../lib/editing/primitives';
import { resolvePrimitiveVars } from '../../../../lib/primitives/manifest';
import { getPrimitiveRegistry } from '../../../../lib/primitives/registry';
import {
  createTraceProgramSnapshot,
  resolveTraceProgramSnapshot,
  traceProgramExternalMediaReferences,
} from '../../../../lib/primitives/trace/render';
import {
  createMotionProgramSnapshot,
  resolveMotionProgramSnapshot,
} from '../../../../lib/primitives/motion/render';
import {
  defaultPrimitiveVars,
  PrimitiveVariableGroups,
} from '../../content/primitives/PrimitiveVariableFields';
import { StudioPanelSection } from '../components';

interface PrimitiveInspectorSectionProps {
  clip: TimelineClip;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tracePrograms?: TraceProgramSnapshot[];
  onUpdateTracePrograms?: (programs: TraceProgramSnapshot[]) => Promise<void>;
  motionPrograms?: MotionProgramSnapshot[];
  onUpdateMotionPrograms?: (programs: MotionProgramSnapshot[]) => Promise<void>;
}

export function PrimitiveInspectorSection({
  clip,
  onUpdateClip,
  open,
  onOpenChange,
  tracePrograms = [],
  onUpdateTracePrograms,
  motionPrograms = [],
  onUpdateMotionPrograms,
}: PrimitiveInspectorSectionProps) {
  const [varsError, setVarsError] = useState<{
    clipId: string;
    message: string;
  } | null>(null);
  const [traceProgramBusy, setTraceProgramBusy] = useState(false);
  const [motionProgramBusy, setMotionProgramBusy] = useState(false);

  const primitive = clip.payload?.primitive;
  if (!primitive) return null;

  if (primitive.motionProgram) {
    const program = primitive.motionProgram;
    const snapshot = resolveMotionProgramSnapshot(program, motionPrograms);
    const busy = motionProgramBusy;
    const setClipProgram = (next: MotionProgramSnapshot) => {
      onUpdateClip(clip.id, {
        payload: {
          ...clip.payload,
          primitive: {
            ...primitive,
            motionProgram: {
              programId: next.id,
              programVersion: next.version,
            },
          },
        },
      });
    };
    const pinProgram = async (next: MotionProgramSnapshot) => {
      if (!onUpdateMotionPrograms) return;
      const hasPackage = motionPrograms.some(
        (entry) => entry.id === next.id && entry.version === next.version,
      );
      if (!hasPackage) await onUpdateMotionPrograms([...motionPrograms, next]);
      setClipProgram(next);
    };
    const updateFromSource = async () => {
      if (!snapshot || !onUpdateMotionPrograms) return;
      setMotionProgramBusy(true);
      try {
        const packaged = await window.electron.ipc.invoke<{
          document: import('@qeda/ipc-contracts').MotionDocument;
          revision: number;
          storageId: string;
          bundledAssetCount: number;
          unresolvedAssets: string[];
        }>('motion:package-for-showcase', {
          projectId: snapshot.sourceProjectId,
        });
        const next = createMotionProgramSnapshot(
          packaged.document,
          packaged.revision,
          { unresolvedAssets: packaged.unresolvedAssets },
        );
        await pinProgram(next);
        if (packaged.unresolvedAssets.length > 0) {
          toast.warning(
            `Updated ${packaged.document.meta.name}; ${packaged.unresolvedAssets.length} asset ${
              packaged.unresolvedAssets.length === 1 ? 'remains' : 'remain'
            } unresolved.`,
          );
        } else {
          toast.success(
            `Updated ${packaged.document.meta.name} to revision ${packaged.revision}`,
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Could not update Motion program: ${error.message}`
            : 'Could not update Motion program.',
        );
      } finally {
        setMotionProgramBusy(false);
      }
    };
    const forkProgram = async () => {
      if (!snapshot || !onUpdateMotionPrograms) return;
      setMotionProgramBusy(true);
      try {
        const name = `${snapshot.document.meta.name} (Showcase fork)`;
        const forked = await window.electron.ipc.invoke<{
          projectId: string;
          path: string;
          document: import('@qeda/ipc-contracts').MotionDocument;
          revision: number;
          storageId: string;
          unresolvedAssets: string[];
        }>('motion:fork-showcase-program', {
          document: snapshot.document,
          name,
        });
        const next = createMotionProgramSnapshot(
          forked.document,
          forked.revision,
          { unresolvedAssets: forked.unresolvedAssets },
        );
        await pinProgram(next);
        if (next.unresolvedAssets?.length) {
          toast.warning(
            `Forked Motion program; ${next.unresolvedAssets.length} asset ${
              next.unresolvedAssets.length === 1 ? 'remains' : 'remain'
            } unresolved.`,
          );
        } else {
          toast.success(`Forked Motion program as ${forked.projectId}`);
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Could not fork Motion program: ${error.message}`
            : 'Could not fork Motion program.',
        );
      } finally {
        setMotionProgramBusy(false);
      }
    };
    const legacySnapshot = 'document' in program ? program : null;
    const unresolvedAssets = snapshot?.unresolvedAssets ?? [];
    const unresolvedAssetCount = unresolvedAssets.length;
    return (
      <StudioPanelSection
        title="Motion program"
        open={open}
        onOpenChange={onOpenChange}
      >
        <div className="space-y-1 rounded-md border border-violet-500/20 bg-violet-500/[0.035] px-2 py-1.5">
          <p className="truncate text-[11px] font-medium text-foreground">
            {snapshot?.document.meta.name ?? clip.name}
          </p>
          <p className="font-mono text-[9px] text-muted-foreground">
            {legacySnapshot
              ? `Source ${legacySnapshot.sourceProjectId} · revision ${legacySnapshot.sourceRevision}`
              : 'programId' in program
                ? `${program.programId} · ${program.programVersion}`
                : 'Unknown Motion program'}
          </p>
          <p className="text-[10px] leading-snug text-muted-foreground">
            This clip pins one reusable Motion package version. Changes to the
            source project do not silently update it.
          </p>
          {unresolvedAssetCount > 0 && (
            <div
              role="note"
              className="rounded border border-amber-500/25 bg-amber-500/[0.06] px-1.5 py-1 text-[10px] leading-snug text-amber-300"
            >
              {unresolvedAssetCount} asset{' '}
              {unresolvedAssetCount === 1 ? 'is' : 's are'} not bundled;
              playback may omit {unresolvedAssetCount === 1 ? 'it' : 'them'}.
              <details className="mt-1">
                <summary className="cursor-pointer text-[9px] text-amber-200/90">
                  Show unresolved assets
                </summary>
                <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto font-mono text-[8px] text-amber-200/90">
                  {unresolvedAssets.map((asset) => (
                    <li key={asset} className="break-all">
                      {asset}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
          {onUpdateMotionPrograms && (
            <div className="flex gap-1 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 flex-1 gap-1 px-1.5 text-[9px]"
                disabled={busy || !snapshot}
                onClick={() => void updateFromSource()}
              >
                <RefreshCwIcon className="size-3" />
                Update from source
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 flex-1 gap-1 px-1.5 text-[9px]"
                disabled={busy || !snapshot}
                onClick={() => void forkProgram()}
              >
                <GitForkIcon className="size-3" />
                Fork
              </Button>
            </div>
          )}
        </div>
      </StudioPanelSection>
    );
  }

  if (primitive.traceProgram) {
    const program = primitive.traceProgram;
    const snapshot = resolveTraceProgramSnapshot(program, tracePrograms);
    const busy = traceProgramBusy;
    const setClipProgram = (next: TraceProgramSnapshot) => {
      onUpdateClip(clip.id, {
        payload: {
          ...clip.payload,
          primitive: {
            ...primitive,
            traceProgram: {
              programId: next.id,
              programVersion: next.version,
            },
          },
        },
      });
    };
    const pinProgram = async (next: TraceProgramSnapshot) => {
      if (!onUpdateTracePrograms) return;
      const hasPackage = tracePrograms.some(
        (entry) => entry.id === next.id && entry.version === next.version,
      );
      if (!hasPackage) await onUpdateTracePrograms([...tracePrograms, next]);
      setClipProgram(next);
    };
    const updateFromSource = async () => {
      if (!snapshot || !onUpdateTracePrograms) return;
      setTraceProgramBusy(true);
      try {
        const packaged = await window.electron.ipc.invoke<{
          project: import('@/lib/trace/types').TraceProject;
          revision: number;
          bundledMediaCount: number;
          unresolvedMedia: string[];
        }>('trace:package-for-showcase', {
          projectId: snapshot.sourceProjectId,
        });
        const next = createTraceProgramSnapshot(
          packaged.project,
          packaged.revision,
        );
        await pinProgram(next);
        const unresolvedMedia =
          packaged.unresolvedMedia.length > 0
            ? packaged.unresolvedMedia
            : traceProgramExternalMediaReferences(next.project);
        if (unresolvedMedia.length > 0) {
          toast.warning(
            `Updated ${packaged.project.name}; ${unresolvedMedia.length} image link${
              unresolvedMedia.length === 1 ? '' : 's'
            } remain external.`,
          );
        } else {
          toast.success(
            `Updated ${packaged.project.name} to revision ${packaged.revision}`,
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Could not update Trace program: ${error.message}`
            : 'Could not update Trace program.',
        );
      } finally {
        setTraceProgramBusy(false);
      }
    };
    const forkProgram = async () => {
      if (!snapshot || !onUpdateTracePrograms) return;
      setTraceProgramBusy(true);
      let forkProjectId: string | null = null;
      try {
        const name = `${snapshot.project.name} (Showcase fork)`;
        const created = await window.electron.ipc.invoke<{
          projectId: string;
          path: string;
        }>('trace:create-project', {
          name,
          width: snapshot.project.width,
          height: snapshot.project.height,
        });
        forkProjectId = created.projectId;
        const forkedProject = {
          ...snapshot.project,
          id: created.projectId,
          name,
        };
        const saved = await window.electron.ipc.invoke<{
          revision: number;
          savedAt: string;
        }>('trace:save-project', {
          projectId: created.projectId,
          project: forkedProject,
          expectedRevision: 0,
        });
        const fork = createTraceProgramSnapshot(forkedProject, saved.revision);
        await pinProgram(fork);
        const unresolvedMedia = traceProgramExternalMediaReferences(fork.project);
        if (unresolvedMedia.length > 0) {
          toast.warning(
            `Forked Trace program; ${unresolvedMedia.length} image link${
              unresolvedMedia.length === 1 ? '' : 's'
            } remain external.`,
          );
        } else {
          toast.success(`Forked Trace program as ${created.projectId}`);
        }
      } catch (error) {
        if (forkProjectId) {
          await window.electron.ipc
            .invoke('trace:delete-project', { projectId: forkProjectId })
            .catch(() => undefined);
        }
        toast.error(
          error instanceof Error
            ? `Could not fork Trace program: ${error.message}`
            : 'Could not fork Trace program.',
        );
      } finally {
        setTraceProgramBusy(false);
      }
    };
    const legacySnapshot = 'project' in program ? program : null;
    const externalMediaReferences = snapshot
      ? traceProgramExternalMediaReferences(snapshot.project)
      : [];
    const externalMediaCount = externalMediaReferences.length;
    return (
      <StudioPanelSection
        title="Trace program"
        open={open}
        onOpenChange={onOpenChange}
      >
        <div className="space-y-1 rounded-md border border-sky-500/20 bg-sky-500/[0.035] px-2 py-1.5">
          <p className="truncate text-[11px] font-medium text-foreground">
            {legacySnapshot?.project.name ?? clip.name}
          </p>
          <p className="font-mono text-[9px] text-muted-foreground">
            {legacySnapshot
              ? `Source ${legacySnapshot.sourceProjectId} · revision ${legacySnapshot.sourceRevision}`
              : 'programId' in program
                ? `${program.programId} · ${program.programVersion}`
                : 'Unknown Trace program'}
          </p>
          <p className="text-[10px] leading-snug text-muted-foreground">
            This clip pins one reusable Trace package version. Changes to the
            source project do not silently update it.
          </p>
          {externalMediaCount > 0 && (
            <div
              role="note"
              className="rounded border border-amber-500/25 bg-amber-500/[0.06] px-1.5 py-1 text-[10px] leading-snug text-amber-300"
            >
              {externalMediaCount} linked image{' '}
              {externalMediaCount === 1 ? 'is' : 'sources are'} not bundled;
              access to those files or URLs is still required.
              <details className="mt-1">
                <summary className="cursor-pointer text-[9px] text-amber-200/90">
                  Show external image sources
                </summary>
                <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto font-mono text-[8px] text-amber-200/90">
                  {externalMediaReferences.map((reference) => (
                    <li key={reference} className="break-all">
                      {reference}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
          {onUpdateTracePrograms && (
            <div className="flex gap-1 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 flex-1 gap-1 px-1.5 text-[9px]"
                disabled={busy || !snapshot}
                onClick={() => void updateFromSource()}
              >
                <RefreshCwIcon className="size-3" />
                Update from source
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 flex-1 gap-1 px-1.5 text-[9px]"
                disabled={busy || !snapshot}
                onClick={() => void forkProgram()}
              >
                <GitForkIcon className="size-3" />
                Fork
              </Button>
            </div>
          )}
        </div>
      </StudioPanelSection>
    );
  }

  const registry = getPrimitiveRegistry();
  const resolution = registry.resolvePinned(
    primitive.primitiveId,
    primitive.primitiveVersion,
  );

  if (resolution.status !== 'exact') {
    return (
      <StudioPanelSection
        title="Primitive"
        open={open}
        onOpenChange={onOpenChange}
      >
        <p
          role="alert"
          className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 text-[11px] leading-snug text-amber-200"
        >
          {describePinnedPrimitiveProblem(primitive, resolution)}
        </p>
      </StudioPanelSection>
    );
  }

  const manifest = resolution.manifest;
  const currentVars = resolvePrimitiveVars(manifest, primitive.vars).vars;

  const applyChanges = (changes: Record<string, unknown>) => {
    const update = buildPrimitiveVarsUpdate(clip.payload, changes, registry);
    if (!update.ok) {
      setVarsError({ clipId: clip.id, message: update.error });
      return;
    }
    setVarsError(null);
    onUpdateClip(clip.id, update.patch);
  };

  const visibleError = varsError?.clipId === clip.id ? varsError.message : null;

  return (
    <StudioPanelSection
      title="Primitive"
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="flex items-center justify-between gap-2 rounded-md border border-border/40 bg-muted/20 px-2 py-1.5">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-foreground">
            {manifest.title}
          </p>
          <p className="truncate font-mono text-[9px] text-muted-foreground">
            {manifest.id}@{manifest.version} · {manifest.space ?? 'content'}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 shrink-0 gap-1 px-1.5 text-[10px]"
          title="Reset variables to defaults"
          onClick={() => applyChanges(defaultPrimitiveVars(manifest))}
        >
          <RotateCcwIcon className="size-3" />
          Reset
        </Button>
      </div>

      <PrimitiveVariableGroups
        manifest={manifest}
        values={currentVars}
        onChange={(id, value) => applyChanges({ [id]: value })}
      />

      {visibleError && (
        <p role="alert" className="text-[10px] text-destructive">
          {visibleError}
        </p>
      )}

      <p className="rounded bg-muted/20 px-2 py-1 text-[10px] leading-snug text-muted-foreground">
        {manifest.useWhen}
      </p>
    </StudioPanelSection>
  );
}
