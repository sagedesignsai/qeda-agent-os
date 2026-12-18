/**
 * components/studio/StudioCanvas.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Real-time 60fps HTML5 Canvas preview for Studio.
 *
 * This component owns *time and media*, not pixels:
 *   - it keeps the hidden `<video>` element that drives the frame,
 *   - loads overlay image/video elements and keeps them in a ref map,
 *   - steps the kinetic camera once per frame,
 *   - and delegates the actual drawing to `@/lib/studio/render/compose`.
 *
 * Keeping the draw order in a pure module means the preview and any future
 * export renderer can paint identical frames.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { FilmIcon } from 'lucide-react';
import type {
  ClipTransform,
  StudioCaption,
  StudioCut,
  StudioEffect,
  StudioMediaAsset,
  StudioOverlay,
  StudioStyling,
  StudioVideoCrop,
  StudioZoom,
  TimelineTrack,
} from '@/main/ipc/channels';
import { extractZoomsFromTracks, safeDurationMs } from '@/lib/studio-types';
import {
  artboardToLocal,
  type GizmoBBox,
  type GizmoPoint,
  type GizmoTransform,
} from '@/lib/trace/gizmo/geometry';
import {
  compFromSource,
  cutAt,
  sourceFromComp,
} from '@/lib/studio/timeline/ripple';
import { studioCanvasDims } from '@/lib/studio/render/geometry';
import {
  computeCameraTarget,
  IDLE_CAMERA,
  stepCameraWithDelta,
  type StudioCameraState,
} from '@/lib/studio/render/camera';
import {
  computeStudioCanvasFrame,
  type StudioComposeInput,
} from '@/lib/studio/render/compose';
import { renderStudioFrame } from '@/lib/studio/render/frame-renderer';
import { isWebCodecsPreviewEnabled } from '@/lib/studio/render/frame-source-flag';
import {
  hasWebCodecsSupport,
  WebCodecsFrameSourceManager,
  type ActiveVideoClip,
} from '@/lib/studio/render/webcodecs/frame-source-manager';
import {
  renderCodeFrameForItem,
  resolveCodeFrameRequest,
} from '@/lib/studio/primitives/code/render';
import { CODE_PRIMITIVE_FPS } from '@/lib/studio/primitives/code/frames';
import { disposeCodePrimitiveRuntime } from '@/lib/studio/primitives/code/runtime';
import {
  disposeTraceProgramFrame,
  renderTraceProgramFrame,
  resolveTraceProgramFrameRequest,
  type TraceProgramFrameRequest,
} from '@/lib/studio/primitives/trace/render';
import { computeCameraMotionBlur } from '@/lib/studio/render/gl-camera-fx';
import { renderGpuEffectPass } from '@/lib/studio/render/gl-effect-pass';
import { isGenerativeBackground } from '@/lib/studio/render/background-generator';
import {
  evaluateEditorTimeline,
  type EditorTimelineFrame,
} from '@/lib/studio/timeline/evaluate';
import { speedMultiplierAtMs } from '@/lib/studio/keyframes';
import { shouldPauseSharedVideo } from '@/lib/studio/timeline/media-lifecycle';
import { shouldSeekForPlaybackDrift } from '@/lib/studio/timeline/playback-sync';
import { StudioAudioMixer } from '@/lib/studio/audio/mixer';
import {
  studioOverlayMediaUrl,
  type StudioOverlayAsset,
} from '@/lib/studio/render/overlays';
import { studioMediaAssetUrl } from '@/lib/studio/media';
import type {
  MotionProgramSnapshot,
  TraceProgramSnapshot,
} from '@/lib/studio/types';
import {
  renderMotionProgramFrame,
  resolveMotionProgramFrameRequest,
} from '@/lib/studio/primitives/motion/render';
import {
  timelineStore,
  useSelectedClip,
  useTimelineState,
} from '@/hooks/use-timeline-store';
import { StudioCanvasTransformGizmo } from './StudioCanvasTransformGizmo';
import {
  drawDeviceFrameHeader,
  drawDeviceFrameFooter,
} from './renderers/device-frames';
import { drawMotionCard } from './renderers/motion-cards';
import { drawStudioWindowChrome } from '@/lib/studio/render/frame';
import {
  resolveStudioTextStyle,
  usesStudioFreeTextClip,
} from '@/lib/studio/render/text-style';

const EMPTY_TRACE_PROGRAMS: TraceProgramSnapshot[] = [];
const EMPTY_MOTION_PROGRAMS: MotionProgramSnapshot[] = [];
// Preview rasterization is capped below the full 1920x1080 output so SVG
// decoding can stay ahead of the 60fps playhead. Export still renders full size.
const TRACE_PREVIEW_MAX_DIMENSION = 1280;

function tracePreviewRasterSize(width: number, height: number): {
  width: number;
  height: number;
} {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= TRACE_PREVIEW_MAX_DIMENSION) {
    return { width, height };
  }
  const scale = TRACE_PREVIEW_MAX_DIMENSION / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

interface StudioCanvasProps {
  videoUrl: string | null;
  liveVideoStream?: MediaStream | null;
  liveCameraStream?: MediaStream | null;
  liveCameraAssetId?: string | null;
  styling: StudioStyling;
  zooms: StudioZoom[];
  captions: StudioCaption[];
  effects?: StudioEffect[];
  overlays?: StudioOverlay[];
  videoCrop?: StudioVideoCrop;
  /** Excision list, already normalized against the source duration. */
  cuts?: StudioCut[];
  durationMs?: number;
  isPlaying: boolean;
  onTimeUpdate?: (ms: number) => void;
  onDurationChange?: (ms: number) => void;
  onEnded?: () => void;
  onVideoElement?: (video: HTMLVideoElement | null) => void;
  /** Timeline tracks for per-clip animation evaluation (multi-track model). */
  tracks?: TimelineTrack[];
  mediaAssets?: StudioMediaAsset[];
  tracePrograms?: TraceProgramSnapshot[];
  motionPrograms?: MotionProgramSnapshot[];
  /** Motion Cards are legacy single-scene overlays; scenes replace them. */
  showMotionCards?: boolean;
  /** Parent-owned slot for capturing a still for story transition previews. */
  frameCaptureRef?: { current: (() => string | null) | null };
}

interface StudioClipCanvasGeometry {
  frame: ReturnType<typeof computeStudioCanvasFrame>;
  bbox: GizmoBBox;
  transform: GizmoTransform;
  origin: GizmoPoint;
  baseCenter: GizmoPoint;
}

/**
 * Measure text dimensions for a text clip using its resolved display style.
 */
function measureTextClipBounds(
  clip: TimelineTrack['clips'][number],
): { width: number; height: number } {
  const text = clip.payload?.text ?? clip.name;
  if (!text) return { width: 300, height: 100 };

  // Create temporary canvas for text measurement
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return { width: 300, height: 100 };

  const style = resolveStudioTextStyle(clip.payload?.textStyle);
  ctx.font = `600 ${style.fontSize}px ${style.fontFamily}`;

  const lines = text.split('\n');
  const metrics = lines.map((line) => ctx.measureText(line));

  const width = Math.max(...metrics.map((m) => m.width), 200);
  const lineHeight = style.fontSize * 1.2;
  const height = lines.length * lineHeight;

  return { width, height };
}

function studioClipCanvasGeometry(
  clip: TimelineTrack['clips'][number],
  track: TimelineTrack,
  sourceWidth: number,
  sourceHeight: number,
  dims: { width: number; height: number },
  styling: StudioStyling,
  videoCrop?: StudioVideoCrop,
  frameContentAspect?: number,
): StudioClipCanvasGeometry {
  const cropAspect =
    track.id === 'track-video' &&
    !clip.payload?.mediaAssetId &&
    videoCrop &&
    videoCrop.width > 0 &&
    videoCrop.height > 0
      ? videoCrop.width / videoCrop.height
      : undefined;
  const contentAspect = frameContentAspect ?? cropAspect ?? (sourceWidth > 0 && sourceHeight > 0
    ? sourceWidth / sourceHeight
    : 16 / 9);
  const frame = computeStudioCanvasFrame(dims.width, dims.height, styling, contentAspect);
  const isFreeTextClip =
    track.type === 'captions' &&
    clip.itemType === 'text' &&
    usesStudioFreeTextClip(clip);
  const width = isFreeTextClip
    ? sourceWidth
    : clip.payload?.widthPct
      ? clip.payload.widthPct * frame.contentWidth
      : frame.contentWidth;
  const height = isFreeTextClip
    ? sourceHeight
    : clip.payload?.widthPct
      ? width / (sourceWidth / sourceHeight)
      : frame.contentHeight;
  const bbox: GizmoBBox = {
    x: -width / 2,
    y: -height / 2,
    width,
    height,
  };
  const anchor = clip.payload?.transform?.anchorPoint ?? { x: 0.5, y: 0.5 };
  const origin = {
    x: (anchor.x - 0.5) * width,
    y: (anchor.y - 0.5) * height,
  };
  const baseCenter = {
    x: frame.contentX + (clip.payload?.x ?? 0.5) * frame.contentWidth,
    y: frame.contentY + (clip.payload?.y ?? 0.5) * frame.contentHeight,
  };
  const transform: GizmoTransform = {
    x: baseCenter.x + (clip.payload?.transform?.position?.x ?? 0),
    y: baseCenter.y + (clip.payload?.transform?.position?.y ?? 0),
    rotation: clip.payload?.transform?.rotation ?? 0,
    scaleX: clip.payload?.transform?.scale?.x ?? 1,
    scaleY: clip.payload?.transform?.scale?.y ?? 1,
  };
  return { frame, bbox, transform, origin, baseCenter };
}

