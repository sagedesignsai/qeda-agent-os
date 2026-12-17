/**
 * components/studio/scenes/StudioStoryboardDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Storyboard overview: all scenes at a glance with order, duration, incoming
 * transition, clip counts and unresolved program dependencies. Editing still
 * happens in the active scene's timeline; this dialog is the story-level map.
 */

import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ClapperboardIcon,
  PlusIcon,
  Settings2Icon,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  StudioScene,
  StudioSequenceTransition,
  StudioTake,
} from '@/lib/studio/types';
import {
  programUnresolvedReferences,
  type StudioProgramKind,
  type StudioProgramSnapshot,
} from '@/lib/studio/programs';
import { resolveTraceProgramSnapshot } from '@/lib/studio/primitives/trace/render';
import { resolveMotionProgramSnapshot } from '@/lib/studio/primitives/motion/render';
import { cn } from '@/lib/utils';

interface StudioStoryboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scenes: StudioScene[];
  activeSceneId?: string;
  transitions: Record<string, StudioSequenceTransition>;
  activeTake?: StudioTake | null;
  onSelectScene: (sceneId: string) => void;
  onOpenSceneSettings: (sceneId: string) => void;
  onMoveScene: (sceneId: string, direction: 'up' | 'down') => void;
  onAddScene: () => void;
}

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function transitionLabel(transition?: StudioSequenceTransition): string {
  if (!transition || transition.type === 'cut') return 'Cut';
  if (transition.type === 'crossfade') {
    return `Crossfade ${formatSeconds(transition.durationMs)}`;
  }
  return `Dip ${formatSeconds(transition.durationMs)}`;
}

function sceneWarnings(
  scene: StudioScene,
  take: StudioTake | null | undefined,
): string[] {
  if (!take) return [];
  const warnings: string[] = [];
  for (const track of scene.tracks ?? []) {
    for (const clip of track.clips) {
      const primitive = clip.payload?.primitive;
      if (!primitive) continue;
      if (primitive.traceProgram) {
        const snapshot = resolveTraceProgramSnapshot(
          primitive.traceProgram,
          take.tracePrograms ?? [],
        );
        if (snapshot) {
          for (const reference of programUnresolvedReferences(
            'trace',
            snapshot as StudioProgramSnapshot,
          )) {
            warnings.push(`Trace: ${reference}`);
          }
        }
      }
      if (primitive.motionProgram) {
        const snapshot = resolveMotionProgramSnapshot(
          primitive.motionProgram,
          take.motionPrograms ?? [],
        );
        if (snapshot) {
          for (const reference of programUnresolvedReferences(
            'motion',
            snapshot as StudioProgramSnapshot,
          )) {
            warnings.push(`Motion: ${reference}`);
          }
        }
      }
    }
  }
  return warnings;
}

export function StudioStoryboardDialog({
  open,
  onOpenChange,
  scenes,
  activeSceneId,
  transitions,
  activeTake,
  onSelectScene,
  onOpenSceneSettings,
  onMoveScene,
  onAddScene,
}: StudioStoryboardDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClapperboardIcon className="size-4 text-primary" />
            Storyboard overview
          </DialogTitle>
          <DialogDescription>
            Review scene order, timing, transitions and dependency warnings.
            Select a scene to edit its timeline.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {scenes.map((scene, index) => {
            const active = scene.id === activeSceneId;
            const transition = transitions[scene.id];
            const clipCount = (scene.tracks ?? []).reduce(
              (sum, track) => sum + track.clips.length,
              0,
            );
            const warnings = sceneWarnings(scene, activeTake);
            return (
              <div
                key={scene.id}
                className={cn(
                  'rounded-lg border p-2.5',
                  active
                    ? 'border-primary/60 bg-primary/[0.06]'
                    : 'border-border/60 bg-card/40',
                )}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={cn(
                      'flex h-14 w-24 shrink-0 flex-col items-center justify-center rounded-md border text-center',
                      active
                        ? 'border-primary/50 bg-primary/10 text-primary'
                        : 'border-border/50 bg-muted/30 text-muted-foreground',
                    )}
                  >
                    <span className="text-[9px] font-semibold uppercase tracking-wider">
                      Scene {index + 1}
                    </span>
                    <span className="mt-0.5 text-[10px] tabular-nums">
                      {formatSeconds(scene.durationMs)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-xs font-semibold">
                        {scene.name}
                      </p>
                      {active && (
                        <span className="rounded bg-primary/15 px-1 py-0.5 text-[8px] font-medium text-primary">
                          Active
                        </span>
                      )}
                      {index > 0 && (
                        <span
                          className={cn(
                            'rounded px-1 py-0.5 text-[8px] font-medium',
                            transition && transition.type !== 'cut'
                              ? 'bg-primary/15 text-primary'
                              : 'bg-muted/50 text-muted-foreground',
                          )}
                        >
                          {transitionLabel(transition)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {clipCount} clip{clipCount === 1 ? '' : 's'} ·{' '}
                      {(scene.tracks ?? []).length} track
                      {(scene.tracks ?? []).length === 1 ? '' : 's'}
                    </p>
                    {warnings.length > 0 && (
                      <div className="mt-1 rounded border border-amber-500/25 bg-amber-500/[0.06] px-1.5 py-1 text-[9px] text-amber-200">
                        <p className="flex items-center gap-1 font-medium">
                          <AlertTriangleIcon className="size-2.5" />
                          {warnings.length} unresolved program dependenc
                          {warnings.length === 1 ? 'y' : 'ies'}
                        </p>
                        <ul className="mt-0.5 max-h-16 space-y-0.5 overflow-y-auto font-mono text-[8px] text-amber-200/90">
                          {warnings.map((warning, warningIndex) => (
                            <li
                              key={`${warning}-${warningIndex}`}
                              className="break-all"
                            >
                              {warning}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant={active ? 'secondary' : 'outline'}
                      className="h-6 px-2 text-[9px]"
                      onClick={() => {
                        onSelectScene(scene.id);
                        onOpenChange(false);
                      }}
                    >
                      {active ? 'Editing' : 'Edit scene'}
                    </Button>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        title="Move scene earlier"
                        aria-label={`Move ${scene.name} earlier`}
                        disabled={index === 0}
                        onClick={() => onMoveScene(scene.id, 'up')}
                      >
                        <ArrowUpIcon className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        title="Move scene later"
                        aria-label={`Move ${scene.name} later`}
                        disabled={index === scenes.length - 1}
                        onClick={() => onMoveScene(scene.id, 'down')}
                      >
                        <ArrowDownIcon className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        title="Scene settings"
                        aria-label={`${scene.name} settings`}
                        onClick={() => {
                          onOpenChange(false);
                          onOpenSceneSettings(scene.id);
                        }}
                      >
                        <Settings2Icon className="size-3" />
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => {
              onOpenChange(false);
              onAddScene();
            }}
          >
            <PlusIcon className="size-3" />
            Add scene
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
