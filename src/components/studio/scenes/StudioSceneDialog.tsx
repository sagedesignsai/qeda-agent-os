/**
 * components/studio/scenes/StudioSceneDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Create, rename or configure a scene. Creation offers the small set of starter
 * templates; settings mode edits the scene name, hold duration and the incoming
 * story transition authored on the master sequence.
 */

import { useEffect, useState } from 'react';
import {
  Columns2Icon,
  FilePlus2Icon,
  MonitorPlayIcon,
  SparklesIcon,
  TypeIcon,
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
import { Input } from '@/components/ui/input';
import {
  STUDIO_SCENE_TEMPLATES,
  type StudioSceneTemplateId,
} from '@/lib/studio/scenes';
import type {
  StudioSequenceTransition,
  StudioSequenceTransitionType,
} from '@/lib/studio/types';
import { cn } from '@/lib/utils';

export type StudioSceneDialogMode = 'add' | 'rename' | 'settings';

export interface StudioSceneDialogSettings {
  durationMs: number;
  transition: StudioSequenceTransition;
}

export interface StudioSceneDialogProps {
  open: boolean;
  mode: StudioSceneDialogMode;
  initialName?: string;
  initialDurationMs?: number;
  initialTransition?: StudioSequenceTransition;
  canEditTransition?: boolean;
  sceneCount: number;
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    name: string,
    templateId?: StudioSceneTemplateId,
    settings?: StudioSceneDialogSettings,
  ) => void;
}

const TEMPLATE_ICONS: Record<StudioSceneTemplateId, typeof TypeIcon> = {
  blank: FilePlus2Icon,
  intro: MonitorPlayIcon,
  outro: SparklesIcon,
  comparison: Columns2Icon,
};

const TRANSITION_OPTIONS: Array<{
  type: StudioSequenceTransitionType;
  label: string;
  hint: string;
}> = [
  { type: 'cut', label: 'Cut', hint: 'Instant scene change' },
  { type: 'crossfade', label: 'Crossfade', hint: 'Blend scenes together' },
  { type: 'dip', label: 'Dip', hint: 'Fade through a color' },
];

const CUT_TRANSITION: StudioSequenceTransition = { type: 'cut', durationMs: 0 };

