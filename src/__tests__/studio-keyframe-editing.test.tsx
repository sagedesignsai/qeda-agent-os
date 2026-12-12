/**
 * __tests__/studio-keyframe-editing.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Keyframe editing gaps: trim/split re-basing, keyed value fields, single-step
 * clears, lane packing and effect-aware marker colors.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { sliceKeyframes } from '@/lib/studio/keyframes';
import { timelineStore } from '@/hooks/use-timeline-store';
import {
  clipKeyframePropertyDefs,
  getEffectKeyframeColor,
  keyframeRowOffsets,
} from '@/lib/studio/timeline/keyframes-ui';
import { getStudioEffectDefinition } from '@/lib/studio/effects/catalog';
import { UniversalKeyframesSection } from '@/components/studio/inspector/sections/UniversalKeyframesSection';
import type {
  ClipEffect,
  StudioKeyframe,
  TimelineClip,
  TimelineTrack,
} from '@/lib/studio/types';

function kf(
  id: string,
  timeMs: number,
  value: number,
  property = 'x',
): StudioKeyframe {
  return { id, property, timeMs, value, easing: 'linear' };
}

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: 'clip-1',
    trackId: 'track-1',
    name: 'Clip 1',
    startMs: 0,
    durationMs: 3000,
    sourceStartMs: 0,
    sourceDurationMs: 3000,
    ...overrides,
  };
}

function makeTrack(clips: TimelineClip[] = [makeClip()]): TimelineTrack {
  return {
    id: 'track-1',
    type: 'video',
    name: 'Video 1',
    locked: false,
    visible: true,
    clips,
  };
}

function clipFromStore(): TimelineClip {
  return timelineStore
    .getState()
    .tracks.flatMap((track) => track.clips)
    .find((clip) => clip.id === 'clip-1') as TimelineClip;
}

function keyframesOfClip(): StudioKeyframe[] {
  return clipFromStore().payload?.keyframes ?? [];
}

describe('sliceKeyframes', () => {
  const curved = [kf('a', 0, 0), kf('b', 1000, 100), kf('c', 2000, 200)];

  it('re-bases keys and preserves the value at a start cut', () => {
    const sliced = sliceKeyframes(curved, 1000, 3000);
    const times = sliced.map((keyframe) => keyframe.timeMs).sort((a, b) => a - b);
    expect(times).toEqual([0, 1000]);
    expect(sliced.find((keyframe) => keyframe.timeMs === 0)?.value).toBe(100);
  });

  it('cuts trailing keys but keeps the curve value at the end boundary', () => {
    const sliced = sliceKeyframes(curved, 0, 1500);
    const times = sliced.map((keyframe) => keyframe.timeMs).sort((a, b) => a - b);
    expect(times).toEqual([0, 1000, 1500]);
    const boundary = sliced.find((keyframe) => keyframe.timeMs === 1500);
    expect(boundary?.value).toBe(150);
  });

  it('keeps the held value when every original key is before the range', () => {
    const sliced = sliceKeyframes([kf('a', 0, 0), kf('b', 500, 100)], 1000, 2000);
    // Evaluation holds the last key's value after it, so the trimmed clip must
    // keep that value instead of silently falling back to the static one.
    expect(sliced).toHaveLength(1);
    expect(sliced[0]).toMatchObject({ timeMs: 0, value: 100 });
  });
});

describe('timeline store keyframe re-basing', () => {
  beforeEach(() => {
    timelineStore.setTracksAndDuration(
      [makeTrack([makeClip({ payload: { keyframes: [kf('a', 0, 0), kf('b', 1000, 100), kf('c', 2000, 200)] } })])],
      5000,
      true,
      true,
    );
    timelineStore.seek(0, true);
  });

  it('moves keyframes when a clip is trimmed from the start', () => {
    timelineStore.trimClip('track-1', 'clip-1', 'start', 1000);

    const clip = clipFromStore();
    expect(clip.startMs).toBe(1000);
    const keyframes = keyframesOfClip();
    expect(keyframes.map((keyframe) => keyframe.timeMs).sort((a, b) => a - b)).toEqual([
      0, 1000,
    ]);
    expect(keyframes.find((keyframe) => keyframe.timeMs === 0)?.value).toBe(100);
  });

  it('partitions keyframes across a split instead of duplicating them', () => {
    timelineStore.splitClipAt('track-1', 'clip-1', 1000);

    const clips = timelineStore.getState().tracks[0].clips;
    expect(clips).toHaveLength(2);

    const firstKeys = clips[0].payload?.keyframes ?? [];
    const secondKeys = clips[1].payload?.keyframes ?? [];
    expect(firstKeys.map((keyframe) => keyframe.timeMs).sort((a, b) => a - b)).toEqual([
      0, 1000,
    ]);
    expect(secondKeys.map((keyframe) => keyframe.timeMs).sort((a, b) => a - b)).toEqual([
      0, 1000,
    ]);
    // The second half starts where the first ended, so its first key holds the
    // value at the cut rather than restarting at the clip's original first key.
    expect(secondKeys.find((keyframe) => keyframe.timeMs === 0)?.value).toBe(100);
    expect(secondKeys.find((keyframe) => keyframe.timeMs === 1000)?.value).toBe(200);
  });

  it('updates instead of duplicating when adding at an existing key time', () => {
    timelineStore.addClipKeyframe('clip-1', 'x', 1000, 175, 'linear');

    const keys = keyframesOfClip().filter(
      (keyframe) => keyframe.property === 'x' && keyframe.timeMs === 1000,
    );
    expect(keys).toHaveLength(1);
    expect(keys[0].value).toBe(175);
  });
});

describe('keyframe lane packing and effect markers', () => {
  it('gives every keyed property its own lane offset', () => {
    const clip = makeClip({
      payload: {
        keyframes: [kf('a', 0, 0, 'x'), kf('b', 100, 0, 'y'), kf('c', 200, 1, 'opacity')],
      },
    });
    const offsets = keyframeRowOffsets(makeTrack([clip]), clip);
    expect(offsets.size).toBe(3);
    expect(new Set(offsets.values()).size).toBe(3);
  });

  it('colors effect markers from the effect catalog instead of one shared indigo', () => {
    const effect: ClipEffect = {
      id: 'effect-1',
      type: 'neon-glow',
      intensity: 0.6,
      params: {},
      stackOrder: 0,
    };
    const clip = makeClip({ payload: { effects: [effect] } });
    const accent = getStudioEffectDefinition('neon-glow')?.accent;
    expect(accent).toBeTruthy();
    expect(getEffectKeyframeColor(clip, 'effect:effect-1:intensity')).toBe(accent);
  });

  it('shows only the keyframe channels that apply to an effects-track clip', () => {
    const regularEffect = makeClip({
      itemType: 'effect',
      payload: { effectType: 'spotlight' },
    });
    const zoomEffect = makeClip({
      itemType: 'effect',
      payload: { effectType: 'zoom' },
    });
    const track = { type: 'effects' as const };

    expect(
      clipKeyframePropertyDefs(track, regularEffect).map((def) => def.property),
    ).toEqual(['intensity']);
    expect(
      clipKeyframePropertyDefs(track, zoomEffect).map((def) => def.property),
    ).toEqual(['zoomScale', 'zoomTargetX', 'zoomTargetY']);
  });
});

describe('UniversalKeyframesSection', () => {
  function renderSection() {
    const track = timelineStore.getState().tracks[0];
    const clip = clipFromStore();
    return render(
      <UniversalKeyframesSection
        track={track}
        clip={clip}
        open
        onOpenChange={() => {}}
      />,
    );
  }

  beforeEach(() => {
    timelineStore.setTracksAndDuration(
      [
        makeTrack([
          makeClip({
            payload: {
              transform: { position: { x: 0, y: 0 } },
              opacity: 1,
              keyframes: [kf('a', 0, 0), kf('b', 1000, 100)],
            },
          }),
        ]),
      ],
      5000,
      true,
      true,
    );
    timelineStore.seek(1000, true);
  });

  it('writes the keyframe at the playhead instead of the ignored static value', () => {
    renderSection();

    const valueField = screen.getByLabelText('Position X value');
    fireEvent.change(valueField, { target: { value: '250' } });
    fireEvent.blur(valueField);

    const atPlayhead = keyframesOfClip().find(
      (keyframe) => keyframe.property === 'x' && keyframe.timeMs === 1000,
    );
    expect(atPlayhead?.value).toBe(250);
    // The base transform must not be rewritten while a curve is driving it.
    expect(clipFromStore().payload?.transform?.position?.x).toBe(0);
  });

  it('adds a keyframe at an unkeyed playhead time when the value changes', () => {
    renderSection();
    act(() => {
      timelineStore.seek(500, true);
    });

    const valueField = screen.getByLabelText('Position X value');
    fireEvent.change(valueField, { target: { value: '42' } });
    fireEvent.blur(valueField);

    expect(
      keyframesOfClip().some(
        (keyframe) => keyframe.property === 'x' && keyframe.timeMs === 500 && keyframe.value === 42,
      ),
    ).toBe(true);
  });

  it('shows percentages for fraction properties', () => {
    renderSection();
    const opacityField = screen.getByLabelText('Opacity value');
    expect(opacityField).toHaveValue('100');
  });

  it('disables Add at a keyed time and clears all keys in one undo step', () => {
    renderSection();

    // Position X is keyed at the playhead (1000ms), so Add is disabled there.
    expect(screen.getByRole('button', { name: /Keyed/ })).toBeDisabled();
    // Non-keyed properties stay addable.
    expect(
      screen.getAllByRole('button', { name: /^Add$/ }).some(
        (button) => !(button as HTMLButtonElement).disabled,
      ),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(keyframesOfClip()).toHaveLength(0);

    act(() => {
      timelineStore.undo();
    });
    expect(keyframesOfClip()).toHaveLength(2);
  });
});
