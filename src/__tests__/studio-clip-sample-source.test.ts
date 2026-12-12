import {
  ClipSampleSource,
  DEFAULT_RING_SIZE,
  SEEK_RESET_THRESHOLD_MS,
  type ClipFrameReader,
} from '@/lib/studio/render/webcodecs/clip-sample-source';

interface FakeFrame {
  timeMs: number;
  closed: boolean;
  displayWidth: number;
  displayHeight: number;
  close(): void;
}

function makeFrame(timeMs: number): FakeFrame {
  const frame: FakeFrame = {
    timeMs,
    closed: false,
    displayWidth: 640,
    displayHeight: 360,
    close() {
      frame.closed = true;
    },
  };
  return frame;
}

function asVideoFrame(frame: FakeFrame): VideoFrame {
  return frame as unknown as VideoFrame;
}

function makeReader(
  resolve: (sourceMs: number) => FakeFrame | null = (ms) => makeFrame(ms),
) {
  const requests: number[] = [];
  const frames: FakeFrame[] = [];
  const reader: ClipFrameReader = {
    async getFrameAt(sourceMs: number) {
      requests.push(sourceMs);
      const frame = resolve(sourceMs);
      if (frame) frames.push(frame);
      return frame ? asVideoFrame(frame) : null;
    },
    dispose() {},
  };
  return { reader, requests, frames };
}

describe('ClipSampleSource', () => {
  it('paints nothing until the first frame arrives, then keeps it', async () => {
    const { reader } = makeReader();
    const source = new ClipSampleSource(reader);

    expect(source.frameAt(0)).toBeNull();
    source.ensure(0);
    await source.settle();

    expect(source.frameAt(0)).not.toBeNull();
    expect(source.openFrameCount).toBe(1);
    source.dispose();
  });

  it('serialises reads and lets the newest target win', async () => {
    const gate: { release?: () => void } = {};
    const requests: number[] = [];
    const reader: ClipFrameReader = {
      async getFrameAt(sourceMs: number) {
        requests.push(sourceMs);
        if (requests.length === 1) {
          await new Promise<void>((resolve) => {
            gate.release = resolve;
          });
        }
        return asVideoFrame(makeFrame(sourceMs));
      },
      dispose() {},
    };
    const source = new ClipSampleSource(reader);

    source.ensure(100);
    source.ensure(200);
    source.ensure(300);
    // Only the first read has started; the rest collapsed into one target.
    expect(requests).toEqual([100]);

    gate.release?.();
    await source.settle();

    expect(requests).toEqual([100, 300]);
    source.dispose();
  });

  it('keeps painting through a seek instead of going blank', async () => {
    const { reader } = makeReader();
    const source = new ClipSampleSource(reader, { ringSize: 2 });

    source.ensure(0);
    await source.settle();
    expect(source.frameAt(0)).not.toBeNull();

    const jumpTarget = SEEK_RESET_THRESHOLD_MS * 4;
    source.ensure(jumpTarget);
    // Mid-seek the previous frame is still what the canvas paints.
    expect(source.frameAt(jumpTarget)).not.toBeNull();

    await source.settle();
    const settled = source.frameAt(jumpTarget) as unknown as FakeFrame;
    expect(settled.timeMs).toBe(jumpTarget);
    expect(settled.closed).toBe(false);
    source.dispose();
  });

  it('closes cache frames on eviction and everything on dispose', async () => {
    const { reader, frames } = makeReader();
    const source = new ClipSampleSource(reader, { ringSize: 2 });

    for (const ms of [0, 100, 200, 300]) {
      source.ensure(ms);
      await source.settle();
    }

    expect(source.openFrameCount).toBe(2);
    expect(frames[0].closed).toBe(true);
    expect(frames[1].closed).toBe(true);

    source.dispose();
    expect(frames.every((frame) => frame.closed)).toBe(true);
    expect(source.openFrameCount).toBe(0);
  });

  it('keeps the current frame when a read fails', async () => {
    let fail = false;
    const reader: ClipFrameReader = {
      async getFrameAt(sourceMs: number) {
        if (fail) throw new Error('decode failed');
        return asVideoFrame(makeFrame(sourceMs));
      },
      dispose() {},
    };
    const errors: unknown[] = [];
    const source = new ClipSampleSource(reader, {
      onError: (error) => errors.push(error),
    });

    source.ensure(0);
    await source.settle();
    const good = source.frameAt(0);

    fail = true;
    source.ensure(900);
    await source.settle();

    expect(errors).toHaveLength(1);
    expect(source.frameAt(900)).toBe(good);
    expect((good as unknown as FakeFrame).closed).toBe(false);
    source.dispose();
  });

  it('does not decode twice for a playhead that has not moved', async () => {
    const { reader, requests } = makeReader();
    const source = new ClipSampleSource(reader);

    source.ensure(500);
    await source.settle();
    source.ensure(500);
    source.ensure(501);
    await source.settle();

    expect(requests).toEqual([500]);
    source.dispose();
  });

  it('retains at most the configured ring size by default', async () => {
    const { reader } = makeReader();
    const source = new ClipSampleSource(reader);
    for (let index = 0; index < DEFAULT_RING_SIZE + 2; index += 1) {
      source.ensure(index * 40);
      await source.settle();
    }
    expect(source.openFrameCount).toBe(DEFAULT_RING_SIZE);
    source.dispose();
  });
});
