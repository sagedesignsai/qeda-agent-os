/**
 * components/studio/timeline/StudioCanvasTimeline.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Master Hybrid Canvas Multi-Track Timeline for Studio.
 *
 * Integrates:
 *   - TimelineToolbar (Select/Blade tools, Split, Snapping, Zoom Slider, Timecode)
 *   - TimelineTrackHeaders (DOM Track titles, badges, Lock, Eye, and Mute controls)
 *   - TimelineCanvasViewport (60fps Canvas ruler, clips, waveforms, and playhead)
 *   - Continuous synchronization with StudioTake data model
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useRef, useCallback, useState, type ReactNode } from 'react';
import {
  ChevronUpIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { timelineStore, useTimelineState } from '@/hooks/use-timeline-store';
import {
  TimelineTimecodeDisplay,
  TimelineToolbar,
} from './TimelineToolbar';
import { TimelineTrackHeaders } from './TimelineTrackHeaders';
import { TimelineCanvasViewport } from './TimelineCanvasViewport';
import {
  compositionDurationMs,
  convertTakeToTimeline,
  normalizeCuts,
  type StudioTake,
  type TimelineTrack,
} from '@/lib/studio-types';
import { getActiveStudioScene } from '@/lib/studio/scenes';
import type {
  StudioAddonDefinition,
  StudioAddonId,
} from '@/components/studio/addons/StudioAddonRegistry';
import { buildTimelineRows } from '@/lib/studio/timeline/rows';
import { StudioKeyframeEditor } from '@/components/studio/keyframes/StudioKeyframeEditor';
import { toast } from 'sonner';

interface StudioCanvasTimelineProps {
  activeTake: StudioTake | null;
  videoUrl: string | null;
  durationMs: number;
  isPlaying: boolean;
  onSeek: (ms: number) => void;
  onTogglePlay: () => void;
  onRestartPlayback: () => void;
  onTracksChange?: (tracks: TimelineTrack[]) => void;
  onInsertClip?: (clip: import('../content/items/ContentCardItem').ContentItemPayload, startMs: number, targetTrackId?: string) => void;
  onOpenVideoCrop?: () => void;
  addons?: readonly StudioAddonDefinition[];
  onRunAddon?: (addonId: StudioAddonId, clipId: string) => void;
  collapsed?: boolean;
  onCollapseTimeline: () => void;
  /** Scene scope controls rendered in the transport toolbar. */
  sceneSelector?: ReactNode;
  /** Story strip rendered below the toolbar when a project has 2+ scenes. */
  storyStrip?: ReactNode;
}

const TRACK_HEIGHT = 48;
const RULER_HEIGHT = 28;

