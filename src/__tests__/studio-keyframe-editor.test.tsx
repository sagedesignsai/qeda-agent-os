/**
 * __tests__/studio-keyframe-editor.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The dedicated keyframe workspace: property rows, keyframe selection,
 * easing edits, add/delete through the timeline store.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StudioKeyframeEditor } from '../components/studio/keyframes/StudioKeyframeEditor';
import { timelineStore } from '../hooks/use-timeline-store';
import type { TimelineTrack } from '../lib/studio/types';

function buildTrack(): TimelineTrack {
  return {
    id: 'track-video',
    type: 'video',
    name: 'Video 1',
    locked: false,
    visible: true,
    clips: [
      {
        id: 'clip-1',
        trackId: 'track-video',
        itemType: 'video',
        name: 'Demo Clip',
        startMs: 1000,
        durationMs: 4000,
        sourceStartMs: 0,
        sourceDurationMs: 4000,
        color: '#334155',
        payload: {
          transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
          keyframes: [
            {
              id: 'kf-x-0',
              property: 'x',
              timeMs: 0,
              value: 0,
              easing: 'ease-out',
            },
            {
              id: 'kf-x-1',
              property: 'x',
              timeMs: 2000,
              value: 120,
              easing: 'ease-out',
            },
          ],
        },
      },
    ],
  };
}

function renderEditor() {
  return render(
    <StudioKeyframeEditor
      isPlaying={false}
      onSeek={jest.fn()}
      onTogglePlay={jest.fn()}
    />,
  );
}

function keyframes() {
  return (
    timelineStore
      .getState()
      .tracks.flatMap((track) => track.clips)
      .find((clip) => clip.id === 'clip-1')?.payload?.keyframes ?? []
  );
}

describe('StudioKeyframeEditor', () => {
  beforeEach(() => {
    timelineStore.setTracksAndDuration([buildTrack()], 5000, true, true);
    timelineStore.seek(1000, true);
    timelineStore.setSelectedClipId('clip-1');
  });

  it('lists the animatable properties of the selected clip', () => {
    renderEditor();

    expect(screen.getByText('Position X')).toBeInTheDocument();
    expect(screen.getByText('Scale')).toBeInTheDocument();
    expect(screen.getByText('Speed')).toBeInTheDocument();
    expect(screen.getByText('2 keys')).toBeInTheDocument();
  });

  it('shows the easing editor when a keyframe is selected and persists a preset', () => {
    renderEditor();

    const diamond = screen.getByRole('button', {
      name: 'Position X keyframe at 0.00s',
    });
    fireEvent.pointerDown(diamond, { clientX: 20, clientY: 20 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 20 });

    expect(screen.getByText('Segment easing')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Ease Out' }),
    ).toHaveAttribute('aria-pressed', 'true');

    const linear = screen.getByRole('button', { name: 'Linear' });
    fireEvent.click(linear);

    expect(
      keyframes().find((keyframe) => keyframe.id === 'kf-x-0')?.easing,
    ).toBe('linear');
  });

  it('adds a keyframe at the playhead from the property row', () => {
    renderEditor();

    act(() => {
      timelineStore.seek(3000, true);
    });

    expect(keyframes()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Add Position X keyframe' }));

    // Clip-local time 2000ms already has a key, so the click selects it
    // instead of duplicating; move to a fresh time to add a third.
    act(() => {
      timelineStore.seek(1500, true);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Position X keyframe' }));

    expect(keyframes()).toHaveLength(3);
    expect(
      keyframes().some(
        (keyframe) => keyframe.property === 'x' && keyframe.timeMs === 500,
      ),
    ).toBe(true);
  });

  it('deletes the selected keyframe', () => {
    renderEditor();

    const diamond = screen.getByRole('button', {
      name: 'Position X keyframe at 2.00s',
    });
    fireEvent.pointerDown(diamond, { clientX: 80, clientY: 20 });
    fireEvent.pointerUp(window, { clientX: 80, clientY: 20 });

    fireEvent.click(screen.getByRole('button', { name: 'Delete keyframe' }));

    expect(keyframes()).toHaveLength(1);
    expect(keyframes()[0].id).toBe('kf-x-0');
  });

  it('explains the view when no clip is selected', () => {
    timelineStore.setSelectedClipId(null);
    renderEditor();

    expect(
      screen.getByText('Select a clip to edit its keyframes'),
    ).toBeInTheDocument();
  });
});
