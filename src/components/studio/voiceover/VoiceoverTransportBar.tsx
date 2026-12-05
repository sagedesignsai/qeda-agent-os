/**
 * components/studio/voiceover/VoiceoverTransportBar.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Playback, section ruler and timeline for the Voiceover Studio.
 *
 * The waveform is the real decoded take. Sections come from the script markers
 * and are timed against the actual audio duration, so the playhead, block widths
 * and labels all describe the same recording.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DownloadIcon,
  Loader2Icon,
  MaximizeIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  StarIcon,
  Volume2Icon,
  VolumeXIcon,
} from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { useAudioPeaks } from '@/hooks/use-audio-peaks';
import type { TtsAsset } from '@/lib/tts/types';
import {
  formatClock,
  type TimedVoiceoverScriptSection,
} from '@/lib/studio/voiceover/script';
import { VoiceoverWaveform } from './VoiceoverWaveform';

const RULER_STEPS = 10;
const MIN_ZOOM = 1;
const MAX_ZOOM = 5;

export interface VoiceoverTransportBarProps {
  asset: TtsAsset | null;
  sections: TimedVoiceoverScriptSection[];
  currentMs: number;
  durationMs: number;
  isPlaying: boolean;
  isLoading: boolean;
  volume: number;
  muted: boolean;
  favorite: boolean;
  inserting: boolean;
  error?: string | null;
  onTogglePlay: () => void;
  onSeekRatio: (ratio: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleFavorite: () => void;
  onExport: () => void;
  onInsert: () => void;
}

export function VoiceoverTransportBar({
  asset,
  sections,
  currentMs,
  durationMs,
  isPlaying,
  isLoading,
  volume,
  muted,
  favorite,
  inserting,
  error,
  onTogglePlay,
  onSeekRatio,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onExport,
  onInsert,
}: VoiceoverTransportBarProps) {
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { peaks, loading: peaksLoading } = useAudioPeaks(
    asset?.url,
    Boolean(asset),
  );

  const lastSectionEnd = sections.length
    ? sections[sections.length - 1].endMs
    : 0;
  const totalMs = Math.max(
    0,
    durationMs || 0,
    asset?.durationMs ?? 0,
    lastSectionEnd,
  );
  const progress =
    totalMs > 0 ? Math.max(0, Math.min(1, currentMs / totalMs)) : 0;

  const timelineSections = useMemo(() => {
    if (sections.length > 0) return sections;
    if (totalMs <= 0) return [];
    return [
      {
        id: 'section-full',
        tag: null,
        text: '',
        startMs: 0,
        endMs: totalMs,
      },
    ] satisfies TimedVoiceoverScriptSection[];
  }, [sections, totalMs]);

  const seekFromPointer = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (bounds.width <= 0) return;
      onSeekRatio(
        Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      );
    },
    [onSeekRatio],
  );

  const fit = () => {
    setZoom(MIN_ZOOM);
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  };

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !isPlaying || totalMs <= 0) return;
    const x = progress * scroll.scrollWidth;
    const left = scroll.scrollLeft;
    const right = left + scroll.clientWidth;
    if (x < left + 48 || x > right - 48) {
      scroll.scrollLeft = Math.max(0, x - scroll.clientWidth / 2);
    }
  }, [progress, isPlaying, totalMs]);

  return (
    <div className="shrink-0 border-t border-border/50 bg-card/30">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Time
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            onClick={fit}
            title="Fit timeline to width"
          >
            <MaximizeIcon className="size-3" />
            Fit
          </Button>
          <div className="flex items-center gap-1.5">
            <SlidersHorizontalIcon className="size-3 text-muted-foreground/70" />
            <input
              type="range"
              aria-label="Timeline zoom"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.25}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="h-1 w-24 cursor-pointer accent-primary"
            />
          </div>
          <div className="ml-1 flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              title={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? (
                <VolumeXIcon className="size-3.5" />
              ) : (
                <Volume2Icon className="size-3.5" />
              )}
            </Button>
            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(event) => onVolumeChange(Number(event.target.value))}
              className="hidden h-1 w-16 cursor-pointer accent-primary sm:block"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="min-w-10 text-right text-xs font-medium tabular-nums text-muted-foreground">
            {formatClock(currentMs)}
          </span>
          <Button
            type="button"
            size="icon"
            onClick={onTogglePlay}
            disabled={!asset}
            className="size-10 rounded-full bg-primary text-primary-foreground shadow-md transition-transform hover:scale-105 active:scale-95 disabled:opacity-40"
            aria-label={isPlaying ? 'Pause voiceover' : 'Play voiceover'}
          >
            {isLoading ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : isPlaying ? (
              <PauseIcon className="size-4 fill-current" />
            ) : (
              <PlayIcon className="size-4 translate-x-px fill-current" />
            )}
          </Button>
          <span className="min-w-10 text-xs font-medium tabular-nums text-muted-foreground">
            {formatClock(totalMs)}
          </span>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              'size-8 text-muted-foreground hover:text-foreground',
              favorite && 'text-amber-300 hover:text-amber-200',
            )}
            onClick={onToggleFavorite}
            disabled={!asset}
            aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={favorite}
            title={favorite ? 'Remove from favorites' : 'Add to favorites'}
          >
            <StarIcon className={cn('size-4', favorite && 'fill-current')} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={onExport}
            disabled={!asset}
            aria-label="Download take"
            title="Download take"
          >
            <DownloadIcon className="size-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            className="ml-1 h-8 gap-1.5"
            onClick={onInsert}
            disabled={!asset || inserting}
            title="Add this take to the Showcase timeline"
          >
            {inserting ? (
              <Loader2Icon className="size-3.5 animate-spin" />
            ) : (
              <PlusIcon className="size-3.5" />
            )}
            Add to timeline
          </Button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="border-t border-destructive/20 bg-destructive/10 px-5 py-1.5 text-[11px] text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="px-5 pb-4">
        <div
          ref={scrollRef}
          className="overflow-x-auto overflow-y-hidden pb-1 [scrollbar-width:thin]"
        >
          <div
            className="relative select-none"
            style={{ minWidth: `${zoom * 100}%` }}
            onPointerDown={seekFromPointer}
          >
            <Ruler totalMs={totalMs} />

            <div className="flex gap-1.5">
              {timelineSections.length === 0 ? (
                <div className="flex h-[4.5rem] flex-1 items-center justify-center rounded-md border border-border/40 bg-secondary/20 text-[11px] text-muted-foreground">
                  Generate a take to build the section timeline
                </div>
              ) : (
                timelineSections.map((section) => {
                  const span = Math.max(1, section.endMs - section.startMs);
                  const sliceProgress =
                    currentMs <= section.startMs
                      ? 0
                      : currentMs >= section.endMs
                        ? 1
                        : (currentMs - section.startMs) / span;
                  const sliceStart =
                    totalMs > 0 ? section.startMs / totalMs : 0;
                  const sliceEnd = totalMs > 0 ? section.endMs / totalMs : 1;
                  return (
                    <div
                      key={section.id}
                      style={{
                        flexGrow: span,
                        flexBasis: 0,
                      }}
                      title={`${section.tag || 'Script'} · ${formatClock(
                        section.startMs,
                      )}–${formatClock(section.endMs)}`}
                      className={cn(
                        'relative h-[4.5rem] min-w-0 shrink-0 overflow-hidden rounded-md border px-1.5 pb-4 pt-1.5 transition-colors',
                        asset &&
                          currentMs >= section.startMs &&
                          currentMs < section.endMs
                          ? 'border-primary/50 bg-primary/10'
                          : 'border-border/40 bg-secondary/20 hover:border-border/70',
                      )}
                    >
                      <VoiceoverWaveform
                        peaks={peaks}
                        loading={peaksLoading}
                        progress={sliceProgress}
                        variant="timeline"
                        height={34}
                        sliceStart={sliceStart}
                        sliceEnd={sliceEnd}
                        ariaLabel={`${section.tag || 'Script'} waveform`}
                      />
                      <span className="pointer-events-none absolute inset-x-2 bottom-1 truncate text-center text-[10px] font-medium text-muted-foreground">
                        {section.tag || 'Script'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {totalMs > 0 && asset ? (
              <div
                className="pointer-events-none absolute -top-1 bottom-0 z-10 w-px bg-sky-300 shadow-[0_0_10px_rgba(125,211,252,0.65)]"
                style={{ left: `${progress * 100}%` }}
                aria-hidden="true"
              >
                <span className="absolute -left-1 top-0 size-2 rounded-full bg-sky-300 shadow" />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function Ruler({ totalMs }: { totalMs: number }) {
  if (totalMs <= 0) {
    return (
      <div className="relative mb-1 h-5">
        <div className="absolute inset-x-0 bottom-0 h-px bg-border/40" />
      </div>
    );
  }
  return (
    <div className="relative mb-1 h-5">
      {Array.from({ length: RULER_STEPS + 1 }, (_, index) => {
        const ratio = index / RULER_STEPS;
        const align =
          index === 0
            ? 'none'
            : index === RULER_STEPS
              ? 'translateX(-100%)'
              : 'translateX(-50%)';
        return (
          <span
            key={index}
            className="absolute top-0 text-[10px] tabular-nums text-muted-foreground/60"
            style={{ left: `${ratio * 100}%`, transform: align }}
          >
            {formatClock(totalMs * ratio)}
          </span>
        );
      })}
      <div className="absolute inset-x-0 bottom-0 h-px bg-border/40" />
    </div>
  );
}