export function StudioCanvasTimeline({
  activeTake,
  videoUrl,
  durationMs,
  isPlaying,
  onSeek,
  onTogglePlay,
  onRestartPlayback,
  onTracksChange,
  onInsertClip,
  onOpenVideoCrop,
  addons = [],
  onRunAddon,
  collapsed = false,
  onCollapseTimeline,
  sceneSelector,
  storyStrip,
}: StudioCanvasTimelineProps) {
  const { durationMs: storeDurationMs, isMultiTrack, expandedTrackIds } =
    useTimelineState();
  const timelineDurationMs = isMultiTrack ? storeDurationMs : durationMs;
  const [view, setView] = useState<'timeline' | 'keyframes'>('timeline');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  // Vertical scrolling writes the header offset straight to the DOM. Driving it
  // through React state re-rendered the toolbar, headers, and canvas subtree
  // once per scroll event, which is what made vertical scrolling stutter.
  const headersContentRef = useRef<HTMLDivElement | null>(null);
  const handleHeadersScrollY = useCallback((scrollY: number) => {
    const content = headersContentRef.current;
    if (content) content.style.transform = `translateY(-${scrollY}px)`;
  }, []);

  // Take sync tracking to prevent feedback loops between timeline edits and parent state
  const currentTakeIdRef = useRef<string | null>(null);
  const currentSceneIdRef = useRef<string | null>(null);
  const lastSyncTimestampRef = useRef<number>(0);

  const handleTrackHeadersWheel = (e: React.WheelEvent) => {
    if (viewportContainerRef.current) {
      viewportContainerRef.current.scrollTop += e.deltaY;
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('application/x-qeda-studio-clip')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    const rawData = e.dataTransfer.getData('application/x-qeda-studio-clip');
    if (!rawData) return;
    try {
      e.preventDefault();
      const clipData = JSON.parse(rawData);
      const rect = e.currentTarget.getBoundingClientRect();
      const relativeX = Math.max(0, e.clientX - rect.left - 192); // 192 is track header width
      const zoomPxPerMs = timelineStore.getState().zoomPxPerMs;
      const dropTimeMs = Math.round(relativeX / zoomPxPerMs);
      const viewport = viewportContainerRef.current;
      let targetTrackId: string | undefined;
      if (viewport) {
        const viewportRect = viewport.getBoundingClientRect();
        const contentY =
          e.clientY - viewportRect.top + viewport.scrollTop - RULER_HEIGHT;
        const rows = buildTimelineRows(
          timelineStore.getState().tracks,
          expandedTrackIds,
        );
        const row = rows.find(
          (candidate) =>
            contentY >= candidate.y && contentY < candidate.y + candidate.height,
        );
        const targetTrack = row?.track;
        if (
          targetTrack &&
          targetTrack.type === clipData.trackType
        ) {
          targetTrackId = targetTrack.id;
        }
      }

      if (onInsertClip) {
        onInsertClip(clipData, dropTimeMs, targetTrackId);
      } else if (clipData.trackType === 'transitions') {
        const transition = timelineStore.addTransitionClip({
          transitionType: clipData.payload?.transitionType ?? 'fade',
          durationMs: clipData.durationMs,
          startMs: dropTimeMs,
          name: clipData.name,
          color: clipData.color,
          targetTrackId,
        });
        if (!transition) {
          toast.error('Place a transition at a cut between adjacent clips on one video track.');
          return;
        }
      } else {
        timelineStore.addClip(clipData.trackType, { ...clipData, startMs: dropTimeMs, targetTrackId });
      }
      if (!onInsertClip) {
        toast.success(`Added ${clipData.name} to ${clipData.trackType} track`);
      }
    } catch {
      // Ignore parse errors
    }
  };

  // Sync external playing state to store
  useEffect(() => {
    timelineStore.setPlaying(isPlaying);
  }, [isPlaying]);

  // Sync active take tracks to timeline store when activeTake changes externally or takeId changes
  useEffect(() => {
    if (!activeTake) return;
    const isNewTake = activeTake.id !== currentTakeIdRef.current;
    const sceneId = activeTake.activeSceneId ?? null;
    const sceneChanged = sceneId !== currentSceneIdRef.current;
    const isExternalUpdate =
      activeTake.updatedAt &&
      activeTake.updatedAt > lastSyncTimestampRef.current + 800;

    if (isNewTake || sceneChanged || isExternalUpdate) {
      currentTakeIdRef.current = activeTake.id;
      currentSceneIdRef.current = sceneId;
      lastSyncTimestampRef.current = activeTake.updatedAt || Date.now();
      const tracks = convertTakeToTimeline(activeTake);
      const cuts = normalizeCuts(activeTake.cuts ?? [], activeTake.durationMs);
      const isMultiTrack = activeTake.tracks !== undefined;
      const sceneDuration = getActiveStudioScene(activeTake).durationMs;
      const editorDurationMs = isMultiTrack
        ? Math.max(
            1000,
            sceneDuration,
            ...tracks.flatMap((track) =>
              track.clips.map((clip) => clip.startMs + clip.durationMs),
            ),
          )
        : compositionDurationMs(activeTake.durationMs, cuts);
      timelineStore.setTracksAndDuration(
        tracks,
        editorDurationMs,
        isNewTake || sceneChanged,
        isMultiTrack,
      );
    }
  }, [activeTake]);

  // Subscribe to track changes from timelineStore and notify parent for domain persistence
  useEffect(() => {
    return timelineStore.subscribeTracks((tracks) => {
      lastSyncTimestampRef.current = Date.now();
      onTracksChange?.(tracks);
    });
  }, [onTracksChange]);

  // Zoom to Fit calculation
  const handleZoomToFit = useCallback(() => {
    const container = containerRef.current;
    if (!container || timelineDurationMs <= 0) return;

    const availableWidth = container.clientWidth - 192 - 40; // minus track headers and padding
    if (availableWidth > 100) {
      const targetPxPerMs = availableWidth / timelineDurationMs;
      timelineStore.setZoomPxPerMs(targetPxPerMs);
    }
  }, [timelineDurationMs]);

  if (collapsed) return null;

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className="w-full h-full flex flex-col bg-background/95 border-t border-border/40 overflow-hidden select-none"
    >
      {/* ── Top Toolbar ────────────────────────────────────────────────────── */}
      <TimelineToolbar
        durationMs={timelineDurationMs}
        isPlaying={isPlaying}
        onTogglePlay={onTogglePlay}
        onRestartPlayback={onRestartPlayback}
        onZoomToFit={handleZoomToFit}
        onCollapseTimeline={onCollapseTimeline}
        sceneSelector={sceneSelector}
        view={view}
        onViewChange={setView}
      />

      {storyStrip}

      {view === 'keyframes' ? (
        <StudioKeyframeEditor
          isPlaying={isPlaying}
          onSeek={onSeek}
          onTogglePlay={onTogglePlay}
        />
      ) : (
        <>
      {/* ── Main Multi-Track Body: Left Headers + Right 60fps Canvas ───────── */}
      <div className="flex flex-1 w-full overflow-hidden bg-background/50 min-h-0">
        {/* Fixed Width DOM Track Headers (Lock, Eye, Mute) */}
        <TimelineTrackHeaders
          trackHeight={TRACK_HEIGHT}
          rulerHeight={RULER_HEIGHT}
          contentRef={headersContentRef}
          onWheel={handleTrackHeadersWheel}
        />

        {/* 60fps Hardware-Accelerated Canvas Viewport */}
        <TimelineCanvasViewport
          videoUrl={videoUrl}
          trackHeight={TRACK_HEIGHT}
          rulerHeight={RULER_HEIGHT}
          onSeek={onSeek}
          onTogglePlay={onTogglePlay}
          onScrollYChange={handleHeadersScrollY}
          containerRef={viewportContainerRef}
          onOpenVideoCrop={onOpenVideoCrop}
          addons={addons}
          onRunAddon={onRunAddon}
        />
      </div>
        </>
      )}
    </div>
  );
}

