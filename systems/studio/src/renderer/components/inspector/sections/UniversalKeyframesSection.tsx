/**
 * components/studio/inspector/sections/UniversalKeyframesSection.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Inspector UI for universal, property-addressed keyframes
 * (`StudioKeyframe` on `clip.payload.keyframes`).
 *
 * Lists every animatable channel of the selected clip — transform, speed and
 * each attached effect's intensity — and delegates each one to
 * `KeyframePropertyEditor`, so the add/edit/clear/easing behavior is identical
 * across track types and effect keyframes no longer need a second editor.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useState } from 'react';
import { timelineStore } from '../../../hooks/use-timeline-store';
import { clipKeyframePropertyDefs } from '../../../../lib/timeline/keyframes-ui';
import type { TimelineClip, TimelineTrack } from '../../../../lib/types';
import { StudioPanelSection } from '../components';
import { KeyframePropertyEditor } from './KeyframePropertyEditor';

export function UniversalKeyframesSection({
  track,
  clip,
  open,
  onOpenChange,
}: {
  track: TimelineTrack;
  clip: TimelineClip;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // `useTimelineState` only re-renders on structural changes, so the section
  // used to keep editing at the time of the last edit while the playhead moved.
  const [currentTimeMs, setCurrentTimeMs] = useState(
    () => timelineStore.getState().currentTimeMs,
  );
  useEffect(() => timelineStore.subscribeTime(setCurrentTimeMs), []);

  const live =
    timelineStore
      .getState()
      .tracks.find((candidate) => candidate.id === clip.trackId)
      ?.clips.find((candidate) => candidate.id === clip.id) ?? clip;

  const propertyDefs = clipKeyframePropertyDefs(track, live);
  if (propertyDefs.length === 0) return null;

  const localTimeMs = Math.max(
    0,
    Math.min(currentTimeMs - live.startMs, live.durationMs),
  );

  return (
    <StudioPanelSection
      title="Keyframes"
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="space-y-2">
        {propertyDefs.map((def) => (
          <KeyframePropertyEditor
            key={def.property}
            clip={live}
            def={def}
            localTimeMs={localTimeMs}
          />
        ))}
      </div>
    </StudioPanelSection>
  );
}