export function StudioSceneDialog({
  open,
  mode,
  initialName = '',
  initialDurationMs = 5000,
  initialTransition = CUT_TRANSITION,
  canEditTransition = false,
  sceneCount,
  onOpenChange,
  onSubmit,
}: StudioSceneDialogProps) {
  const [name, setName] = useState(initialName);
  const [templateId, setTemplateId] =
    useState<StudioSceneTemplateId>('blank');
  const [durationSeconds, setDurationSeconds] = useState(
    String(Math.max(1, initialDurationMs / 1000)),
  );
  const [transitionType, setTransitionType] =
    useState<StudioSequenceTransitionType>(initialTransition.type);
  const [transitionMs, setTransitionMs] = useState(
    String(initialTransition.durationMs || 400),
  );
  const [transitionColor, setTransitionColor] = useState(
    initialTransition.color ?? '#000000',
  );

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setTemplateId('blank');
    setDurationSeconds(String(Math.max(1, initialDurationMs / 1000)));
    setTransitionType(initialTransition.type);
    setTransitionMs(String(initialTransition.durationMs || 400));
    setTransitionColor(initialTransition.color ?? '#000000');
  }, [
    open,
    initialName,
    initialDurationMs,
    initialTransition.type,
    initialTransition.durationMs,
    initialTransition.color,
  ]);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (mode === 'settings') {
      const durationMs = Math.max(
        1000,
        Math.round((Number(durationSeconds) || 0) * 1000),
      );
      const roundedTransitionMs =
        transitionType === 'cut'
          ? 0
          : Math.min(
              5000,
              Math.max(50, Math.round(Number(transitionMs) || 400)),
            );
      onSubmit(trimmed, undefined, {
        durationMs,
        transition: {
          type: transitionType,
          durationMs: roundedTransitionMs,
          ...(transitionType === 'dip'
            ? { color: transitionColor || '#000000' }
            : {}),
        },
      });
      onOpenChange(false);
      return;
    }
    onSubmit(trimmed, mode === 'add' ? templateId : undefined);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === 'add'
              ? 'Add scene'
              : mode === 'rename'
                ? 'Rename scene'
                : 'Scene settings'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'add'
              ? `Scene ${sceneCount + 1} becomes an independent timeline scope inside this project.`
              : mode === 'rename'
                ? 'The scene name appears in the story strip and scene switcher.'
                : 'Adjust this scene’s name, hold duration and incoming transition on the master story.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="studio-scene-name"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Name
            </label>
            <Input
              id="studio-scene-name"
              value={name}
              autoFocus
              maxLength={80}
              placeholder="Scene name"
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submit();
                }
              }}
            />
          </div>

          {mode === 'settings' && (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="studio-scene-duration"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Hold duration (seconds)
                </label>
                <Input
                  id="studio-scene-duration"
                  type="number"
                  min={1}
                  max={3600}
                  step={0.1}
                  value={durationSeconds}
                  onChange={(event) => setDurationSeconds(event.target.value)}
                />
                <p className="text-[10px] text-muted-foreground">
                  Scenes never become shorter than their timeline content.
                </p>
              </div>

              {canEditTransition ? (
                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Incoming transition
                  </span>
                  <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Incoming transition">
                    {TRANSITION_OPTIONS.map((option) => {
                      const active = transitionType === option.type;
                      return (
                        <button
                          key={option.type}
                          type="button"
                          aria-pressed={active}
                          title={option.hint}
                          onClick={() => setTransitionType(option.type)}
                          className={cn(
                            'rounded-md border px-2 py-1.5 text-left transition-colors',
                            active
                              ? 'border-primary/70 bg-primary/10 text-foreground'
                              : 'border-border/60 text-muted-foreground hover:border-border hover:bg-muted/30',
                          )}
                        >
                          <span className="block text-[11px] font-medium">
                            {option.label}
                          </span>
                          <span className="mt-0.5 block text-[9px] leading-tight text-muted-foreground">
                            {option.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {transitionType !== 'cut' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label
                          htmlFor="studio-scene-transition-ms"
                          className="text-[10px] font-medium text-muted-foreground"
                        >
                          Duration (ms)
                        </label>
                        <Input
                          id="studio-scene-transition-ms"
                          type="number"
                          min={50}
                          max={5000}
                          step={50}
                          value={transitionMs}
                          onChange={(event) =>
                            setTransitionMs(event.target.value)
                          }
                        />
                      </div>
                      {transitionType === 'dip' && (
                        <div className="space-y-1">
                          <label
                            htmlFor="studio-scene-transition-color"
                            className="text-[10px] font-medium text-muted-foreground"
                          >
                            Dip color
                          </label>
                          <div className="flex h-8 items-center gap-1.5 rounded-md border border-input px-2">
                            <input
                              id="studio-scene-transition-color"
                              type="color"
                              value={transitionColor}
                              onChange={(event) =>
                                setTransitionColor(event.target.value)
                              }
                              className="size-5 cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span className="font-mono text-[10px] uppercase text-muted-foreground">
                              {transitionColor}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded-md border border-border/50 bg-muted/20 px-2 py-1.5 text-[10px] text-muted-foreground">
                  The first scene has no incoming transition. Reorder the story
                  to give this scene an incoming transition.
                </p>
              )}
            </>
          )}

          {mode === 'add' && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                Start from
              </span>
              <div className="grid grid-cols-2 gap-2">
                {STUDIO_SCENE_TEMPLATES.map((template) => {
                  const Icon = TEMPLATE_ICONS[template.id];
                  const active = templateId === template.id;
                  return (
                    <button
                      key={template.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTemplateId(template.id)}
                      className={cn(
                        'flex min-h-20 flex-col items-start gap-1 rounded-md border p-2.5 text-left transition-colors',
                        active
                          ? 'border-primary/70 bg-primary/10'
                          : 'border-border/60 hover:border-border hover:bg-muted/30',
                      )}
                    >
                      <Icon
                        className={cn(
                          'size-4',
                          active ? 'text-primary' : 'text-muted-foreground',
                        )}
                      />
                      <span className="text-xs font-medium">
                        {template.title}
                      </span>
                      <span className="text-[10px] leading-tight text-muted-foreground">
                        {template.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim()}>
            {mode === 'add'
              ? 'Add scene'
              : mode === 'rename'
                ? 'Rename'
                : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