export function TimelineCollapsedHeader({
  durationMs,
  isPlaying,
  onSeek,
  onTogglePlay,
  onRestartPlayback,
  onExpand,
  sceneSelector,
}: {
  durationMs: number;
  isPlaying: boolean;
  onSeek: (ms: number) => void;
  onTogglePlay: () => void;
  onRestartPlayback: () => void;
  onExpand: () => void;
  sceneSelector?: ReactNode;
}) {
  const [currentTimeMs, setCurrentTimeMs] = useState(
    timelineStore.getState().currentTimeMs,
  );
  const sliderMax = Math.max(1, durationMs);

  useEffect(() => {
    let lastTenth = -1;
    return timelineStore.subscribeTime((ms) => {
      const tenth = Math.floor(ms / 100);
      if (tenth !== lastTenth) {
        lastTenth = tenth;
        setCurrentTimeMs(ms);
      }
    });
  }, []);

  const handleSeek = (values: number[]) => {
    const timeMs = values[0] ?? 0;
    setCurrentTimeMs(timeMs);
    onSeek(timeMs);
  };

  return (
    <div
      role="region"
      aria-label="Timeline header"
      className="shrink-0 border-t border-border/50 bg-background/90 px-3"
    >
      <div className="flex h-9 min-w-0 items-center gap-1.5">
        <span className="shrink-0 text-xs font-medium text-muted-foreground">
          Timeline
        </span>
        {sceneSelector}
        {sceneSelector && <div className="h-3 w-px shrink-0 bg-border/40" />}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onRestartPlayback}
          aria-label="Restart playback"
          title="Restart playback"
        >
          <RotateCcwIcon className="size-3" />
        </Button>
        <Button
          type="button"
          variant="default"
          size="icon"
          className="h-6 w-6 shrink-0 rounded-full"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
          title={isPlaying ? 'Pause playback' : 'Play playback'}
        >
          {isPlaying ? (
            <PauseIcon className="size-2.5 fill-current" />
          ) : (
            <PlayIcon className="ml-0.5 size-2.5 fill-current" />
          )}
        </Button>
        <TimelineTimecodeDisplay durationMs={durationMs} />
        <div className="min-w-0 flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onExpand}
          aria-label="Expand Timeline"
          title="Expand Timeline"
        >
          <ChevronUpIcon className="size-3.5" />
        </Button>
      </div>
      <Slider
        aria-label="Timeline position"
        value={[Math.min(Math.max(0, currentTimeMs), sliderMax)]}
        min={0}
        max={sliderMax}
        step={10}
        onValueChange={handleSeek}
        className="mb-1 h-1"
      />
    </div>
  );
}