function isCanvasTransformableClip(
  clip: TimelineTrack['clips'][number] | undefined,
  track: TimelineTrack | undefined,
): boolean {
  if (!clip || !track) return false;
  return (
    Boolean(clip.payload?.primitive) ||
    track.type === 'video' ||
    track.type === 'overlays' ||
    (track.type === 'captions' && clip.itemType === 'text')
  );
}

function activeVideoAspectAtTime(
  tracks: readonly TimelineTrack[],
  timeMs: number,
  assets: ReadonlyMap<string, StudioOverlayAsset>,
  mediaAssets: readonly StudioMediaAsset[],
  recordedVideo: HTMLVideoElement | null,
  videoCrop?: StudioVideoCrop,
  evaluatedTimeline?: EditorTimelineFrame,
): number {
  const activeItems = (evaluatedTimeline ?? evaluateEditorTimeline(tracks, timeMs)).video;
  const active = activeItems.find((item) => item.track.id === 'track-video') ?? activeItems[0];
  if (!active) {
    return recordedVideo?.videoWidth && recordedVideo.videoHeight
      ? recordedVideo.videoWidth / recordedVideo.videoHeight
      : 16 / 9;
  }
  if (active.clip.payload?.mediaAssetId) {
    const asset = assets.get(active.clip.payload.mediaAssetId) ??
      mediaAssets.find((candidate) => candidate.id === active.clip.payload?.mediaAssetId);
    const width = asset?.width ?? 0;
    const height = asset?.height ?? 0;
    if (width > 0 && height > 0) return width / height;
    return 16 / 9;
  }
  if (
    active.track.id === 'track-video' &&
    videoCrop &&
    videoCrop.width > 0 &&
    videoCrop.height > 0
  ) return videoCrop.width / videoCrop.height;
  return active.track.id === 'track-video' && recordedVideo?.videoWidth && recordedVideo.videoHeight
    ? recordedVideo.videoWidth / recordedVideo.videoHeight
    : 16 / 9;
}

function clipTransformFromGizmo(
  transform: GizmoTransform,
  origin: GizmoPoint,
  geometry: StudioClipCanvasGeometry,
): ClipTransform {
  return {
    position: {
      x: transform.x - geometry.baseCenter.x,
      y: transform.y - geometry.baseCenter.y,
    },
    scale: { x: transform.scaleX, y: transform.scaleY },
    rotation: transform.rotation,
    anchorPoint: {
      x: 0.5 + origin.x / geometry.bbox.width,
      y: 0.5 + origin.y / geometry.bbox.height,
    },
  };
}

// Max drift tolerated between the parent's clock and the video element while
// playing before it counts as a real seek request rather than a one-frame echo.
const PLAYBACK_SEEK_TOLERANCE_MS = 400;

