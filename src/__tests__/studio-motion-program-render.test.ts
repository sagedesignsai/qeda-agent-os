import { createBlankMotionDocument } from '@/lib/motion/defaults';
import type { TimelineTrack } from '@/lib/studio/types';
import { DEFAULT_STUDIO_STYLING } from '@/lib/studio-types';
import { IDLE_CAMERA } from '@/lib/studio/render/camera';
import type { FrameProgram, PrimitiveDrawOp } from '@/lib/studio/render/display-list';
import { buildFrameProgram } from '@/lib/studio/render/program';
import { rasterize2D } from '@/lib/studio/render/rasterize-2d';
import { evaluateEditorTimeline } from '@/lib/studio/timeline/evaluate';
import {
  MOTION_PROGRAM_PRIMITIVE_ID,
  MOTION_PROGRAM_PRIMITIVE_VERSION,
  createMotionProgramClipPayload,
  createMotionProgramSnapshot,
  motionProgramFrameKey,
  motionProgramSnapshotDurationMs,
  prepareMotionProgramFrames,
  renderMotionProgramFrame,
  resolveMotionProgramFrameRequest,
} from '@/lib/studio/primitives/motion/render';
import { setMotionProgramFrameBackend } from '@/lib/studio/primitives/motion/backend';
import { motionProgramStorageId } from '@/lib/motion/showcase-program';

function motionDocument(id = 'motion-program', name = 'Motion diagram') {
  return createBlankMotionDocument({
    id,
    name,
    duration: 2,
    fps: 30,
    width: 1280,
    height: 720,
    now: '2026-12-12T00:00:00.000Z',
  });
}

function motionSnapshot(
  document = motionDocument(),
  revision = 7,
) {
  return createMotionProgramSnapshot(document, revision);
}

function motionTrack(snapshot = motionSnapshot()): TimelineTrack[] {
  const durationMs = motionProgramSnapshotDurationMs(snapshot);
  return [
    {
      id: 'motion-program-track',
      type: 'overlays',
      name: 'Motion programs',
      locked: false,
      visible: true,
      clips: [
        {
          id: 'motion-program-clip',
          trackId: 'motion-program-track',
          itemType: 'primitive',
          name: 'Motion diagram',
          startMs: 0,
          durationMs,
          sourceStartMs: 0,
          sourceDurationMs: durationMs,
          payload: {
            primitive: {
              ...createMotionProgramClipPayload(snapshot),
            },
          },
        },
      ],
    },
  ];
}

afterEach(() => {
  setMotionProgramFrameBackend(null);
});

