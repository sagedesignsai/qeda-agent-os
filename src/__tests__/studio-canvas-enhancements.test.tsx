/**
 * __tests__/studio-canvas-enhancements.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Tests for Studio Canvas dynamic aspect ratios, background styling,
 * 60fps blank playback clock, and timeline keyboard navigation shortcuts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { render, screen, act } from '@testing-library/react';
import { StudioCanvas } from '../components/studio/StudioCanvas';
import { TimelineCanvasViewport } from '../components/studio/timeline/TimelineCanvasViewport';
import { timelineStore } from '../hooks/use-timeline-store';
import { DEFAULT_STUDIO_STYLING } from '../lib/studio-types';

describe('Studio Canvas Enhancements', () => {
  beforeEach(() => {
    timelineStore.setSelectedClipId(null);
    timelineStore.setTracksAndDuration(
      [
        {
          id: 'test-track-1',
          name: 'Video Track',
          type: 'video',
          muted: false,
          locked: false,
          visible: true,
          clips: [
            {
              id: 'clip-1',
              trackId: 'test-track-1',
              name: 'Demo Clip',
              startMs: 0,
              durationMs: 10000,
              sourceStartMs: 0,
              sourceDurationMs: 10000,
              color: '#6366f1',
            },
          ],
        },
      ],
      10000,
    );
    timelineStore.seek(5000, true);
    timelineStore.setPlaying(false);
  });

  describe('Dynamic Canvas Aspect Ratio', () => {
    it('configures 16:9 canvas with 1920x1080 bitmap dimensions', () => {
      render(
        <StudioCanvas
          videoUrl={null}
          styling={{ ...DEFAULT_STUDIO_STYLING, aspectRatio: '16:9' }}
          zooms={[]}
          captions={[]}
          isPlaying={false}
        />,
      );

      const canvas = document.querySelector('canvas');
      expect(canvas).toBeInTheDocument();
      expect(canvas).toHaveAttribute('width', '1920');
      expect(canvas).toHaveAttribute('height', '1080');
    });

    it('configures 9:16 vertical canvas with 1080x1920 bitmap dimensions', () => {
      render(
        <StudioCanvas
          videoUrl={null}
          styling={{ ...DEFAULT_STUDIO_STYLING, aspectRatio: '9:16' }}
          zooms={[]}
          captions={[]}
          isPlaying={false}
        />,
      );

      const canvas = document.querySelector('canvas');
      expect(canvas).toBeInTheDocument();
      expect(canvas).toHaveAttribute('width', '1080');
      expect(canvas).toHaveAttribute('height', '1920');
    });

    it('configures 1:1 square canvas with 1080x1080 bitmap dimensions', () => {
      render(
        <StudioCanvas
          videoUrl={null}
          styling={{ ...DEFAULT_STUDIO_STYLING, aspectRatio: '1:1' }}
          zooms={[]}
          captions={[]}
          isPlaying={false}
        />,
      );

      const canvas = document.querySelector('canvas');
      expect(canvas).toBeInTheDocument();
      expect(canvas).toHaveAttribute('width', '1080');
      expect(canvas).toHaveAttribute('height', '1080');
    });

    it('configures 4:3 canvas with 1440x1080 bitmap dimensions', () => {
      render(
        <StudioCanvas
          videoUrl={null}
          styling={{ ...DEFAULT_STUDIO_STYLING, aspectRatio: '4:3' }}
          zooms={[]}
          captions={[]}
          isPlaying={false}
        />,
      );

      const canvas = document.querySelector('canvas');
      expect(canvas).toBeInTheDocument();
      expect(canvas).toHaveAttribute('width', '1440');
      expect(canvas).toHaveAttribute('height', '1080');
    });

    it('selects active text and shows its transform gizmo', () => {
      const tracks = [
        {
          id: 'track-captions',
          name: 'Captions',
          type: 'captions' as const,
          muted: false,
          locked: false,
          visible: true,
          clips: [
            {
              id: 'text-clip-1',
              trackId: 'track-captions',
              itemType: 'text' as const,
              name: 'Canvas title',
              startMs: 0,
              durationMs: 10000,
              sourceStartMs: 0,
              sourceDurationMs: 10000,
              payload: {
                text: 'Canvas title',
                textStyle: { fontSize: 64, color: '#ffffff' },
              },
            },
          ],
        },
      ];
      timelineStore.setTracksAndDuration(tracks, 10000);
      timelineStore.seek(5000, true);

      const measureText = jest.fn(() => ({ width: 240 }));
      const getContextSpy = jest
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockImplementation(
          () => ({ measureText }) as unknown as CanvasRenderingContext2D,
        );

      const { container } = render(
        <StudioCanvas
          videoUrl={null}
          styling={DEFAULT_STUDIO_STYLING}
          zooms={[]}
          captions={[]}
          isPlaying={false}
          tracks={tracks}
        />,
      );
      const canvas = container.querySelector('canvas');
      expect(canvas).toBeInTheDocument();
      if (!canvas) return;
      jest.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1080,
        width: 1920,
        height: 1080,
        toJSON: () => ({}),
      });
      act(() => {
        canvas.dispatchEvent(
          new MouseEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 960,
            clientY: 540,
          }),
        );
      });
      expect(timelineStore.getState().selectedClipId).toBe('text-clip-1');
      expect(
        container.querySelector('[data-stage-overlay]'),
      ).toBeInTheDocument();
      const moveHandle = container.querySelector('[data-gizmo-handle="move"]');
      expect(moveHandle).toBeInTheDocument();
      if (!moveHandle) return;
      Object.defineProperty(moveHandle, 'setPointerCapture', {
        value: jest.fn(),
      });
      const pointerEvent = (type: string, clientX: number, clientY: number) => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
        });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        return event;
      };
      act(() => {
        moveHandle.dispatchEvent(pointerEvent('pointerdown', 960, 540));
        moveHandle.dispatchEvent(pointerEvent('pointermove', 1000, 560));
        moveHandle.dispatchEvent(pointerEvent('pointerup', 1000, 560));
      });
      getContextSpy.mockRestore();

      expect(
        timelineStore.findClip('text-clip-1')?.clip.payload?.transform,
      ).toEqual({
        position: { x: 40, y: 20 },
        scale: { x: 1, y: 1 },
        rotation: 0,
        anchorPoint: { x: 0.5, y: 0.5 },
      });
    });

    it('renders blank canvas message when no video is loaded', () => {
      render(
        <StudioCanvas
          videoUrl={null}
          styling={DEFAULT_STUDIO_STYLING}
          zooms={[]}
          captions={[]}
          isPlaying={false}
        />,
      );

      expect(screen.getByText('Empty Canvas')).toBeInTheDocument();
    });
  });

  describe('Blank Playback Clock', () => {
    it('advances playback clock via requestAnimationFrame when playing without videoUrl', () => {
      jest.useFakeTimers();
      timelineStore.seek(1000);
      const onTimeUpdate = jest.fn();

      render(
        <StudioCanvas
          videoUrl={null}
          styling={DEFAULT_STUDIO_STYLING}
          zooms={[]}
          captions={[]}
          durationMs={5000}
          isPlaying={true}
          onTimeUpdate={onTimeUpdate}
        />,
      );

      act(() => {
        jest.advanceTimersByTime(100);
      });

      expect(onTimeUpdate).toHaveBeenCalled();
      jest.useRealTimers();
    });
  });

  describe('Timeline repaint strategy', () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    let contexts: WeakMap<
      HTMLCanvasElement,
      { ctx: CanvasRenderingContext2D; calls: { drawImage: number; fillRect: number } }
    >;

    function fakeContext() {
      const gradient = { addColorStop: jest.fn() };
      const calls = { drawImage: 0, fillRect: 0 };
      const target: Record<string, unknown> = {};
      const ctx = new Proxy(target, {
        get(obj, prop) {
          if (typeof prop !== 'string') return undefined;
          if (prop in obj) return obj[prop];
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
            return () => gradient;
          }
          if (prop === 'measureText') return () => ({ width: 10 });
          if (prop === 'drawImage') {
            return () => {
              calls.drawImage += 1;
            };
          }
          if (prop === 'fillRect') {
            return () => {
              calls.fillRect += 1;
            };
          }
          const fn = jest.fn();
          obj[prop] = fn;
          return fn;
        },
        set(obj, prop, value) {
          if (typeof prop === 'string') obj[prop] = value;
          return true;
        },
      });
      return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
    }

    beforeEach(() => {
      contexts = new WeakMap();
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
      ) {
        let entry = contexts.get(this);
        if (!entry) {
          entry = fakeContext();
          contexts.set(this, entry);
        }
        return entry.ctx;
      } as unknown as typeof HTMLCanvasElement.prototype.getContext;
    });

    afterEach(() => {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    });

    it('repaints only the playhead overlay when the playhead moves', () => {
      render(<TimelineCanvasViewport videoUrl={null} />);

      const canvas = document.querySelector('canvas') as HTMLCanvasElement;
      const entry = contexts.get(canvas);
      expect(entry).toBeDefined();
      // Mounting paints the full frame and snapshots it.
      expect(entry!.calls.fillRect).toBeGreaterThan(0);
      entry!.calls.drawImage = 0;
      entry!.calls.fillRect = 0;

      act(() => {
        timelineStore.seek(6000, true);
      });

      // A scrub blits the cached frame and redraws the playhead; it must not
      // rebuild the ruler, rows, clips, waveforms or thumbnails.
      expect(entry!.calls.drawImage).toBe(1);
      expect(entry!.calls.fillRect).toBe(0);
    });
  });

  describe('Timeline Keyboard Shortcuts', () => {
    it('nudges playhead backward by 50ms on ArrowLeft and 1000ms with Shift', () => {
      render(<TimelineCanvasViewport videoUrl={null} />);

      timelineStore.seek(3000, true);

      // ArrowLeft (50ms)
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'ArrowLeft' }),
        );
      });
      expect(timelineStore.getState().currentTimeMs).toBe(2950);

      // Shift+ArrowLeft (1000ms)
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'ArrowLeft', shiftKey: true }),
        );
      });
      expect(timelineStore.getState().currentTimeMs).toBe(1950);
    });

    it('nudges playhead forward by 50ms on ArrowRight and 1000ms with Shift', () => {
      render(<TimelineCanvasViewport videoUrl={null} />);

      timelineStore.seek(3000, true);

      // ArrowRight (50ms)
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'ArrowRight' }),
        );
      });
      expect(timelineStore.getState().currentTimeMs).toBe(3050);

      // Shift+ArrowRight (1000ms)
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'ArrowRight', shiftKey: true }),
        );
      });
      expect(timelineStore.getState().currentTimeMs).toBe(4050);
    });

    it('jumps to beginning on Home and end of timeline on End', () => {
      render(<TimelineCanvasViewport videoUrl={null} />);

      timelineStore.seek(4000, true);

      // Home
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Home' }));
      });
      expect(timelineStore.getState().currentTimeMs).toBe(0);

      // End
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'End' }));
      });
      expect(timelineStore.getState().currentTimeMs).toBe(10000);
    });

    it('shuttles back 1000ms on KeyJ', () => {
      render(<TimelineCanvasViewport videoUrl={null} />);

      timelineStore.seek(4500, true);

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' }));
      });
      expect(timelineStore.getState().currentTimeMs).toBe(3500);
    });

    it('handles KeyK and KeyL play/pause toggles', () => {
      const onTogglePlay = jest.fn();
      render(
        <TimelineCanvasViewport videoUrl={null} onTogglePlay={onTogglePlay} />,
      );

      // When paused, KeyL starts playback
      act(() => {
        timelineStore.setPlaying(false);
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }));
      });
      expect(onTogglePlay).toHaveBeenCalledTimes(1);

      // When playing, KeyK pauses playback
      act(() => {
        timelineStore.setPlaying(true);
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK' }));
      });
      expect(onTogglePlay).toHaveBeenCalledTimes(2);
    });

    it('triggers timeline undo and redo via Meta+Z and Meta+Shift+Z shortcuts', () => {
      render(<TimelineCanvasViewport videoUrl={null} />);

      // Select clip-1 and delete it
      act(() => {
        timelineStore.setSelectedClipId('clip-1');
        timelineStore.deleteSelectedClip();
      });

      const trackAfterDelete = timelineStore.getState().tracks.find((t) => t.id === 'test-track-1');
      expect(trackAfterDelete?.clips.length).toBe(0);
      expect(timelineStore.canUndo()).toBe(true);

      // Meta+Z -> undo deletion
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true }),
        );
      });

      const trackAfterUndo = timelineStore.getState().tracks.find((t) => t.id === 'test-track-1');
      expect(trackAfterUndo?.clips.length).toBe(1);
      expect(trackAfterUndo?.clips[0].id).toBe('clip-1');
      expect(timelineStore.canRedo()).toBe(true);

      // Meta+Shift+Z -> redo deletion
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true }),
        );
      });

      const trackAfterRedo = timelineStore.getState().tracks.find((t) => t.id === 'test-track-1');
      expect(trackAfterRedo?.clips.length).toBe(0);
    });
  });

  describe('Timeline Undo / Redo & Track Sync Engine', () => {
    it('manages undo/redo history stack on clip operations and notifies listeners', () => {
      const trackListener = jest.fn();
      const unsubscribe = timelineStore.subscribeTracks(trackListener);

      expect(timelineStore.canUndo()).toBe(false);
      expect(timelineStore.canRedo()).toBe(false);

      // Split clip at 5000ms (trackId, clipId, splitTimeMs)
      act(() => {
        timelineStore.splitClipAt('test-track-1', 'clip-1', 5000);
      });

      const tracksAfterSplit = timelineStore.getState().tracks[0].clips;
      expect(tracksAfterSplit.length).toBe(2);
      expect(timelineStore.canUndo()).toBe(true);
      expect(trackListener).toHaveBeenCalled();

      // Undo split
      act(() => {
        timelineStore.undo();
      });

      const tracksAfterUndo = timelineStore.getState().tracks[0].clips;
      expect(tracksAfterUndo.length).toBe(1);
      expect(timelineStore.canRedo()).toBe(true);

      // Redo split
      act(() => {
        timelineStore.redo();
      });

      const tracksAfterRedo = timelineStore.getState().tracks[0].clips;
      expect(tracksAfterRedo.length).toBe(2);

      unsubscribe();
    });
  });
});
