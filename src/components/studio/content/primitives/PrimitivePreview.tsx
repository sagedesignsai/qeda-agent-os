import { useEffect, useMemo, useRef } from 'react';
import type { PrimitiveManifest } from '@/lib/studio/primitives/manifest';
import { resolvePrimitiveVars } from '@/lib/studio/primitives/manifest';
import { materializePrimitive } from '@/lib/studio/primitives/materialize';
import { DEFAULT_STUDIO_STYLING } from '@/lib/studio/styling';
import type {
  TimelineClip,
  TimelineTrack,
  TrackType,
} from '@/lib/studio/types';
import { evaluateEditorTimeline } from '@/lib/studio/timeline/evaluate';
import { renderStudioFrame } from '@/lib/studio/render/frame-renderer';
import { IDLE_CAMERA } from '@/lib/studio/render/camera';
import { renderCodeFrameForItem } from '@/lib/studio/primitives/code/render';

const WIDTH = 384;
const HEIGHT = 216;
const TRACK_TYPES: readonly TrackType[] = [
  'video',
  'audio',
  'effects',
  'transitions',
  'captions',
  'overlays',
];

interface PrimitivePreviewProps {
  manifest: PrimitiveManifest;
  vars: Record<string, unknown>;
  className?: string;
}

function buildPreviewTracks(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown>,
): { tracks: TimelineTrack[]; timeMs: number } {
  const items =
    manifest.kind === 'recipe' || manifest.kind === 'template'
      ? (() => {
          const materialized = materializePrimitive(manifest, vars);
          return materialized.success ? materialized.primitive.items : [];
        })()
      : [
          {
            trackType: 'overlays' as const,
            itemType: 'primitive' as const,
            name: manifest.title,
            startMs: 0,
            durationMs: manifest.durationMs,
            payload: {
              primitive: {
                primitiveId: manifest.id,
                primitiveVersion: manifest.version,
                vars,
              },
            },
          },
        ];

  const tracks = TRACK_TYPES.map<TimelineTrack>((type) => ({
    id: `primitive-preview-${type}`,
    type,
    name: type,
    locked: false,
    visible: true,
    clips: [],
  }));
  const trackByType = new Map(tracks.map((track) => [track.type, track]));

  for (const [index, item] of items.entries()) {
    const track = trackByType.get(item.trackType);
    if (!track) continue;
    const clip: TimelineClip = {
      id: `primitive-preview-${index}`,
      trackId: track.id,
      itemType: item.itemType,
      name: item.name,
      startMs: item.startMs,
      durationMs: item.durationMs,
      sourceStartMs: 0,
      sourceDurationMs: item.durationMs,
      color: item.color,
      payload: item.payload,
    };
    track.clips.push(clip);
  }

  const firstVisual = items.find((item) => item.trackType !== 'audio');
  const localPreviewTime = firstVisual
    ? firstVisual.startMs +
      Math.min(500, Math.max(180, firstVisual.durationMs * 0.2))
    : 0;
  const timeMs = Math.min(
    Math.max(0, manifest.durationMs - 1),
    Math.max(0, localPreviewTime),
  );

  return { tracks, timeMs };
}

export function PrimitivePreview({
  manifest,
  vars,
  className,
}: PrimitivePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resolved = useMemo(
    () => resolvePrimitiveVars(manifest, vars).vars,
    [manifest, vars],
  );
  const key = useMemo(() => JSON.stringify(resolved), [resolved]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let disposed = false;
    const { tracks, timeMs } = buildPreviewTracks(manifest, resolved);
    const evaluatedTimeline = evaluateEditorTimeline(tracks, timeMs);

    const draw = (
      codePrimitiveFrames?: ReadonlyMap<string, CanvasImageSource>,
    ) => {
      if (disposed) return;
      renderStudioFrame(ctx, {
        width: WIDTH,
        height: HEIGHT,
        styling: DEFAULT_STUDIO_STYLING,
        timeMs,
        compTimeMs: timeMs,
        video: null,
        videoReady: false,
        camera: IDLE_CAMERA,
        effects: [],
        captions: [],
        overlays: [],
        overlayAssets: new Map(),
        tracks,
        evaluatedTimeline,
        codePrimitiveFrames,
      });
    };

    const codeItem = [
      ...evaluatedTimeline.overlays,
      ...evaluatedTimeline.effects,
      ...evaluatedTimeline.video,
      ...evaluatedTimeline.captions,
    ].find(
      (item) =>
        item.itemType === 'primitive' &&
        manifest.kind === 'code' &&
        item.clip.payload?.primitive?.primitiveId === manifest.id,
    );

    if (codeItem) {
      void renderCodeFrameForItem({
        item: codeItem,
        width: WIDTH,
        height: HEIGHT,
      })
        .then((frame) => {
          if (!frame) {
            draw();
            return;
          }
          if (disposed) {
            frame.bitmap.close();
            return;
          }
          draw(new Map([[frame.key, frame.bitmap]]));
          frame.bitmap.close();
        })
        .catch(() => draw());
    } else {
      draw();
    }

    return () => {
      disposed = true;
    };
  }, [manifest, resolved, key]);

  return (
    <div
      className={`overflow-hidden rounded-md border border-border/60 bg-black/30 ${className ?? ''}`}
    >
      <canvas
        ref={canvasRef}
        width={WIDTH}
        height={HEIGHT}
        aria-label={`Rendered preview of ${manifest.title}`}
        className="block aspect-video w-full object-contain"
      />
    </div>
  );
}
