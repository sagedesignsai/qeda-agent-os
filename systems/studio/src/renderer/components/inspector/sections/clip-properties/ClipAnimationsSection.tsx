import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLineIcon,
  ArrowLeftToLineIcon,
  ArrowRightToLineIcon,
  ArrowUpToLineIcon,
  BlendIcon,
  CircleDotIcon,
  Clock3Icon,
  CornerDownLeftIcon,
  ExpandIcon,
  KeyRoundIcon,
  MoveUpRightIcon,
  RotateCwIcon,
  SparklesIcon,
  ZapIcon,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@qeda/ui/select';
import type {
  ClipAnimation,
  StudioAnimationEasing,
  TimelineClip,
} from '../../../../../lib/studio-types';
import {
  ANIMATION_PRESETS,
  transitionTypeToPresetId,
} from '../../../../../lib/animation-presets';
import { StudioPanelSection, StudioScrubField } from '../../components';

type AnimationKey = 'enterAnimation' | 'exitAnimation';
type MotionDirection = 'enter' | 'exit';

interface ClipAnimationsSectionProps {
  clip: TimelineClip;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EASING_OPTIONS: { value: StudioAnimationEasing; label: string }[] = [
  { value: 'ease-out', label: 'Ease Out' },
  { value: 'ease-in', label: 'Ease In' },
  { value: 'ease-in-out', label: 'Ease In-Out' },
  { value: 'power2.out', label: 'Power 2 Out' },
  { value: 'power2.in', label: 'Power 2 In' },
  { value: 'power3.out', label: 'Power 3 Out' },
  { value: 'back.out', label: 'Back Out' },
  { value: 'elastic.out', label: 'Elastic Out' },
  { value: 'bounce.out', label: 'Bounce Out' },
  { value: 'expo.out', label: 'Expo Out' },
  { value: 'sine.out', label: 'Sine Out' },
  { value: 'linear', label: 'Linear' },
];

const PRESET_VISUALS: Record<
  string,
  { icon: React.ElementType; hint: string }
> = {
  'fly-in-left': { icon: ArrowLeftToLineIcon, hint: 'From left' },
  'fly-in-right': { icon: ArrowRightToLineIcon, hint: 'From right' },
  'fly-in-up': { icon: ArrowUpToLineIcon, hint: 'From top' },
  'fly-in-down': { icon: ArrowDownToLineIcon, hint: 'From bottom' },
  'zoom-in': { icon: ExpandIcon, hint: 'Grow into view' },
  fade: { icon: BlendIcon, hint: 'Fade in or out' },
  'bounce-in': { icon: CircleDotIcon, hint: 'Soft bounce' },
  'elastic-pop': { icon: SparklesIcon, hint: 'Springy pop' },
  'spin-in': { icon: RotateCwIcon, hint: 'Turn into view' },
  'drop-in': { icon: ArrowDownToLineIcon, hint: 'Drop into place' },
  'blur-reveal': { icon: SparklesIcon, hint: 'Sharpen into view' },
  'slide-scale': { icon: MoveUpRightIcon, hint: 'Slide and grow' },
  'wipe-left': { icon: CornerDownLeftIcon, hint: 'Wipe across' },
};

function formatPresetName(name: string) {
  return name.replace(/-/g, ' ');
}

export function ClipAnimationsSection({
  clip,
  onUpdateClip,
  open,
  onOpenChange,
}: ClipAnimationsSectionProps) {
  const [direction, setDirection] = useState<MotionDirection>('enter');
  const key: AnimationKey =
    direction === 'enter' ? 'enterAnimation' : 'exitAnimation';
  const animation = clip.payload?.[key] ?? null;
  const enterAnim = clip.payload?.enterAnimation ?? null;
  const exitAnim = clip.payload?.exitAnimation ?? null;

  const setAnimation = (patch: Partial<ClipAnimation>) => {
    const next: ClipAnimation = {
      type: animation?.type ?? 'none',
      durationMs: animation?.durationMs ?? 300,
      ...animation,
      ...patch,
    };
    onUpdateClip(clip.id, { payload: { [key]: next } });
  };

  const setAnimationPreset = (presetId: string | null) => {
    if (!presetId) {
      onUpdateClip(clip.id, { payload: { [key]: undefined } });
      return;
    }

    const preset = ANIMATION_PRESETS[presetId];
    if (!preset) return;

    setAnimation({
      type: 'fade',
      durationMs: animation?.durationMs ?? preset.defaultDurationMs,
      easing: animation?.easing ?? preset.defaultEasing,
      presetId,
      keyframes: undefined,
    });
  };

  const currentPreset =
    animation?.presetId ??
    (animation ? transitionTypeToPresetId(animation.type) : null);
  const visiblePhaseMs = useMemo(
    () =>
      Math.max(
        0,
        clip.durationMs -
          (enterAnim?.durationMs ?? 0) -
          (exitAnim?.durationMs ?? 0),
      ),
    [clip.durationMs, enterAnim?.durationMs, exitAnim?.durationMs],
  );
  const keyframeCount = animation
    ? (animation.keyframes?.length ??
      (currentPreset && ANIMATION_PRESETS[currentPreset]
        ? ANIMATION_PRESETS[currentPreset].generateKeyframes(
            direction,
            animation.durationMs,
          ).length
        : 0))
    : 0;
  const activePreset = currentPreset ? ANIMATION_PRESETS[currentPreset] : null;

  return (
    <StudioPanelSection
      title="Animations"
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="space-y-3">
        <div
          aria-label="Animation direction"
          className="grid grid-cols-2 rounded-md bg-muted/55 p-0.5"
          role="tablist"
        >
          {(['enter', 'exit'] as const).map((phase) => {
            const selected = direction === phase;
            const phaseAnimation = phase === 'enter' ? enterAnim : exitAnim;
            return (
              <button
                key={phase}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setDirection(phase)}
                className={`flex h-7 items-center justify-center gap-1.5 rounded text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selected
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <ZapIcon
                  className={`h-3 w-3 ${phase === 'enter' ? 'text-sky-400' : 'text-orange-400'}`}
                />
                {phase === 'enter' ? 'Enter' : 'Exit'}
                {phaseAnimation && (
                  <span
                    aria-label="Animation set"
                    className="h-1.5 w-1.5 rounded-full bg-primary"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            aria-pressed={currentPreset === null}
            onClick={() => setAnimationPreset(null)}
            className={`flex min-h-[54px] items-center gap-2 rounded-md border px-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              currentPreset === null
                ? 'border-primary/70 bg-primary/10'
                : 'border-border/70 bg-background/30 hover:border-muted-foreground/50 hover:bg-muted/40'
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-muted/70 text-muted-foreground">
              <span className="text-sm leading-none">—</span>
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[11px] font-medium">
                None
              </span>
              <span className="block truncate text-[9px] text-muted-foreground">
                No movement
              </span>
            </span>
          </button>
          {Object.values(ANIMATION_PRESETS).map((preset) => {
            const selected = currentPreset === preset.id;
            const visual = PRESET_VISUALS[preset.id] ?? {
              icon: SparklesIcon,
              hint: 'Motion preset',
            };
            const Icon = visual.icon;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setAnimationPreset(preset.id)}
                className={`flex min-h-[54px] items-center gap-2 rounded-md border px-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selected
                    ? 'border-primary/70 bg-primary/10'
                    : 'border-border/70 bg-background/30 hover:border-muted-foreground/50 hover:bg-muted/40'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded ${
                    selected
                      ? 'bg-primary/15 text-primary'
                      : 'bg-muted/70 text-muted-foreground'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-medium capitalize">
                    {formatPresetName(preset.name)}
                  </span>
                  <span className="block truncate text-[9px] text-muted-foreground">
                    {visual.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {animation && currentPreset && (
          <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 p-2">
            <div className="flex items-center justify-between">
              <div className="flex min-w-0 items-center gap-1.5">
                <Clock3Icon className="h-3 w-3 shrink-0 text-primary" />
                <span className="truncate text-[11px] font-medium capitalize">
                  {formatPresetName(activePreset?.name ?? 'Animation')}
                </span>
              </div>
              {keyframeCount > 0 && (
                <span
                  className="flex items-center gap-1 text-[9px] text-muted-foreground"
                  title={`${keyframeCount} keyframes`}
                >
                  <KeyRoundIcon className="h-3 w-3" />
                  {keyframeCount}
                </span>
              )}
            </div>
            <StudioScrubField
              label={`${direction === 'enter' ? 'Enter' : 'Exit'} duration`}
              value={animation.durationMs}
              min={100}
              max={1000}
              step={50}
              suffix="ms"
              onChange={(durationMs) => setAnimation({ durationMs })}
            />
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-[10px] text-muted-foreground">
                Easing
              </span>
              <Select
                value={animation.easing ?? 'ease-out'}
                onValueChange={(easing) =>
                  setAnimation({ easing: easing as StudioAnimationEasing })
                }
              >
                <SelectTrigger className="h-7 flex-1 text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EASING_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {(enterAnim || exitAnim) && (
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[10px]">
            <span className="text-muted-foreground">Visible hold</span>
            <span className="font-mono text-foreground">
              {(visiblePhaseMs / 1000).toFixed(1)}s
            </span>
          </div>
        )}
      </div>
    </StudioPanelSection>
  );
}