describe('Showcase Motion program frames', () => {
  it('pins a Showcase-owned package id without mutating the source document', () => {
    const source = motionDocument('motion-source', 'Source');
    const snapshot = createMotionProgramSnapshot(source, 4);
    source.meta.name = 'Changed after placement';

    expect(snapshot.document.meta.name).toBe('Source');
    expect(snapshot.document.meta.id).toBe(
      motionProgramStorageId('motion-source', 4),
    );
    expect(source.meta.id).toBe('motion-source');
    expect(snapshot.sourceProjectId).toBe('motion-source');
    expect(snapshot.sourceRevision).toBe(4);
    expect(snapshot.id).toBe('motion:motion-source');
    expect(snapshot.version).toBe('r4');
  });

  it('continues rendering older placements that embedded their source snapshot', () => {
    const snapshot = motionSnapshot(motionDocument('motion-legacy', 'Legacy'), 2);
    const [track] = motionTrack(snapshot);
    track.clips[0].payload!.primitive!.motionProgram = {
      formatVersion: 1,
      sourceProjectId: snapshot.sourceProjectId,
      sourceRevision: snapshot.sourceRevision,
      document: snapshot.document,
    };
    const item = evaluateEditorTimeline([track], 250).overlays[0];

    const request = resolveMotionProgramFrameRequest({
      item,
      programs: [],
      width: 640,
      height: 360,
    });

    expect(request?.snapshot.id).toBe('motion:motion-legacy');
    expect(request?.snapshot.version).toBe('r2');
    expect(request?.snapshot.document.meta.name).toBe('Legacy');
  });

  it('requests the Motion program at frame-aligned local time', () => {
    const snapshot = motionSnapshot();
    const referencedTracks = motionTrack(snapshot);
    const frame = evaluateEditorTimeline(referencedTracks, 1001);
    const item = frame.overlays[0];
    const request = resolveMotionProgramFrameRequest({
      item,
      programs: [snapshot],
      width: 1280,
      height: 720,
    });

    // 1001ms at 30fps rounds to frame 30 = 1.0s.
    expect(request?.timeSeconds).toBeCloseTo(1);
    expect(request?.key).toBe(
      motionProgramFrameKey({
        clipId: item.clip.id,
        snapshot,
        localTimeMs: item.localTimeMs,
        width: 1280,
        height: 720,
      }),
    );
  });

  it('renders through the registered frame backend and prepares a frame map', async () => {
    const bitmap = { close: jest.fn() } as unknown as ImageBitmap;
    const renderFrame = jest.fn(async (request) => ({
      key: request.key,
      bitmap,
    }));
    setMotionProgramFrameBackend({ renderFrame });
    const snapshot = motionSnapshot();
    const referencedTracks = motionTrack(snapshot);
    const evaluated = evaluateEditorTimeline(referencedTracks, 1000);

    const result = await renderMotionProgramFrame({
      key: 'motion-frame',
      snapshot,
      timeSeconds: 1,
      width: 640,
      height: 360,
    });
    expect(result.bitmap).toBe(bitmap);
    expect(renderFrame).toHaveBeenCalledWith({
      key: 'motion-frame',
      snapshot,
      timeSeconds: 1,
      width: 640,
      height: 360,
    });

    const prepared = await prepareMotionProgramFrames({
      evaluatedTimeline: evaluated,
      programs: [snapshot],
      width: 1280,
      height: 720,
    });
    expect(prepared.frames.size).toBe(1);
    prepared.dispose();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('emits a Motion frame key into the shared display list for preview and export', () => {
    const snapshot = motionSnapshot();
    const referencedTracks = motionTrack(snapshot);
    const evaluatedFrame = evaluateEditorTimeline(referencedTracks, 1000);
    const item = evaluatedFrame.overlays[0];
    const expectedKey = motionProgramFrameKey({
      clipId: item.clip.id,
      snapshot,
      localTimeMs: item.localTimeMs,
      width: 1280,
      height: 720,
    });
    const program = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs: 1000,
      styling: DEFAULT_STUDIO_STYLING,
      evaluatedFrame,
      camera: IDLE_CAMERA,
      assets: { byAssetId: new Map() },
      motionPrograms: [snapshot],
    });
    const motionOp = program.ops.find(
      (op) =>
        op.kind === 'primitive' && op.primitiveId === MOTION_PROGRAM_PRIMITIVE_ID,
    );

    expect(motionOp?.kind).toBe('primitive');
    if (motionOp?.kind === 'primitive') {
      expect(motionOp.entry).toBe('native/motion-program');
      expect(motionOp.motionFrameKey).toBe(expectedKey);
    }
  });

  it('hides a clip whose pinned Motion program is missing', () => {
    const snapshot = motionSnapshot();
    const referencedTracks = motionTrack(snapshot);
    const evaluatedFrame = evaluateEditorTimeline(referencedTracks, 1000);
    const program = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs: 1000,
      styling: DEFAULT_STUDIO_STYLING,
      evaluatedFrame,
      camera: IDLE_CAMERA,
      assets: { byAssetId: new Map() },
      motionPrograms: [],
    });

    expect(
      program.ops.some(
        (op) =>
          op.kind === 'primitive' &&
          op.primitiveId === MOTION_PROGRAM_PRIMITIVE_ID,
      ),
    ).toBe(false);
  });

  it('rasterizes the prepared Motion frame in the primitive paint slot', () => {
    const bitmap = {} as CanvasImageSource;
    const drawImage = jest.fn();
    const gradient = { addColorStop: jest.fn() } as unknown as CanvasGradient;
    const ctx = {
      fillStyle: '#000',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      save: jest.fn(),
      restore: jest.fn(),
      fillRect: jest.fn(),
      drawImage,
      transform: jest.fn(),
      createRadialGradient: () => gradient,
    } as unknown as CanvasRenderingContext2D;
    const op: PrimitiveDrawOp = {
      id: 'motion-op',
      clipId: 'clip-1',
      kind: 'primitive',
      primitiveId: MOTION_PROGRAM_PRIMITIVE_ID,
      primitiveVersion: MOTION_PROGRAM_PRIMITIVE_VERSION,
      entry: 'native/motion-program',
      layer: 'content',
      space: 'content',
      vars: {},
      localTimeMs: 0,
      durationMs: 1000,
      compTimeMs: 0,
      layoutData: {},
      motionFrameKey: 'motion-frame',
      transform: [1, 0, 0, 1, 0, 0],
      opacity: 1,
      blendMode: 'source-over',
      clip: 'none',
    };
    const program: FrameProgram = {
      width: 640,
      height: 360,
      compTimeMs: 0,
      background: { paint: '#000', glow: false },
      ops: [op],
    };

    rasterize2D(ctx, program, {
      motionProgramFrames: new Map([[op.motionFrameKey!, bitmap]]),
    });

    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 640, 360);
  });
});
