/**
 * components/studio/inspector/sections/KeyframePropertyEditor.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * One animatable property's keyframes, shared by every inspector surface.
 *
 * Previously the inspector had two unrelated editors: `UniversalKeyframesSection`
 * for transform/speed and `EffectKeyframeEditorSection` for effects, with
 * different id generation, add semantics and no easing control. This component
 * owns the single behavior for both:
 *
 *   - the value field edits the keyframe at the playhead when the property is
 *     keyframed (it used to write the static base value, which the evaluator
 *     then ignored), and the base value otherwise,
 *   - Add is disabled when the playhead already has a key, and adding at a
 *     keyed time updates that key,
 *   - Clear removes every key of the property in one undo step,
 *   - every key exposes its easing curve.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { DiamondIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { timelineStore } from '@/hooks/use-timeline-store';
import { evaluateKeyframesAt } from '@/lib/studio/keyframes';
import {
  STUDIO_EASING_PRESETS,
  isCubicBezier,
} from '@/lib/studio/easing';
import {
  staticPatchForProperty,
  type ClipKeyframePropertyDef,
} from '@/lib/studio/timeline/keyframes-ui';
import type { StudioAnimationEasing, TimelineClip } from '@/lib/studio/types';
import { StudioScrubField } from '../components';

function formatTimeSeconds(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

export function KeyframePropertyEditor({
  clip,
  def,
  localTimeMs,
}: {
  clip: TimelineClip;
  def: ClipKeyframePropertyDef;
  localTimeMs: number;
}) {
  const allKeyframes = clip.payload?.keyframes ?? [];
  const keyframes = allKeyframes
    .filter((keyframe) => keyframe.property === def.property)
    .sort((a, b) => a.timeMs - b.timeMs);

  const durationMs = Math.max(0, clip.durationMs);
  const playheadMs = Math.max(0, Math.min(localTimeMs, durationMs));
  const evaluated = evaluateKeyframesAt(allKeyframes, playheadMs, def.property);
  const value = evaluated ?? def.staticValue;
  const keyAtPlayhead = keyframes.find(
    (keyframe) => Math.abs(keyframe.timeMs - playheadMs) < 1,
  );

  // Fraction properties (opacity, intensity, effect intensity) are stored 0–1
  // but displayed as percentages; the field used to label 0.5 as "0.5%".
  const displayScale = def.info.suffix === '%' ? 100 : 1;

  const easingForNewKey = (): StudioAnimationEasing =>
    [...keyframes].reverse().find((keyframe) => keyframe.timeMs < playheadMs)
      ?.easing ?? 'ease-out';

  const writeValue = (displayValue: number) => {
    const next = displayValue / displayScale;
    if (keyframes.length > 0) {
      if (keyAtPlayhead) {
        timelineStore.updateClipKeyframeValue(clip.id, keyAtPlayhead.id, next);
        return;
      }
      timelineStore.addClipKeyframe(
        clip.id,
        def.property,
        playheadMs,
        next,
        easingForNewKey(),
      );
      return;
    }
    timelineStore.updateClip(
      clip.id,
      staticPatchForProperty(clip, def.property, next),
    );
  };

  const addKeyframe = () => {
    if (keyAtPlayhead) return;
    timelineStore.addClipKeyframe(
      clip.id,
      def.property,
      playheadMs,
      value,
      easingForNewKey(),
    );
  };

  const clearKeyframes = () => {
    if (keyframes.length === 0) return;
    // One snapshot for the whole clear instead of one per key.
    timelineStore.beginUndoTransaction();
    for (const keyframe of keyframes) {
      timelineStore.removeClipKeyframe(clip.id, keyframe.id);
    }
    timelineStore.endUndoTransaction();
  };

  return (
    <div className="rounded-md border border-border/40 bg-secondary/20 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1 text-[10px] font-semibold text-foreground/70">
          <span
            aria-hidden
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: def.info.color }}
          />
          <span className="truncate">{def.info.label}</span>
          {keyframes.length > 0 && (
            <span
              className="shrink-0 rounded bg-primary/10 px-1 font-mono text-[9px] text-primary"
              title={`${keyframes.length} keyframe${keyframes.length === 1 ? '' : 's'}`}
            >
              {keyframes.length}
            </span>
          )}
        </span>
        <StudioScrubField
          label={`${def.info.label} value`}
          value={Math.round(value * displayScale * 1000) / 1000}
          min={def.info.min * displayScale}
          max={def.info.max * displayScale}
          step={def.info.step * displayScale}
          suffix={def.info.suffix}
          className="h-6 flex-1"
          onChange={writeValue}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 text-[10px]"
          disabled={Boolean(keyAtPlayhead)}
          title={
            keyAtPlayhead
              ? 'Already keyed at the playhead'
              : 'Add a keyframe at the playhead'
          }
          onClick={addKeyframe}
        >
          <PlusIcon className="mr-0.5 size-2.5" />
          {keyAtPlayhead ? 'Keyed' : 'Add'}
        </Button>
        {keyframes.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 text-[10px] text-muted-foreground hover:text-rose-400"
            title="Remove every keyframe of this property (one undo step)"
            onClick={clearKeyframes}
          >
            Clear
          </Button>
        )}
      </div>

      {keyframes.length > 0 && (
        <p className="mt-1 flex items-center gap-1 text-[9px] leading-tight text-muted-foreground">
          <DiamondIcon className="size-2.5 shrink-0 text-primary" />
          Editing this value writes{' '}
          {keyAtPlayhead ? 'the keyframe at the playhead' : 'a new keyframe'}.
        </p>
      )}

      {keyframes.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {keyframes.map((keyframe) => (
            <div key={keyframe.id} className="flex items-center gap-1.5">
              <Input
                type="number"
                min={0}
                max={durationMs}
                step={0.001}
                value={formatTimeSeconds(keyframe.timeMs / 1000)}
                aria-label={`${def.info.label} keyframe time`}
                className="h-6 w-14 px-1 font-mono text-[10px]"
                onChange={(event) => {
                  const parsed = Number(event.target.value);
                  if (Number.isFinite(parsed)) {
                    timelineStore.updateClipKeyframeTime(
                      clip.id,
                      keyframe.id,
                      Math.max(0, Math.min(parsed * 1000, durationMs)),
                    );
                  }
                }}
              />
              <span className="shrink-0 text-[9px] text-muted-foreground">s</span>
              <StudioScrubField
                label={`${def.info.label} keyframe value`}
                value={Math.round(keyframe.value * displayScale * 1000) / 1000}
                min={def.info.min * displayScale}
                max={def.info.max * displayScale}
                step={def.info.step * displayScale}
                suffix={def.info.suffix}
                className="h-6 flex-1"
                onChange={(next) =>
                  timelineStore.updateClipKeyframeValue(
                    clip.id,
                    keyframe.id,
                    next / displayScale,
                  )
                }
              />
              <Select
                value={keyframe.easing}
                onValueChange={(next) =>
                  timelineStore.updateClipKeyframeEasing(
                    clip.id,
                    keyframe.id,
                    next as StudioAnimationEasing,
                  )
                }
              >
                <SelectTrigger
                  aria-label={`${def.info.label} keyframe easing`}
                  className="h-6 w-[92px] px-1.5 text-[10px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STUDIO_EASING_PRESETS.map((preset) => (
                    <SelectItem
                      key={preset.id}
                      value={preset.value}
                      className="text-[11px]"
                    >
                      {preset.label}
                    </SelectItem>
                  ))}
                  {isCubicBezier(keyframe.easing) && (
                    <SelectItem
                      value={keyframe.easing}
                      className="text-[11px]"
                    >
                      Custom curve
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0 text-muted-foreground hover:text-rose-400"
                aria-label={`Remove ${def.info.label} keyframe`}
                onClick={() =>
                  timelineStore.removeClipKeyframe(clip.id, keyframe.id)
                }
              >
                <Trash2Icon className="size-3" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