export function StudioCanvas({
  videoUrl,
  liveVideoStream = null,
  liveCameraStream = null,
  liveCameraAssetId = null,
  styling,
  zooms,
  captions,
  effects,
  overlays,
  videoCrop,
  cuts,
  durationMs,
  isPlaying,
  onTimeUpdate,
  onDurationChange,
  onEnded,
  onVideoElement,
  tracks,
  mediaAssets = [],
  tracePrograms = EMPTY_TRACE_PROGRAMS,
  motionPrograms = EMPTY_MOTION_PROGRAMS,
  showMotionCards = true,
  frameCaptureRef,
}: StudioCanvasProps) {
  const {
    durationMs: editorDurationMs,
    isMultiTrack,
    playbackRate,
    currentTimeMs,
  } = useTimelineState();
  const playbackDurationMs = isMultiTrack ? editorDurationMs : durationMs;
  const isMultiTrackRef = useRef(isMultiTrack);
  const playbackRateRef = useRef(playbackRate);
  isMultiTrackRef.current = isMultiTrack;
  playbackRateRef.current = playbackRate;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!frameCaptureRef) return;
    frameCaptureRef.current = () => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
      try {
        return canvas.toDataURL('image/jpeg', 0.72);
      } catch {
        return null;
      }
    };
    return () => {
      frameCaptureRef.current = null;
    };
  }, [frameCaptureRef]);

  const cameraRef = useRef<StudioCameraState>({ ...IDLE_CAMERA });
  const canvasCameraRef = useRef<StudioCameraState>({ ...IDLE_CAMERA });
  const cameraPrevFrameRef = useRef<number | null>(null);
  const overlayAssetsRef = useRef<Map<string, StudioOverlayAsset>>(new Map());
  const clipAssetsRef = useRef<Map<string, StudioOverlayAsset>>(new Map());
  const clipVideosRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const clipInstanceAssetsRef = useRef<Map<string, StudioOverlayAsset>>(new Map());
  const clipInstanceVideosRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const clipInstanceSourcesRef = useRef<Map<string, string>>(new Map());
  // WebCodecs preview. These decoders replace the `<video>` elements as the
  // source of a clip's pixels once they produce a frame; until then the
  // element path above keeps painting, so an unsupported codec degrades
  // instead of showing a blank clip.
  const webCodecsRef = useRef<WebCodecsFrameSourceManager | null>(null);
  const webCodecsDrawFramesRef = useRef<
    Map<string, { frame: VideoFrame; sourceTimeMs: number }>
  >(new Map());
  const installedWebCodecsFramesRef = useRef<Map<string, VideoFrame>>(new Map());
  const overlayVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const liveCameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const glowRef = useRef<{
    width: number;
    height: number;
    value: CanvasGradient;
  } | null>(null);
  const prevCameraRef = useRef<StudioCameraState>({ ...IDLE_CAMERA });

  // Sandboxed code primitives render asynchronously; the preview keeps a small
  // bounded cache and repaints when a frame arrives.
  const codePrimitiveFramesRef = useRef<Map<string, CanvasImageSource>>(new Map());
  const codePrimitiveInFlightRef = useRef<Set<string>>(new Set());
  const codePrimitiveOrderRef = useRef<string[]>([]);
  const traceProgramFramesRef = useRef<Map<string, CanvasImageSource>>(new Map());
  const traceProgramFrameFallbacksRef = useRef<Map<string, CanvasImageSource>>(new Map());
  const traceProgramPendingRequestsRef = useRef<Map<string, TraceProgramFrameRequest>>(new Map());
  const traceProgramActiveClipsRef = useRef<Set<string>>(new Set());
  const traceProgramFailedFramesRef = useRef<Map<string, string>>(new Map());
  const traceProgramOrderRef = useRef<string[]>([]);
  const traceProgramGenerationRef = useRef(0);
  const motionProgramFramesRef = useRef<Map<string, CanvasImageSource>>(new Map());
  const motionProgramInFlightRef = useRef<Set<string>>(new Set());
  const motionProgramOrderRef = useRef<string[]>([]);
  const motionProgramGenerationRef = useRef(0);
  const scheduleRenderRef = useRef<() => void>(() => {});
  // ImageBitmaps are full-resolution; keep the preview cache small enough that
  // a long code-primitive clip cannot grow without bound.
  const CODE_FRAME_CACHE_LIMIT = 12;
  const TRACE_FRAME_CACHE_LIMIT = 6;
  // Backpressure: the sandbox serializes seeks, so requesting a new frame for
  // every animation tick would grow its queue faster than it drains.
  const CODE_FRAME_INFLIGHT_LIMIT = 3;

  const releaseTraceProgramFrame = useCallback((frame: CanvasImageSource) => {
    for (const cached of traceProgramFramesRef.current.values()) {
      if (cached === frame) return;
    }
    for (const fallback of traceProgramFrameFallbacksRef.current.values()) {
      if (fallback === frame) return;
    }
    disposeTraceProgramFrame(frame);
  }, []);

  // Trace frame SVGs decode slower than the playback clock, so each clip
  // renders sequentially and coalesces requests to the latest playhead time.
  // The last completed frame stays visible while the next one decodes instead
  // of the clip vanishing whenever the exact frame key is not ready yet.
  const enqueueTraceProgramFrame = useCallback(
    (request: TraceProgramFrameRequest) => {
      const cache = traceProgramFramesRef.current;
      if (cache.has(request.key)) return;
      const failed = traceProgramFailedFramesRef.current;
      if (failed.get(request.clipId) === request.key) return;
      failed.delete(request.clipId);

      const pending = traceProgramPendingRequestsRef.current;
      const active = traceProgramActiveClipsRef.current;
      if (active.has(request.clipId)) {
        if (pending.get(request.clipId)?.key !== request.key) {
          pending.set(request.clipId, request);
        }
        return;
      }

      pending.set(request.clipId, request);
      active.add(request.clipId);
      const clipId = request.clipId;
      const generation = traceProgramGenerationRef.current;
      const fallbacks = traceProgramFrameFallbacksRef.current;
      const order = traceProgramOrderRef.current;

      void (async () => {
        try {
          while (generation === traceProgramGenerationRef.current) {
            const next = pending.get(clipId);
            if (!next) break;
            pending.delete(clipId);
            if (cache.has(next.key)) continue;
            try {
              const result = await renderTraceProgramFrame(next);
              if (generation !== traceProgramGenerationRef.current) {
                disposeTraceProgramFrame(result.frame);
                break;
              }
              failed.delete(clipId);
              cache.set(result.key, result.frame);
              order.push(result.key);
              const previousFallback = fallbacks.get(clipId);
              fallbacks.set(clipId, result.frame);
              while (order.length > TRACE_FRAME_CACHE_LIMIT) {
                const evictedKey = order.shift();
                if (!evictedKey) break;
                const evicted = cache.get(evictedKey);
                if (!evicted) continue;
                cache.delete(evictedKey);
                releaseTraceProgramFrame(evicted);
              }
              if (previousFallback && previousFallback !== result.frame) {
                releaseTraceProgramFrame(previousFallback);
              }
              scheduleRenderRef.current();
            } catch {
              // Keep the last completed frame; export reports the broken source.
              failed.set(clipId, next.key);
              if (pending.get(clipId)?.key === next.key) pending.delete(clipId);
              break;
            }
          }
        } finally {
          active.delete(clipId);
        }
      })();
    },
    [releaseTraceProgramFrame],
  );

  const prefetchCodePrimitiveFrames = useCallback(
    (frame: EditorTimelineFrame, width: number, height: number) => {
      const videoItem = [...frame.video]
        .reverse()
        .find((item) => item.itemType === 'video');
      const mediaAssetId = videoItem?.clip.payload?.mediaAssetId;
      // A decoder-backed clip's `<video>` is paused at a stale position, so its
      // sandboxed primitive input comes from the decoded frame instead.
      const webCodecsFrame = videoItem
        ? webCodecsDrawFramesRef.current.get(videoItem.clip.id)
        : undefined;
      const recordingFrame = webCodecsFrame
        ? undefined
        : videoItem
          ? mediaAssetId
            ? clipInstanceVideosRef.current.get(videoItem.clip.id) ??
              clipVideosRef.current.get(mediaAssetId)
            : videoItem.track.id === 'track-video'
              ? clipInstanceVideosRef.current.get(videoItem.clip.id) ?? videoRef.current
              : undefined
          : !isMultiTrackRef.current
            ? videoRef.current
            : undefined;
      const sourceFrameNumber = videoItem
        ? Math.floor(
            (webCodecsFrame?.sourceTimeMs ?? videoItem.sourceTimeMs) *
              CODE_PRIMITIVE_FPS / 1000,
          )
        : recordingFrame
          ? Math.floor(recordingFrame.currentTime * CODE_PRIMITIVE_FPS)
          : -1;
      const recordingFrameKey = webCodecsFrame
        ? `${mediaAssetId ?? videoItem?.clip.id ?? 'recording'}:${sourceFrameNumber}`
        : recordingFrame && recordingFrame.readyState >= 2 && recordingFrame.videoWidth > 0
          ? `${mediaAssetId ?? videoItem?.clip.id ?? 'recording'}:${sourceFrameNumber}`
          : undefined;
      const usableRecordingFrame: CanvasImageSource | undefined = webCodecsFrame
        ? webCodecsFrame.frame
        : recordingFrameKey
          ? recordingFrame ?? undefined
          : undefined;
      const inputFrameKeys = new Map<string, string>();
      const items = [
        ...frame.overlays,
        ...frame.effects,
        ...frame.video,
        ...frame.captions,
      ];
      for (const item of items) {
        if (item.itemType !== 'primitive') continue;
        const motionRequest = resolveMotionProgramFrameRequest({
          item,
          programs: motionPrograms,
          width,
          height,
        });
        if (motionRequest) {
          const cache = motionProgramFramesRef.current;
          if (
            !cache.has(motionRequest.key) &&
            !motionProgramInFlightRef.current.has(motionRequest.key) &&
            motionProgramInFlightRef.current.size < CODE_FRAME_INFLIGHT_LIMIT
          ) {
            motionProgramInFlightRef.current.add(motionRequest.key);
            const generation = motionProgramGenerationRef.current;
            void renderMotionProgramFrame(motionRequest)
              .then((result) => {
                if (generation !== motionProgramGenerationRef.current) {
                  result.bitmap.close();
                  return;
                }
                cache.set(result.key, result.bitmap);
                motionProgramOrderRef.current.push(result.key);
                while (motionProgramOrderRef.current.length > CODE_FRAME_CACHE_LIMIT) {
                  const evicted = motionProgramOrderRef.current.shift();
                  if (!evicted) break;
                  const bitmap = cache.get(evicted);
                  cache.delete(evicted);
                  if (bitmap && 'close' in bitmap) {
                    (bitmap as ImageBitmap).close();
                  }
                }
                scheduleRenderRef.current();
              })
              .catch(() => {
                // A broken Motion program stays blank in preview; export reports it.
              })
              .finally(() => {
                motionProgramInFlightRef.current.delete(motionRequest.key);
              });
          }
          continue;
        }
        const traceRequest = resolveTraceProgramFrameRequest({
          item,
          programs: tracePrograms,
          width,
          height,
        });
        if (traceRequest) {
          const cache = traceProgramFramesRef.current;
          if (cache.has(traceRequest.key)) {
            const frame = cache.get(traceRequest.key);
            if (frame) {
              const fallbacks = traceProgramFrameFallbacksRef.current;
              const previousFallback = fallbacks.get(traceRequest.clipId);
              if (previousFallback !== frame) {
                fallbacks.set(traceRequest.clipId, frame);
                if (previousFallback) releaseTraceProgramFrame(previousFallback);
              }
            }
          } else {
            const rasterSize = tracePreviewRasterSize(width, height);
            enqueueTraceProgramFrame(
              rasterSize.width === width && rasterSize.height === height
                ? traceRequest
                : {
                    ...traceRequest,
                    rasterWidth: rasterSize.width,
                    rasterHeight: rasterSize.height,
                  },
            );
          }
          continue;
        }
        const request = resolveCodeFrameRequest({
          item,
          width,
          height,
          recordingFrame: usableRecordingFrame,
          recordingFrameKey,
        });
        if (!request) continue;
        if (recordingFrameKey) inputFrameKeys.set(item.clip.id, recordingFrameKey);
        const cache = codePrimitiveFramesRef.current;
        if (cache.has(request.key) || codePrimitiveInFlightRef.current.has(request.key)) {
          continue;
        }
        if (codePrimitiveInFlightRef.current.size >= CODE_FRAME_INFLIGHT_LIMIT) {
          break;
        }
        codePrimitiveInFlightRef.current.add(request.key);
        void renderCodeFrameForItem({
          item,
          width,
          height,
          recordingFrame: usableRecordingFrame,
          recordingFrameKey,
        })
          .then((result) => {
            if (!result) return;
            cache.set(result.key, result.bitmap);
            codePrimitiveOrderRef.current.push(result.key);
            while (codePrimitiveOrderRef.current.length > CODE_FRAME_CACHE_LIMIT) {
              const evicted = codePrimitiveOrderRef.current.shift();
              if (!evicted) break;
              const bitmap = cache.get(evicted);
              cache.delete(evicted);
              if (bitmap && 'close' in bitmap) {
                (bitmap as ImageBitmap).close();
              }
            }
            scheduleRenderRef.current();
          })
          .catch(() => {
            // A failed primitive stays blank in preview; export logs its own error.
          })
          .finally(() => {
            codePrimitiveInFlightRef.current.delete(request.key);
          });
      }
      return inputFrameKeys;
    },
    [enqueueTraceProgramFrame, motionPrograms, releaseTraceProgramFrame, tracePrograms],
  );

  useEffect(() => {
    return () => {
      traceProgramGenerationRef.current += 1;
      const frames = new Set<CanvasImageSource>([
        ...traceProgramFramesRef.current.values(),
        ...traceProgramFrameFallbacksRef.current.values(),
      ]);
      for (const frame of frames) disposeTraceProgramFrame(frame);
      traceProgramFramesRef.current.clear();
      traceProgramFrameFallbacksRef.current.clear();
      traceProgramPendingRequestsRef.current.clear();
      traceProgramActiveClipsRef.current.clear();
      traceProgramFailedFramesRef.current.clear();
      traceProgramOrderRef.current.length = 0;
    };
  }, [tracePrograms]);

  useEffect(() => {
    return () => {
      for (const bitmap of codePrimitiveFramesRef.current.values()) {
        if ('close' in bitmap) (bitmap as ImageBitmap).close();
      }
      codePrimitiveFramesRef.current.clear();
      codePrimitiveInFlightRef.current.clear();
      codePrimitiveOrderRef.current.length = 0;
      motionProgramGenerationRef.current += 1;
      for (const bitmap of motionProgramFramesRef.current.values()) {
        if ('close' in bitmap) (bitmap as ImageBitmap).close();
      }
      motionProgramFramesRef.current.clear();
      motionProgramInFlightRef.current.clear();
      motionProgramOrderRef.current.length = 0;
      disposeCodePrimitiveRuntime();
    };
  }, []);

  const attachVideoRef = useCallback(
    (video: HTMLVideoElement | null) => {
      videoRef.current = video;
      onVideoElement?.(video);
    },
    [onVideoElement],
  );

  const canvasDims = useMemo(
    () => studioCanvasDims(styling.aspectRatio),
    [styling.aspectRatio],
  );
  const selectedTimelineClip = useSelectedClip();
  const timelineZooms = useMemo(
    () => tracks
      ? extractZoomsFromTracks(tracks.filter((track) => track.visible), cuts ?? [])
      : zooms,
    [tracks, cuts, zooms],
  );
  const renderOverlays = overlays ?? [];

  const [videoLoaded, setVideoLoaded] = useState(false);
  const [clipAssetRevision, setClipAssetRevision] = useState(0);
  const [activeVideoAspect, setActiveVideoAspect] = useState(16 / 9);
  const activeVideoAspectRef = useRef(activeVideoAspect);
  activeVideoAspectRef.current = activeVideoAspect;
  const [selectedClipActive, setSelectedClipActive] = useState(() => {
    const selected = selectedTimelineClip;
    const time = timelineStore.getState().currentTimeMs;
    return Boolean(
      selected &&
      isCanvasTransformableClip(selected.clip, selected.track) &&
      selected.track.visible &&
      time >= selected.clip.startMs &&
      time < selected.clip.startMs + selected.clip.durationMs,
    );
  });
  const lastEmittedTimeRef = useRef(0);
  const currentTimeRef = useRef(timelineStore.getState().currentTimeMs);
  const frameClockRef = useRef<number | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // The playhead and the element live on different axes: the store is
  // composition time, `<video>.currentTime` is source time. These refs exist so
  // the 60fps loop and the muxer-facing code can read the current cut list
  // without re-subscribing.
  const cutsRef = useRef<StudioCut[]>(cuts ?? []);
  cutsRef.current = cuts ?? [];
  const overlaysRef = useRef<StudioOverlay[]>(renderOverlays);
  overlaysRef.current = renderOverlays;
  const tracksRef = useRef<TimelineTrack[]>(tracks ?? []);
  tracksRef.current = tracks ?? [];
  const endedRef = useRef(false);
  const audioMixerRef = useRef<StudioAudioMixer | null>(null);

  // Clean up audio mixer on unmount
  useEffect(() => {
    return () => {
      audioMixerRef.current?.dispose();
      audioMixerRef.current = null;
    };
  }, []);

  const clipTransformPreviewRef = useRef<StudioComposeInput['clipTransformPreview']>(null);
  const selectedGizmoRef = useRef<{
    clip: TimelineTrack['clips'][number];
    track: TimelineTrack;
    geometry: StudioClipCanvasGeometry;
  } | null>(null);

  useEffect(() => {
    const selected = selectedTimelineClip;
    const evaluateActive = (timeMs: number) => {
      const next = Boolean(
        selected &&
        isCanvasTransformableClip(selected.clip, selected.track) &&
        selected.track.visible &&
        timeMs >= selected.clip.startMs &&
        timeMs < selected.clip.startMs + selected.clip.durationMs,
      );
      setSelectedClipActive((current) => current === next ? current : next);
    };
    evaluateActive(timelineStore.getState().currentTimeMs);
    return timelineStore.subscribeTime(evaluateActive);
  }, [
    selectedTimelineClip?.clip.id,
    selectedTimelineClip?.clip.itemType,
    selectedTimelineClip?.clip.startMs,
    selectedTimelineClip?.clip.durationMs,
    selectedTimelineClip?.track.visible,
    selectedTimelineClip?.track.type,
  ]);

  useEffect(() => {
    clipTransformPreviewRef.current = null;
  }, [selectedTimelineClip?.clip.id]);

  // The numbers/texture inputs the render loop reads. Stored in refs so prop
  // changes never tear down and re-create the animation loop.
  const renderInputsRef = useRef({
    styling,
    zooms: timelineZooms,
    captions,
    effects: effects ?? [],
    overlays: renderOverlays,
    videoCrop,
  });
  renderInputsRef.current = {
    styling,
    zooms: timelineZooms,
    captions,
    effects: effects ?? [],
    overlays: renderOverlays,
    videoCrop,
  };

  // ── Overlay asset loading ──────────────────────────────────────────────────
  useEffect(() => {
    const list = renderOverlays;
    const assets = overlayAssetsRef.current;
    const videos = overlayVideoRefs.current;
    const activeIds = new Set<string>();

    for (const overlay of list) {
      activeIds.add(overlay.id);
      if (assets.has(overlay.id)) continue;

      const url = studioOverlayMediaUrl(overlay.id);
      if (overlay.kind === 'image') {
        const image = new Image();
        image.onload = () => {
          if (image.naturalWidth > 0) {
            assets.set(overlay.id, {
              element: image,
              width: image.naturalWidth,
              height: image.naturalHeight,
            });
            setClipAssetRevision((revision) => revision + 1);
          }
        };
        image.src = url;
      } else {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.loop = true;
        video.preload = 'auto';
        video.onloadedmetadata = () => {
          if (video.videoWidth > 0) {
            assets.set(overlay.id, {
              element: video,
              width: video.videoWidth,
              height: video.videoHeight,
            });
            setClipAssetRevision((revision) => revision + 1);
          }
        };
        video.src = url;
        videos.set(overlay.id, video);
      }
    }

    // Drop assets for overlays that no longer exist.
    for (const id of [...assets.keys()]) {
      if (!activeIds.has(id)) assets.delete(id);
    }
    for (const [id, video] of videos) {
      if (!activeIds.has(id)) {
        video.pause();
        video.src = '';
        videos.delete(id);
      }
    }
  }, [renderOverlays]);

  useEffect(() => {
    if (!liveCameraStream) {
      const previous = liveCameraVideoRef.current;
      previous?.pause();
      if (previous) previous.srcObject = null;
      liveCameraVideoRef.current = null;
      if (liveCameraAssetId) clipAssetsRef.current.delete(liveCameraAssetId);
      return;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = liveCameraStream;
    liveCameraVideoRef.current = video;
    const updateAsset = () => {
      if (video.videoWidth <= 0 || liveCameraVideoRef.current !== video) return;
      if (!liveCameraAssetId) return;
      clipAssetsRef.current.set(liveCameraAssetId, {
        element: video,
        width: video.videoWidth,
        height: video.videoHeight,
      });
      setClipAssetRevision((revision) => revision + 1);
    };
    video.addEventListener('loadedmetadata', updateAsset, { once: true });
    video.addEventListener('loadeddata', updateAsset, { once: true });
    void video.play().then(updateAsset).catch(() => {});

    return () => {
      video.pause();
      video.srcObject = null;
      if (liveCameraVideoRef.current === video) liveCameraVideoRef.current = null;
      if (liveCameraAssetId) clipAssetsRef.current.delete(liveCameraAssetId);
    };
  }, [liveCameraAssetId, liveCameraStream, mediaAssets]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (liveVideoStream) {
      video.srcObject = liveVideoStream;
      void video.play().catch(() => {});
    } else if (video.srcObject) {
      video.pause();
      video.srcObject = null;
    }
  }, [liveVideoStream, videoUrl]);

  // Load the media-pool sources referenced by multi-track clips.
  useEffect(() => {
    const activeIds = new Set(mediaAssets.map((asset) => asset.id));
    for (const asset of mediaAssets) {
      if (clipAssetsRef.current.has(asset.id)) continue;
      const url = studioMediaAssetUrl(asset.id);
      if (asset.kind === 'image') {
        const image = new Image();
        image.onload = () => {
          if (image.naturalWidth) {
            clipAssetsRef.current.set(asset.id, { element: image, width: image.naturalWidth, height: image.naturalHeight });
            setClipAssetRevision((revision) => revision + 1);
          }
        };
        image.src = url;
      } else if (asset.kind === 'video') {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.onloadedmetadata = () => {
          if (video.videoWidth) {
            clipAssetsRef.current.set(asset.id, { element: video, width: video.videoWidth, height: video.videoHeight });
            setClipAssetRevision((revision) => revision + 1);
          }
        };
        video.src = url;
        clipVideosRef.current.set(asset.id, video);
      }
    }
    for (const id of [...clipAssetsRef.current.keys()]) {
      if (!activeIds.has(id)) clipAssetsRef.current.delete(id);
    }
    for (const [id, video] of clipVideosRef.current) {
      if (!activeIds.has(id)) { video.pause(); video.src = ''; clipVideosRef.current.delete(id); }
    }
  }, [mediaAssets]);

  // Give each video placement its own decoder. A transition can need two
  // frames from the same source at once, and sharing one HTMLVideoElement
  // would make those clips seek over each other.
  useEffect(() => {
    const activeClipIds = new Set<string>();
    const assetById = new Map<string, StudioMediaAsset>();
    for (const asset of mediaAssets) assetById.set(asset.id, asset);
    const transitionParticipantIds = new Set(
      (tracks ?? [])
        .filter((track) => track.type === 'transitions')
        .flatMap((track) => track.clips.flatMap((clip) => [
          clip.payload?.fromClipId,
          clip.payload?.toClipId,
        ]))
        .filter((clipId): clipId is string => Boolean(clipId)),
    );

    if (isMultiTrack) {
      for (const track of tracks ?? []) {
        if (track.type !== 'video') continue;
        for (const clip of track.clips) {
          if (!transitionParticipantIds.has(clip.id)) continue;
          const assetId = clip.payload?.mediaAssetId;
          const asset = assetId ? assetById.get(assetId) : undefined;
          const sourceUrl = asset?.kind === 'video'
            ? studioMediaAssetUrl(asset.id)
            : !assetId && track.id === 'track-video'
              ? videoUrl
              : null;
          if (!sourceUrl) continue;

          activeClipIds.add(clip.id);
          const existing = clipInstanceVideosRef.current.get(clip.id);
          if (existing && clipInstanceSourcesRef.current.get(clip.id) === sourceUrl) continue;
          if (existing) {
            existing.pause();
            existing.src = '';
            clipInstanceVideosRef.current.delete(clip.id);
            clipInstanceAssetsRef.current.delete(clip.id);
          }

          const video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.preload = 'auto';
          video.onloadedmetadata = () => {
            if (clipInstanceVideosRef.current.get(clip.id) !== video || video.videoWidth <= 0) return;
            // A decoder frame already owns this clip; keep it until released.
            if (installedWebCodecsFramesRef.current.has(clip.id)) return;
            clipInstanceAssetsRef.current.set(clip.id, {
              element: video,
              width: video.videoWidth,
              height: video.videoHeight,
            });
            setClipAssetRevision((revision) => revision + 1);
          };
          clipInstanceVideosRef.current.set(clip.id, video);
          clipInstanceSourcesRef.current.set(clip.id, sourceUrl);
          video.src = sourceUrl;
        }
      }
    }

    for (const [clipId, video] of clipInstanceVideosRef.current) {
      if (activeClipIds.has(clipId)) continue;
      video.pause();
      video.src = '';
      clipInstanceVideosRef.current.delete(clipId);
      clipInstanceSourcesRef.current.delete(clipId);
      clipInstanceAssetsRef.current.delete(clipId);
    }
  }, [tracks, mediaAssets, videoUrl, isMultiTrack]);

  // ── Play / pause sync for overlay videos ──────────────────────────────────
  useEffect(() => {
    for (const video of overlayVideoRefs.current.values()) {
      if (isPlaying) void video.play().catch(() => {});
      else video.pause();
    }
  }, [isPlaying]);

  // ── Reset the local clock when the source changes ─────────────────────────
  // Loading a different take swaps the `<video>` element; without this the next
  // frame would read a stale composition time and immediately seek away.
  useEffect(() => {
    currentTimeRef.current = timelineStore.getState().currentTimeMs;
    lastEmittedTimeRef.current = 0;
    endedRef.current = false;
  }, [videoUrl]);

  // ── Delta-clock playback loop for blank canvases (no video source) ─────────
  useEffect(() => {
    if (!isPlaying || videoUrl || isMultiTrack) return;

    let animId: number;
    let lastTick = performance.now();

    const tick = (now: number) => {
      const delta = now - lastTick;
      lastTick = now;
      const targetDuration = playbackDurationMs || 30000;
      // FIX: Apply playback rate to delta for blank canvas
      // Otherwise blank canvas ignores speed control
      const scaledDelta = delta * playbackRateRef.current;
      const nextTime = currentTimeRef.current + scaledDelta;

      if (nextTime >= targetDuration) {
        currentTimeRef.current = targetDuration;
        onTimeUpdate?.(targetDuration);
        onEnded?.();
      } else {
        currentTimeRef.current = nextTime;
        onTimeUpdate?.(nextTime);
        animId = requestAnimationFrame(tick);
      }
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, videoUrl, isMultiTrack, playbackDurationMs, onTimeUpdate, onEnded]);

  // ── Sync the hidden video (and overlay videos) to the playhead ────────────
  // In multi-track mode the render loop owns all video seeking, so this effect
  // only handles the legacy (single-track) path.  Skipping multi-track here
  // prevents two concurrent seek paths from fighting over the same media
  // elements, which causes visible flicker.
  useEffect(() => {
    const syncVideoTime = (compMs: number) => {
      currentTimeRef.current = compMs;
      // In multi-track mode the render loop manages all media elements.
      if (isMultiTrackRef.current) return;
      if (liveVideoStream) return;

      // The store seeks in composition time; the media elements need source
      // time. `sourceFromComp` also guarantees we never land inside a cut.
      const sourceMs = sourceFromComp(compMs, cutsRef.current);
      const targetSec = sourceMs / 1000;
      if (!Number.isFinite(targetSec) || targetSec < 0) return;

      // An overlay's media clock starts at its own `startMs`, not at zero.
      for (const overlay of overlaysRef.current) {
        const video = overlayVideoRefs.current.get(overlay.id);
        if (!video) continue;
        const offsetSec = (sourceMs - overlay.startMs) / 1000;
        if (offsetSec < 0) {
          video.pause();
          continue;
        }
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const desiredSec =
          duration > 0 ? Math.min(offsetSec, Math.max(0, duration - 0.05)) : offsetSec;
        if (
          Math.abs(video.currentTime - desiredSec) >
          PLAYBACK_SEEK_TOLERANCE_MS / 1000
        ) {
          try {
            video.currentTime = desiredSec;
          } catch {
            // Overlay may not be seekable yet; the next tick retries.
          }
        }
      }

      const video = videoRef.current;
      if (!video || !videoLoaded) return;
      const diff = Math.abs(video.currentTime * 1000 - sourceMs);
      if (!isPlayingRef.current) {
        if (diff > 50) video.currentTime = targetSec;
        return;
      }
      if (diff > PLAYBACK_SEEK_TOLERANCE_MS) video.currentTime = targetSec;
    };

    syncVideoTime(timelineStore.getState().currentTimeMs);
    return timelineStore.subscribeTime(syncVideoTime);
  }, [videoLoaded, liveVideoStream]);

  // ── WebCodecs preview frame sources ──────────────────────────────────────
  // Created once per mount and disposed with the canvas. Sources themselves are
  // created lazily inside the render loop, only for clips at the playhead.
  useEffect(() => {
    if (!isWebCodecsPreviewEnabled() || !hasWebCodecsSupport()) return undefined;
    const manager = new WebCodecsFrameSourceManager({
      onFrameReady: () => scheduleRenderRef.current(),
    });
    webCodecsRef.current = manager;
    return () => {
      manager.dispose();
      webCodecsRef.current = null;
      installedWebCodecsFramesRef.current.clear();
      webCodecsDrawFramesRef.current.clear();
    };
  }, []);

  // ── Main 60fps render loop (delegates to the compose module) ──────────────
  useEffect(() => {
    let animId: number | null = null;
    let disposed = false;

    const scheduleRender = () => {
      if (disposed || document.hidden || animId !== null) return;
      animId = requestAnimationFrame(render);
    };
    scheduleRenderRef.current = scheduleRender;

    const render = (now: number) => {
      animId = null;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || disposed || document.hidden) return;

      const { styling: style, zooms: z, captions: c, effects: fx, overlays: ov, videoCrop: vc } =
        renderInputsRef.current;
      const activeCuts = cutsRef.current;
      const video = videoRef.current;
      const ready = Boolean(video && video.readyState >= 2);

      // Legacy takes use the recording element as their clock. Real Editor
      // projects use composition time as the clock, then seek each active
      // source clip independently. This keeps gaps, overlaps and clips longer
      // than the original recording on the same playhead.
      let sourceMs: number;
      let compMs: number;

      if (isMultiTrackRef.current) {
        if (isPlayingRef.current) {
          const previousFrame = frameClockRef.current ?? now;
          const elapsed = Math.max(0, Math.min(100, now - previousFrame));
          const rate = Number.isFinite(playbackRateRef.current)
            ? Math.max(0.1, playbackRateRef.current)
            : 1;
          currentTimeRef.current = Math.min(
            playbackDurationMs ?? Infinity,
            currentTimeRef.current + elapsed * rate,
          );
          frameClockRef.current = now;
        } else {
          frameClockRef.current = null;
        }
        compMs = currentTimeRef.current;
        sourceMs = sourceFromComp(compMs, activeCuts);
      } else if (ready && video) {
        frameClockRef.current = null;
        sourceMs = video.currentTime * 1000;

        // The element is the playback clock, so skipping a cut means jumping it
        // past the excised range. Without this the export shortens but the
        // preview holds a frozen frame.
        if (isPlayingRef.current) {
          const cut = cutAt(sourceMs, activeCuts);
          if (cut) {
            video.currentTime = cut.endMs / 1000;
            sourceMs = cut.endMs;
          }
        }

        compMs = compFromSource(sourceMs, activeCuts);
        currentTimeRef.current = compMs;
      } else {
        compMs = currentTimeRef.current;
        sourceMs = sourceFromComp(compMs, activeCuts);
      }

      if (
        isPlayingRef.current &&
        Math.abs(compMs - lastEmittedTimeRef.current) >= 16
      ) {
        lastEmittedTimeRef.current = compMs;
        onTimeUpdate?.(compMs);
      }

      // A trailing cut ends the composition before the file does, so the
      // element's own `ended` event is not enough.
      const compositionEnd = playbackDurationMs ?? 0;
      if (
        isPlayingRef.current &&
        compositionEnd > 0 &&
        compMs >= compositionEnd - 1
      ) {
        if (!endedRef.current) {
          endedRef.current = true;
          video?.pause();
          onEnded?.();
        }
      } else if (compositionEnd > 0 && compMs < compositionEnd - 1) {
        endedRef.current = false;
      }

      const target = vc
        ? { ...IDLE_CAMERA }
        : computeCameraTarget({
            zooms: z,
            timeMs: sourceMs,
            zoomIntensity: style.zoomIntensity,
          });
      // Use measured frame delta for frame-rate-independent camera smoothing.
      // On 120 Hz displays this prevents the camera from moving twice as fast.
      const previousFrame = cameraPrevFrameRef.current ?? now;
      const frameDeltaMs = Math.max(1, Math.min(100, now - previousFrame));
      cameraPrevFrameRef.current = now;
      cameraRef.current = stepCameraWithDelta(
        cameraRef.current,
        target,
        style.cameraEasing,
        frameDeltaMs,
      );
      // Timeline zoom clips drive a *canvas* camera: the finished frame
      // (wallpaper, window, captions) scales and pans, not the source video.
      canvasCameraRef.current = stepCameraWithDelta(
        canvasCameraRef.current,
        target,
        style.cameraEasing,
        frameDeltaMs,
      );

      let glow = glowRef.current;
      if (!glow || glow.width !== canvas.width || glow.height !== canvas.height) {
        const gradient = ctx.createRadialGradient(
          canvas.width * 0.5,
          canvas.height * 0.5,
          100,
          canvas.width * 0.5,
          canvas.height * 0.5,
          canvas.width * 0.65,
        );
        gradient.addColorStop(0, 'rgba(99, 102, 241, 0.18)');
        gradient.addColorStop(1, 'rgba(99, 102, 241, 0)');
        glow = { width: canvas.width, height: canvas.height, value: gradient };
        glowRef.current = glow;
      }

      const evaluatedTimeline = evaluateEditorTimeline(tracksRef.current, compMs);

      // ── Decoder frames ─────────────────────────────────────────────────────
      // A clip switches to its decoded frame the moment one exists. Clips
      // without an asset (legacy recordings), clips whose asset this build
      // cannot decode, and clips whose first frame has not arrived yet all keep
      // painting from their `<video>` element.
      const webCodecsManager = webCodecsRef.current;
      if (webCodecsManager) {
        const activeClipRefs: ActiveVideoClip[] = [];
        for (const item of evaluatedTimeline.video) {
          if (item.itemType !== 'video') continue;
          const assetId = item.clip.payload?.mediaAssetId;
          if (!assetId) continue;
          activeClipRefs.push({
            clipId: item.clip.id,
            assetId,
            sourceTimeMs: item.sourceTimeMs,
          });
        }

        const { frames, removedClipIds } = webCodecsManager.update(activeClipRefs);
        const drawFrames = webCodecsDrawFramesRef.current;
        const installed = installedWebCodecsFramesRef.current;
        drawFrames.clear();

        for (const clip of activeClipRefs) {
          const frame = frames.get(clip.clipId);
          if (!frame) continue;
          if (frame.displayWidth > 0 && frame.displayHeight > 0) {
            clipInstanceAssetsRef.current.set(clip.clipId, {
              element: frame,
              width: frame.displayWidth,
              height: frame.displayHeight,
            });
          }
          installed.set(clip.clipId, frame);
          drawFrames.set(clip.clipId, {
            frame,
            sourceTimeMs: clip.sourceTimeMs,
          });
          // The element is no longer the source of this clip's pixels.
          const element = clipInstanceVideosRef.current.get(clip.clipId);
          if (element && !element.paused) element.pause();
        }

        for (const clipId of removedClipIds) {
          const previous = installed.get(clipId);
          installed.delete(clipId);
          if (!previous) continue;
          // Only drop the entry if it is still the frame this manager owns.
          if (clipInstanceAssetsRef.current.get(clipId)?.element !== previous) continue;
          // Hand the clip back to its `<video>` element rather than leaving a
          // closed frame installed for the rest of this tick.
          const element = clipInstanceVideosRef.current.get(clipId);
          if (element && element.videoWidth > 0) {
            clipInstanceAssetsRef.current.set(clipId, {
              element,
              width: element.videoWidth,
              height: element.videoHeight,
            });
          } else {
            clipInstanceAssetsRef.current.delete(clipId);
          }
        }
      }

      const nextVideoAspect = activeVideoAspectAtTime(
        tracksRef.current,
        compMs,
        clipAssetsRef.current,
        mediaAssets,
        video,
        vc,
        evaluatedTimeline,
      );
      if (Math.abs(activeVideoAspectRef.current - nextVideoAspect) > 0.001) {
        activeVideoAspectRef.current = nextVideoAspect;
        setActiveVideoAspect(nextVideoAspect);
      }

      // ── Audio playback ──────────────────────────────────────────────
      if (isMultiTrackRef.current && evaluatedTimeline.audio.length > 0) {
        if (!audioMixerRef.current) {
          audioMixerRef.current = new StudioAudioMixer();
        }
        const rate = Number.isFinite(playbackRateRef.current)
          ? Math.max(0.1, playbackRateRef.current)
          : 1;
        audioMixerRef.current.sync({
          clips: evaluatedTimeline.audio,
          tracks: tracksRef.current,
          compMs,
          playing: isPlayingRef.current,
          rate,
        });
      } else if (audioMixerRef.current) {
        audioMixerRef.current.pause();
      }

      const activeSharedVideoAssetIds = new Set<string>();
      const activeVideoClipIds = new Set<string>();
      for (const item of evaluatedTimeline.video) {
        if (item.itemType !== 'video') continue;
        const assetId = item.clip.payload?.mediaAssetId;
        activeVideoClipIds.add(item.clip.id);
        const isRecordedSource = !assetId && item.track.id === 'track-video';
        const clipInstance = clipInstanceAssetsRef.current.get(item.clip.id);
        const sharedAsset = assetId
          ? clipAssetsRef.current.get(assetId)
          : undefined;
        const media = assetId
          ? clipInstance?.element ?? sharedAsset?.element
          : isRecordedSource
            ? clipInstance?.element ?? video
            : undefined;
        if (!(media instanceof HTMLVideoElement) || !(media.duration > 0)) continue;
        // Shared asset elements are valid playback sources for clips that do
        // not yet have (or do not need) a per-clip decoder. Keep only those
        // shared sources playing; transition instances use their own elements.
        if (assetId && !clipInstance && sharedAsset?.element === media) {
          activeSharedVideoAssetIds.add(assetId);
        }
        // Match the timeline evaluator's instantaneous rate for time-remapped
        // clips. Transition participants use the evaluator's half-speed
        // transition mapping instead of their regular clip-local speed curve.
        const sourceRate = item.transition
          ? item.clip.durationMs > 0 && item.clip.sourceDurationMs > 0
            ? item.clip.sourceDurationMs / item.clip.durationMs
            : item.clip.payload?.speed ?? 1
          : speedMultiplierAtMs(item.clip, item.localTimeMs);
        const effectiveRate = sourceRate * playbackRateRef.current * (item.transition ? 0.5 : 1);
        const clampedRate = Number.isFinite(effectiveRate) && effectiveRate > 0
          ? Math.max(0.0625, Math.min(16, effectiveRate))
          : 1;
        // Only update playbackRate when it actually changes. Setting it every
        // frame forces the decoder to reconfigure, causing visible flicker.
        if (Math.abs(media.playbackRate - clampedRate) > 0.01) {
          media.playbackRate = clampedRate;
        }
        const seekTo = Math.max(
          0,
          Math.min(item.sourceTimeMs / 1000, Math.max(0, media.duration - 0.05)),
        );
        // During playback, let the video element advance on its own instead of
        // seeking every frame. Seeking a playing video forces the decoder to
        // discard frames, causing visible flicker. Correct only meaningful
        // drift, and wait for any in-progress seek to finish.
        const shouldPlay = isPlayingRef.current;
        const seekDiff = Math.abs(media.currentTime - seekTo);
        if (!shouldPlay && !media.seeking && seekDiff > 0.08) {
          media.currentTime = seekTo;
        }
        if (shouldPlay && media.paused) {
          // On initial play or after a pause, seek to the correct position
          media.currentTime = seekTo;
          void media.play().catch(() => {});
        } else if (
          shouldPlay &&
          shouldSeekForPlaybackDrift(seekDiff * 1000, media.seeking)
        ) {
          // Let normal decoder cadence run, but recover after a dropped/stalled
          // clip rather than allowing its frame to stay behind indefinitely.
          media.currentTime = seekTo;
        }
        if (!shouldPlay && !media.paused) media.pause();
      }
      for (const [assetId, media] of clipVideosRef.current) {
        if (
          shouldPauseSharedVideo(assetId, activeSharedVideoAssetIds) &&
          !media.paused
        ) {
          media.pause();
        }
      }
      for (const [clipId, media] of clipInstanceVideosRef.current) {
        if (!activeVideoClipIds.has(clipId) && !media.paused) media.pause();
      }

      const codePrimitiveInputFrameKeys = prefetchCodePrimitiveFrames(
        evaluatedTimeline,
        canvas.width,
        canvas.height,
      );

      const input: StudioComposeInput = {
        width: canvas.width,
        height: canvas.height,
        styling: style,
        // Composition children (captions, effects, overlays, zooms) are authored
        // in source time, so that is the axis the compose pass receives.
        timeMs: sourceMs,
        video: video,
        videoReady: ready,
        camera: IDLE_CAMERA,
        canvasCamera: canvasCameraRef.current,
        effects: fx,
        captions: c,
        overlays: ov,
        overlayAssets: overlayAssetsRef.current,
        videoCrop: vc,
        glowGradient: glow.value,
        tracks: tracksRef.current,
        evaluatedTimeline,
        clipAssets: clipAssetsRef.current,
        clipInstances: clipInstanceAssetsRef.current,
        codePrimitiveFrames: codePrimitiveFramesRef.current,
        traceProgramFrames: traceProgramFramesRef.current,
        traceProgramFrameFallbacks: traceProgramFrameFallbacksRef.current,
        tracePrograms,
        motionProgramFrames: motionProgramFramesRef.current,
        motionPrograms,
        codePrimitiveInputFrameKeys,
        compTimeMs:
          !isPlayingRef.current &&
          !video &&
          !tracksRef.current.some((t) => t.type === 'video' && t.clips.length > 0) &&
          ov.length === 0 &&
          isGenerativeBackground(style.background)
            ? now
            : compMs,
        clipTransformPreview: clipTransformPreviewRef.current,
        drawWindowChrome: (chromeCtx, frame) => {
          const deviceFrame = style.deviceFrame;
          if (deviceFrame && deviceFrame.type !== 'none') {
            drawDeviceFrameHeader(chromeCtx, {
              frame: deviceFrame,
              winX: frame.x,
              winY: frame.y,
              winW: frame.width,
              winH: frame.height,
              headerH: frame.headerHeight,
              radius: frame.radius,
            });
            drawDeviceFrameFooter(chromeCtx, {
              frame: deviceFrame,
              winX: frame.x,
              winY: frame.y,
              winW: frame.width,
              winH: frame.height,
              headerH: frame.headerHeight,
              radius: frame.radius,
            });
          } else {
            drawStudioWindowChrome(chromeCtx, frame);
          }
        },
      };
      renderStudioFrame(ctx, input);

      const camBlur = computeCameraMotionBlur(
        prevCameraRef.current,
        cameraRef.current,
        canvas.width,
        canvas.height,
      );
      if (camBlur && isPlayingRef.current) {
        renderGpuEffectPass(ctx, {
          type: 'motion-blur',
          intensity: camBlur.intensity,
          frame: computeStudioCanvasFrame(
            canvas.width,
            canvas.height,
            style,
            canvas.width / Math.max(1, canvas.height),
          ),
          timeMs: compMs,
          params: {
            distance: camBlur.distance,
            angle: camBlur.angle,
            samples: camBlur.samples,
          },
        });
      }
      prevCameraRef.current = { ...cameraRef.current };

      // ── 7. Intro & Outro Motion Cards Rendering ──────────────────────────────
      const totalDur =
        playbackDurationMs ||
        (video && video.duration ? video.duration * 1000 : 30000);

      if (showMotionCards && style.introCard?.enabled) {
        drawMotionCard(ctx, {
          card: style.introCard,
          cardType: 'intro',
          currentTimeMs: compMs,
          totalDurationMs: totalDur,
          cw: canvas.width,
          ch: canvas.height,
        });
      }

      if (showMotionCards && style.outroCard?.enabled) {
        drawMotionCard(ctx, {
          card: style.outroCard,
          cardType: 'outro',
          currentTimeMs: compMs,
          totalDurationMs: totalDur,
          cw: canvas.width,
          ch: canvas.height,
        });
      }

      const cameraIsMoving =
        Math.abs(cameraRef.current.scale - target.scale) > 0.0005 ||
        Math.abs(cameraRef.current.panX - target.panX) > 0.0005 ||
        Math.abs(cameraRef.current.panY - target.panY) > 0.0005;
      if (
        isPlayingRef.current ||
        liveVideoStream ||
        liveCameraStream ||
        isGenerativeBackground(style.background) ||
        cameraIsMoving
      ) {
        scheduleRender();
      }
    };

    const unsubscribeTime = timelineStore.subscribeTime((timeMs) => {
      currentTimeRef.current = timeMs;
      scheduleRender();
    });
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animId !== null) cancelAnimationFrame(animId);
        animId = null;
      } else {
        scheduleRender();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const mediaElements = new Set<HTMLVideoElement>([
      ...(videoRef.current ? [videoRef.current] : []),
      ...clipVideosRef.current.values(),
      ...clipInstanceVideosRef.current.values(),
      ...overlayVideoRefs.current.values(),
    ]);
    for (const media of mediaElements) {
      media.addEventListener('seeked', scheduleRender);
      media.addEventListener('loadeddata', scheduleRender);
    }

    scheduleRender();
    return () => {
      disposed = true;
      scheduleRenderRef.current = () => {};
      if (animId !== null) cancelAnimationFrame(animId);
      unsubscribeTime();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      for (const media of mediaElements) {
        media.removeEventListener('seeked', scheduleRender);
        media.removeEventListener('loadeddata', scheduleRender);
      }
    };
  }, [
    captions,
    clipAssetRevision,
    cuts,
    effects,
    isMultiTrack,
    isPlaying,
    liveCameraStream,
    liveVideoStream,
    mediaAssets,
    motionPrograms,
    onEnded,
    onTimeUpdate,
    renderOverlays,
    playbackDurationMs,
    playbackRate,
    styling,
    tracks,
    tracePrograms,
    videoCrop,
    videoLoaded,
    videoUrl,
    zooms,
  ]);

  const handleCanvasPointerDown = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (isPlayingRef.current || event.button !== 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
    const compTime = timelineStore.getState().currentTimeMs;
    const evaluated = evaluateEditorTimeline(tracksRef.current, compTime);
    const frameAspect = activeVideoAspectAtTime(
      tracksRef.current,
      compTime,
      clipAssetsRef.current,
      mediaAssets,
      videoRef.current,
      videoCrop,
      evaluated,
    );
    let hit: { track: TimelineTrack; clip: TimelineTrack['clips'][number] } | null = null;

    // The highest painted active clip is the first hit candidate. Once
    // selected, the Trace gizmo owns transform drags and commits them as one
    // undo step.
    const activeVideoItems = evaluated.video;
    for (const item of [...activeVideoItems].reverse()) {
      const { track, clip } = item;
      const asset = clip.payload?.mediaAssetId
        ? clipAssetsRef.current.get(clip.payload.mediaAssetId)
        : undefined;
      const overlayAsset = track.type === 'overlays'
        ? overlayAssetsRef.current.get(clip.id)
        : undefined;
      const sourceWidth = asset?.width ?? overlayAsset?.width ?? (track.id === 'track-video' ? videoRef.current?.videoWidth : 0) ?? 0;
      const sourceHeight = asset?.height ?? overlayAsset?.height ?? (track.id === 'track-video' ? videoRef.current?.videoHeight : 0) ?? 0;
      if (sourceWidth <= 0 || sourceHeight <= 0) continue;
      const geometry = studioClipCanvasGeometry(
        clip,
        track,
        sourceWidth,
        sourceHeight,
        canvasDims,
        styling,
        videoCrop,
        frameAspect,
      );
      const localPoint = artboardToLocal(point, geometry.transform, geometry.origin);
      if (
        localPoint.x >= geometry.bbox.x &&
        localPoint.x <= geometry.bbox.x + geometry.bbox.width &&
        localPoint.y >= geometry.bbox.y &&
        localPoint.y <= geometry.bbox.y + geometry.bbox.height
      ) {
        hit = { track, clip };
        break;
      }
      if (hit) break;
    }

    // Hit-test overlay clips (images/videos placed on the canvas)
    if (!hit) {
      for (const item of [...evaluated.overlays].reverse()) {
        const { track, clip } = item;
        const isPrimitive = Boolean(clip.payload?.primitive);
        const asset = clip.payload?.mediaAssetId
          ? clipAssetsRef.current.get(clip.payload.mediaAssetId) ??
            mediaAssets.find((candidate) => candidate.id === clip.payload?.mediaAssetId)
          : overlayAssetsRef.current.get(clip.id);
        const sourceWidth = isPrimitive ? canvasDims.width : (asset?.width ?? 0);
        const sourceHeight = isPrimitive ? canvasDims.height : (asset?.height ?? 0);
        if (sourceWidth <= 0 || sourceHeight <= 0) continue;
        const geometry = studioClipCanvasGeometry(
          clip,
          track,
          sourceWidth,
          sourceHeight,
          canvasDims,
          styling,
          videoCrop,
          frameAspect,
        );
        const localPoint = artboardToLocal(point, geometry.transform, geometry.origin);
        if (
          localPoint.x >= geometry.bbox.x &&
          localPoint.x <= geometry.bbox.x + geometry.bbox.width &&
          localPoint.y >= geometry.bbox.y &&
          localPoint.y <= geometry.bbox.y + geometry.bbox.height
        ) {
          hit = { track, clip };
          break;
        }
      }
    }

    // Hit-test caption/text clips
    if (!hit) {
      for (const item of [...evaluated.captions].reverse()) {
        const { track, clip } = item;
        if (clip.itemType !== 'text') continue;
        const measured = measureTextClipBounds(clip);
        const geometry = studioClipCanvasGeometry(
          clip,
          track,
          measured.width,
          measured.height,
          canvasDims,
          styling,
          videoCrop,
          frameAspect,
        );
        const localPoint = artboardToLocal(point, geometry.transform, geometry.origin);
        if (
          localPoint.x >= geometry.bbox.x &&
          localPoint.x <= geometry.bbox.x + geometry.bbox.width &&
          localPoint.y >= geometry.bbox.y &&
          localPoint.y <= geometry.bbox.y + geometry.bbox.height
        ) {
          hit = { track, clip };
          break;
        }
      }
    }

    if (!hit) {
      timelineStore.setSelectedClipId(null);
      return;
    }
    timelineStore.setSelectedClipId(hit.clip.id);
    event.preventDefault();
  }, [canvasDims, styling, videoCrop, mediaAssets]);

  const selectedGizmo = (() => {
    const selected = selectedTimelineClip;
    if (!selectedClipActive || !selected || !selected.track.visible) return null;

    // Primitive clips render into a canvas-sized composition, so their gizmo
    // uses the same centered bounds as the renderer's transform matrix.
    const isPrimitive = Boolean(selected.clip.payload?.primitive);
    const isVisualClip = isCanvasTransformableClip(
      selected.clip,
      selected.track,
    );

    if (!isVisualClip) return null;

    let sourceWidth = 0;
    let sourceHeight = 0;
    const frameAspect = activeVideoAspect;

    if (isPrimitive) {
      sourceWidth = canvasDims.width;
      sourceHeight = canvasDims.height;
    } else if (selected.track.type === 'overlays' || selected.track.type === 'video') {
      // Media assets: image or video
      const asset = selected.clip.payload?.mediaAssetId
        ? clipAssetsRef.current.get(selected.clip.payload.mediaAssetId) ??
          mediaAssets.find((candidate) => candidate.id === selected.clip.payload?.mediaAssetId)
        : selected.track.type === 'overlays'
          ? overlayAssetsRef.current.get(selected.clip.id)
          : undefined;
      sourceWidth = asset?.width ?? (selected.track.id === 'track-video' ? videoRef.current?.videoWidth : 0) ?? 0;
      sourceHeight = asset?.height ?? (selected.track.id === 'track-video' ? videoRef.current?.videoHeight : 0) ?? 0;
    } else if (selected.track.type === 'captions' && selected.clip.itemType === 'text') {
      // Text bounds use the same resolved font as the text renderer.
      const measured = measureTextClipBounds(selected.clip);
      sourceWidth = measured.width;
      sourceHeight = measured.height;
    }

    if (sourceWidth <= 0 || sourceHeight <= 0) return null;

    const geometry = studioClipCanvasGeometry(
      selected.clip,
      selected.track,
      sourceWidth,
      sourceHeight,
      canvasDims,
      styling,
      videoCrop,
      frameAspect,
    );
    const rect = canvasRef.current?.getBoundingClientRect();
    return {
      ...selected,
      geometry,
      zoom: rect && rect.width > 0 ? rect.width / canvasDims.width : 1,
    };
  })();
  selectedGizmoRef.current = selectedGizmo
    ? {
        clip: selectedGizmo.clip,
        track: selectedGizmo.track,
        geometry: selectedGizmo.geometry,
      }
    : null;

  const getCanvasPoint = useCallback((clientX: number, clientY: number): GizmoPoint => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  }, []);

  const handleGizmoPreview = useCallback((preview: { transform: GizmoTransform; origin: GizmoPoint } | null) => {
    const selected = selectedGizmoRef.current;
    clipTransformPreviewRef.current = preview && selected
      ? {
          clipId: selected.clip.id,
          transform: clipTransformFromGizmo(preview.transform, preview.origin, selected.geometry),
        }
      : null;
  }, []);

  const handleGizmoCommit = useCallback((transform: GizmoTransform, origin: GizmoPoint) => {
    const selected = selectedGizmoRef.current;
    if (!selected) return;
    timelineStore.updateClip(
      selected.clip.id,
      {
        payload: {
          transform: clipTransformFromGizmo(transform, origin, selected.geometry),
        },
      },
      selected.track.id,
    );
  }, []);

  const aspectClass =
    styling.aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[640px]'
      : styling.aspectRatio === '1:1'
        ? 'aspect-square max-h-[580px]'
        : styling.aspectRatio === '4:3'
          ? 'aspect-[4/3] max-h-[580px]'
          : 'aspect-video max-h-[580px]';

  const hasVisualTimelineContent = tracks?.some(
    (track) =>
      track.visible &&
      (track.type === 'video' ||
        track.type === 'overlays' ||
        track.type === 'captions' ||
        track.type === 'effects') &&
      track.clips.some(
        (clip) =>
          currentTimeMs >= clip.startMs &&
          currentTimeMs < clip.startMs + clip.durationMs,
      ),
  ) ?? false;
  const showBlankPlaceholder =
    !videoUrl &&
    !liveVideoStream &&
    !hasVisualTimelineContent &&
    renderOverlays.length === 0;

  return (
    <div
      ref={containerRef}
      className={`relative w-full mx-auto flex items-center justify-center overflow-hidden rounded-xl bg-black/40 border border-border/40 shadow-2xl ${aspectClass}`}
    >
      {/* Native video source driving the canvas.
          Visually hidden rather than `display:none`: a display:none element is
          not guaranteed to produce paintable frames, which leaves the canvas
          black. `absolute` keeps it out of the layout flow. */}
      {(videoUrl || liveVideoStream) && (
        <video
          ref={attachVideoRef}
          src={liveVideoStream ? undefined : videoUrl ?? undefined}
          muted
          playsInline
          autoPlay={Boolean(liveVideoStream)}
          className="absolute h-px w-px opacity-0 pointer-events-none"
          onLoadedMetadata={() => {
            const v = videoRef.current;
            if (v) {
              setVideoLoaded(true);
              onDurationChange?.(
                safeDurationMs(v.duration * 1000, durationMs ?? 0),
              );
            }
          }}
          onError={() => {
            console.warn(
              '[StudioCanvas] Preview video failed to load.',
              videoUrl,
            );
          }}
          onEnded={onEnded}
        >
          <track kind="captions" />
        </video>
      )}

      {/* Render Canvas + Gizmo overlay */}
      <div className="relative w-full h-full flex items-center justify-center">
        <canvas
          ref={canvasRef}
          width={canvasDims.width}
          height={canvasDims.height}
          className="w-full h-full object-contain touch-none select-none cursor-crosshair"
          onPointerDown={handleCanvasPointerDown}
        />

        {selectedGizmo && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={{
              // Match the canvas's object-contain scaling so the gizmo overlay
              // aligns with the visual canvas content, not the full wrapper.
              width: '100%',
              height: '100%',
            }}
          >
            <div
              className="relative w-full h-full"
              style={{
                // Force the same aspect ratio so the inner div matches the
                // canvas's visual bounds after object-contain letterboxing.
                aspectRatio: `${canvasDims.width} / ${canvasDims.height}`,
              }}
            >
              <StudioCanvasTransformGizmo
                key={selectedGizmo.clip.id}
                bbox={selectedGizmo.geometry.bbox}
                transform={selectedGizmo.geometry.transform}
                origin={selectedGizmo.geometry.origin}
                zoom={selectedGizmo.zoom}
                disabled={isPlaying || selectedGizmo.track.locked}
                viewBox={{ width: canvasDims.width, height: canvasDims.height }}
                getCanvasPoint={getCanvasPoint}
                onPreview={handleGizmoPreview}
                onCommit={handleGizmoCommit}
              />
            </div>
          </div>
        )}
      </div>

      {/* Canvas Info Badge (Top-Right Corner) */}
      <div className="absolute top-3 right-3 bg-black/70 border border-border/40 rounded-lg px-2.5 py-1.5 backdrop-blur-sm shadow-lg z-10">
        <div className="flex items-center gap-3 text-xs font-mono">
          <div className="flex items-center gap-1 text-muted-foreground">
            <span className="text-primary/80 font-semibold">{canvasDims.width}</span>
            <span className="text-muted-foreground/60">×</span>
            <span className="text-primary/80 font-semibold">{canvasDims.height}</span>
          </div>
          <div className="w-px h-3 bg-border/40" />
          <div className="text-muted-foreground">
            <span className="text-primary/80 font-semibold">{styling.aspectRatio}</span>
          </div>
        </div>
      </div>

      {/* Placeholder when there is nothing to preview yet. */}
      {showBlankPlaceholder && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center"
          style={{
            background: isGenerativeBackground(styling.background)
              ? 'transparent'
              : styling.background.includes('gradient')
                ? styling.background
                : styling.background || '#090a0f',
          }}
        >
          <div className="w-full max-w-md p-8 rounded-2xl border-2 border-dashed border-border/40 bg-black/40 backdrop-blur-md flex flex-col items-center gap-3 shadow-2xl">
            <div className="p-3 rounded-full bg-primary/10 border border-primary/20 text-primary">
              <FilmIcon className="w-6 h-6" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold text-foreground">
                Empty Canvas
              </h3>
              <p className="text-xs text-muted-foreground/80 max-w-xs">
                Drag media or click{' '}
                <span className="text-primary font-bold">+</span> in the Content
                Panel on the left to add video, text, effects, or audio.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
