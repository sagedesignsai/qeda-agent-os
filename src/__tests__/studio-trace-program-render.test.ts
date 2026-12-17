import { createBlankTraceProject } from '@/lib/trace/defaults';
import type { TimelineTrack } from '@/lib/studio/types';
import { DEFAULT_STUDIO_STYLING } from '@/lib/studio-types';
import { IDLE_CAMERA } from '@/lib/studio/render/camera';
import type { FrameProgram, PrimitiveDrawOp } from '@/lib/studio/render/display-list';
import { buildFrameProgram } from '@/lib/studio/render/program';
import { rasterize2D } from '@/lib/studio/render/rasterize-2d';
import { evaluateEditorTimeline } from '@/lib/studio/timeline/evaluate';
import {
  TRACE_PROGRAM_PRIMITIVE_ID,
  TRACE_PROGRAM_PRIMITIVE_VERSION,
  createTraceProgramClipPayload,
  createTraceProgramSnapshot,
  renderTraceProgramFrame,
  resolveTraceProgramFrameRequest,
  traceProgramFrameKey,
} from '@/lib/studio/primitives/trace/render';

const originalCreateImageBitmapDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'createImageBitmap',
);

afterEach(() => {
  if (originalCreateImageBitmapDescriptor) {
    Object.defineProperty(
      globalThis,
      'createImageBitmap',
      originalCreateImageBitmapDescriptor,
    );
  } else {
    Reflect.deleteProperty(globalThis, 'createImageBitmap');
  }
});

function traceTrack(snapshot = createTraceProgramSnapshot(
  createBlankTraceProject('Reusable diagram', { id: 'trace-diagram' }),
  7,
)): TimelineTrack[] {
  return [
    {
      id: 'trace-program-track',
      type: 'overlays',
      name: 'Trace programs',
      locked: false,
      visible: true,
      clips: [
        {
          id: 'trace-program-clip',
          trackId: 'trace-program-track',
          itemType: 'primitive',
          name: 'Reusable diagram',
          startMs: 0,
          durationMs: snapshot.project.durationMs,
          sourceStartMs: 0,
          sourceDurationMs: snapshot.project.durationMs,
          payload: {
            primitive: {
              ...createTraceProgramClipPayload(snapshot),
            },
          },
        },
      ],
    },
  ];
}

describe('Showcase Trace program frames', () => {
  it('keeps a portable source snapshot independent from later Trace edits', () => {
    const source = createBlankTraceProject('Source', { id: 'trace-source' });
    const snapshot = createTraceProgramSnapshot(source, 4);
    source.name = 'Changed after placement';

    expect(snapshot.project.name).toBe('Source');
    expect(snapshot.sourceProjectId).toBe('trace-source');
    expect(snapshot.sourceRevision).toBe(4);
  });

  it('continues rendering older placements that embedded their source snapshot', () => {
    const snapshot = createTraceProgramSnapshot(
      createBlankTraceProject('Legacy diagram', { id: 'trace-legacy' }),
      2,
    );
    const [track] = traceTrack(snapshot);
    track.clips[0].payload!.primitive!.traceProgram = {
      formatVersion: 1,
      sourceProjectId: snapshot.sourceProjectId,
      sourceRevision: snapshot.sourceRevision,
      project: snapshot.project,
    };
    const item = evaluateEditorTimeline([track], 250).overlays[0];

    const request = resolveTraceProgramFrameRequest({
      item,
      programs: [],
      width: 640,
      height: 360,
    });

    expect(request?.snapshot.project.name).toBe('Legacy diagram');
    expect(request?.snapshot.id).toBe('trace:trace-legacy');
    expect(request?.snapshot.version).toBe('r2');
  });

  it('requests the Trace source at frame-aligned local time', () => {
    const snapshot = createTraceProgramSnapshot(
      createBlankTraceProject('Reusable diagram', { id: 'trace-diagram' }),
      7,
    );
    const referencedTracks = traceTrack(snapshot);
    const frame = evaluateEditorTimeline(referencedTracks, 1001);
    const item = frame.overlays[0];
    const request = resolveTraceProgramFrameRequest({
      item,
      programs: [snapshot],
      width: 1280,
      height: 720,
    });

    expect(request?.frameTimeMs).toBeCloseTo(1000);
    expect(request?.key).toBe(
      traceProgramFrameKey({
        clipId: item.clip.id,
        snapshot,
        localTimeMs: item.localTimeMs,
        width: 1280,
        height: 720,
      }),
    );
  });

  it('rasterizes the native Trace SVG through the renderer image API', async () => {
    const bitmap = { close: jest.fn() } as unknown as ImageBitmap;
    const createBitmap = jest.fn(async (source: ImageBitmapSource) => {
      expect(source).toBeInstanceOf(Blob);
      expect((source as Blob).type).toContain('image/svg+xml');
      return bitmap;
    });
    Object.defineProperty(globalThis, 'createImageBitmap', {
      configurable: true,
      value: createBitmap,
    });
    const snapshot = createTraceProgramSnapshot(
      createBlankTraceProject('SVG test', { id: 'trace-svg' }),
      1,
    );

    const result = await renderTraceProgramFrame({
      key: 'trace-frame',
      snapshot,
      frameTimeMs: 0,
      width: 640,
      height: 360,
    });

    expect(result.bitmap).toBe(bitmap);
    expect(createBitmap).toHaveBeenCalledTimes(1);
  });

  it('emits a frame key into the shared display list for preview and export', () => {
    const snapshot = createTraceProgramSnapshot(
      createBlankTraceProject('Reusable diagram', { id: 'trace-diagram' }),
      7,
    );
    const referencedTracks = traceTrack(snapshot);
    const evaluatedFrame = evaluateEditorTimeline(referencedTracks, 1000);
    const item = evaluatedFrame.overlays[0];
    const expectedKey = traceProgramFrameKey({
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
      tracePrograms: [snapshot],
    });
    const traceOp = program.ops.find(
      (op) => op.kind === 'primitive' && op.primitiveId === TRACE_PROGRAM_PRIMITIVE_ID,
    );

    expect(traceOp?.kind).toBe('primitive');
    if (traceOp?.kind === 'primitive') {
      expect(traceOp.entry).toBe('native/trace-program');
      expect(traceOp.traceFrameKey).toBe(expectedKey);
    }
  });

  it('rasterizes the prepared Trace frame in the primitive paint slot', () => {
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
      id: 'trace-op',
      clipId: 'clip-1',
      kind: 'primitive',
      primitiveId: TRACE_PROGRAM_PRIMITIVE_ID,
      primitiveVersion: TRACE_PROGRAM_PRIMITIVE_VERSION,
      entry: 'native/trace-program',
      layer: 'content',
      space: 'content',
      vars: {},
      localTimeMs: 0,
      durationMs: 1000,
      compTimeMs: 0,
      layoutData: {},
      traceFrameKey: 'trace-frame',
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
      traceProgramFrames: new Map([[op.traceFrameKey!, bitmap]]),
    });

    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 640, 360);
  });
});
