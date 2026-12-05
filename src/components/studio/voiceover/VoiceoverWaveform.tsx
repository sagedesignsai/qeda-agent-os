/**
 * components/studio/voiceover/VoiceoverWaveform.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Canvas waveform used by both the take rows and the section timeline.
 *
 * It draws the real decoded peaks passed in by `useAudioPeaks`, colours the
 * played portion separately, and (when `onSeek` is provided) behaves as a
 * keyboard-accessible seek slider. Loading renders a neutral pulsing line, not
 * a fabricated waveform.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from 'cn';

export interface VoiceoverWaveformProps {
  peaks: Float32Array | null;
  /** 0..1 within the visible slice. */
  progress?: number;
  loading?: boolean;
  className?: string;
  height?: number;
  variant?: 'row' | 'timeline';
  /** Slice of the underlying peaks to draw, 0..1. Defaults to the whole file. */
  sliceStart?: number;
  sliceEnd?: number;
  onSeek?: (ratio: number) => void;
  ariaLabel?: string;
}

const ROW_UNPLAYED = 'rgba(125, 211, 252, 0.34)';
const ROW_PLAYED = '#7dd3fc';
const TIMELINE_UNPLAYED = 'rgba(96, 165, 250, 0.58)';
const TIMELINE_PLAYED = '#bfdbfe';
const BASELINE = 'rgba(148, 163, 184, 0.28)';

export function VoiceoverWaveform({
  peaks,
  progress = 0,
  loading = false,
  className,
  height,
  variant = 'row',
  sliceStart = 0,
  sliceEnd = 1,
  onSeek,
  ariaLabel = 'Audio waveform',
}: VoiceoverWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sizeVersion, setSizeVersion] = useState(0);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        setSizeVersion((version) => version + 1);
      });
    });
    observer.observe(node);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const cssWidth = Math.max(1, canvas.clientWidth);
    const cssHeight = height ?? Math.max(1, canvas.clientHeight);
    const dpr = window.devicePixelRatio || 1;

    if (
      canvas.width !== Math.round(cssWidth * dpr) ||
      canvas.height !== Math.round(cssHeight * dpr)
    ) {
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
    }

    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, cssWidth, cssHeight);

    const centerY = cssHeight / 2;

    if (!peaks || peaks.length === 0) {
      context.fillStyle = BASELINE;
      const lineHeight = loading ? 2 : 1;
      context.fillRect(0, centerY - lineHeight / 2, cssWidth, lineHeight);
      return;
    }

    const startIndex = Math.max(
      0,
      Math.min(peaks.length - 1, Math.floor(sliceStart * peaks.length)),
    );
    const endIndex = Math.max(
      startIndex + 1,
      Math.min(peaks.length, Math.ceil(sliceEnd * peaks.length)),
    );
    const sliceLength = Math.max(1, endIndex - startIndex);
    const playedUntil = Math.max(0, Math.min(1, progress)) * cssWidth;

    const barWidth = variant === 'timeline' ? 2 : 2;
    const gap = variant === 'timeline' ? 2 : 1;
    const step = barWidth + gap;
    const maxHalf = Math.max(2, cssHeight / 2 - 2);

    for (let x = 0; x < cssWidth; x += step) {
      const ratio = cssWidth <= 0 ? 0 : x / cssWidth;
      const peakIndex =
        startIndex + Math.min(sliceLength - 1, Math.floor(ratio * sliceLength));
      const amplitude = peaks[peakIndex] ?? 0;
      const half = Math.max(1.5, amplitude * maxHalf);
      const played = x <= playedUntil;
      context.fillStyle = played
        ? variant === 'timeline'
          ? TIMELINE_PLAYED
          : ROW_PLAYED
        : variant === 'timeline'
          ? TIMELINE_UNPLAYED
          : ROW_UNPLAYED;
      context.fillRect(x, centerY - half, barWidth, half * 2);
    }
  }, [
    peaks,
    progress,
    height,
    loading,
    sliceStart,
    sliceEnd,
    variant,
    sizeVersion,
  ]);

  const handlePointer = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!onSeek) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (bounds.width <= 0) return;
      onSeek(
        Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      );
    },
    [onSeek],
  );

  const handleKey = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!onSeek) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onSeek(Math.max(0, progress - 0.05));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onSeek(Math.min(1, progress + 0.05));
      } else if (event.key === 'Home') {
        event.preventDefault();
        onSeek(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        onSeek(1);
      }
    },
    [onSeek, progress],
  );

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative w-full touch-none overflow-hidden',
        onSeek &&
          'cursor-pointer focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
        loading && !peaks && 'animate-pulse',
        className,
      )}
      role={onSeek ? 'slider' : undefined}
      tabIndex={onSeek ? 0 : undefined}
      aria-label={onSeek ? `${ariaLabel} — seek` : ariaLabel}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={
        onSeek
          ? Math.round(Math.max(0, Math.min(1, progress)) * 100)
          : undefined
      }
      onPointerDown={handlePointer}
      onKeyDown={handleKey}
    >
      <canvas
        ref={canvasRef}
        className="block w-full"
        style={{ height: height ?? '100%' }}
        aria-hidden="true"
      />
    </div>
  );
}
