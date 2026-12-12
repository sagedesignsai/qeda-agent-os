import {
  DEFAULT_BACKWARD_TOLERANCE_SEC,
  SampleStreamReader,
  type DecodedSampleHandle,
  type SampleStreamSource,
} from '@/lib/studio/render/webcodecs/sample-stream-reader';

interface FakeFrame {
  closed: boolean;
  close(): void;
}

function makeFrame(): FakeFrame {
  return {
    closed: false,
    close() {
      this.closed = true;
    },
  };
}

class FakeSample implements DecodedSampleHandle {
  readonly frame = makeFrame();
  closed = false;

  constructor(readonly timestamp: number) {}

  toVideoFrame(): VideoFrame {
    return this.frame as unknown as VideoFrame;
  }

  close(): void {
    this.closed = true;
  }
}

/** A 30 fps track starting at 0, optionally with a different frame interval. */
function makeSource(timestampsSec: readonly number[]) {
  const samples = timestampsSec.map((timestamp) => new FakeSample(timestamp));
  const seeks: number[] = [];
  const streamStarts: number[] = [];
  const served = new Map<number, number>();
  let openStreams = 0;
  let cancelledStreams = 0;

  const source: SampleStreamSource & { closeAll(): void } = {
    async seek(timeSec: number) {
      seeks.push(timeSec);
      let best: FakeSample | null = null;
      for (const sample of samples) {
        if (sample.timestamp > timeSec) break;
        best = sample;
      }
      return best;
    },
    async *stream(startSec: number) {
      streamStarts.push(startSec);
      openStreams += 1;
      try {
        for (const sample of samples) {
          if (sample.timestamp < startSec) continue;
          served.set(sample.timestamp, (served.get(sample.timestamp) ?? 0) + 1);
          yield sample;
        }
      } finally {
        openStreams -= 1;
      }
    },
    closeAll() {
      cancelledStreams += 1;
    },
  };

  return {
    source,
    samples,
    seeks,
    streamStarts,
    served,
    get openStreams() {
      return openStreams;
    },
    get cancelledStreams() {
      return cancelledStreams;
    },
  };
}

const fps30 = (count: number) =>
  Array.from({ length: count }, (_, index) => (index / 30).toFixed(6)).map(
    Number,
  );

describe('SampleStreamReader', () => {
  it('seeks once, then advances on its own stream', async () => {
    const track = makeSource(fps30(30));
    const reader = new SampleStreamReader(track.source);

    const first = await reader.getFrameAt(0);
    expect(first).not.toBeNull();
    expect(track.seeks).toEqual([0]);

    // Playhead advances over the track: no further seeks.
    for (let ms = 0; ms < 900; ms += 16) {
      await reader.getFrameAt(ms);
    }

    expect(track.seeks).toEqual([0]);
    expect(track.streamStarts).toHaveLength(1);
    reader.dispose();
  });

  it('returns each track frame at most once while playing', async () => {
    const track = makeSource(fps30(30));
    const reader = new SampleStreamReader(track.source);
    const painting: { frame: VideoFrame }[] = [];

    for (let ms = 0; ms < 1000; ms += 16) {
      const frame = await reader.getFrameAt(ms);
      if (frame) painting.push({ frame });
    }

    // Frame 0 came from the seek; the stream then decodes 1..29 once each.
    expect(track.served.size).toBe(29);
    expect([...track.served.values()].every((count) => count === 1)).toBe(true);
    expect(painting.length).toBe(30);
    // Frames handed to the canvas are never closed by the reader.
    expect(
      painting.every(({ frame }) => !(frame as unknown as FakeFrame).closed),
    ).toBe(true);
    reader.dispose();
  });

  it('holds the current frame when the playhead has not reached the next one', async () => {
    const track = makeSource(fps30(30));
    const reader = new SampleStreamReader(track.source);

    const frame = await reader.getFrameAt(0);
    expect(frame).not.toBeNull();
    // Two ticks at 60 Hz before the 33 ms frame is due.
    expect(await reader.getFrameAt(8)).toBeNull();
    expect(await reader.getFrameAt(16)).toBeNull();
    expect(await reader.getFrameAt(34)).not.toBeNull();
    reader.dispose();
  });

  it('treats a small backward step as jitter and a real jump as a seek', async () => {
    const track = makeSource(fps30(60));
    const reader = new SampleStreamReader(track.source);

    await reader.getFrameAt(0);
    await reader.getFrameAt(1000);

    // Jitter: no work, no seek.
    expect(await reader.getFrameAt(1000 - 100)).toBeNull();
    expect(track.seeks).toEqual([0]);

    // A real backward jump (scrubbing back a second).
    const rewound = await reader.getFrameAt(200);
    expect(rewound).not.toBeNull();
    expect(track.seeks).toHaveLength(2);
    expect(track.seeks[1]).toBeCloseTo(0.2, 6);
    reader.dispose();
  });

  it('seeks instead of decoding across a large forward jump', async () => {
    const track = makeSource(fps30(600));
    const reader = new SampleStreamReader(track.source);

    await reader.getFrameAt(0);
    await reader.getFrameAt(10_000);

    expect(track.seeks).toEqual([0, 10]);
    // The stream opened after the first seek was closed for the jump.
    expect(track.openStreams).toBe(0);
    reader.dispose();
  });

  it('stops at the end of the track instead of re-seeking every tick', async () => {
    const track = makeSource(fps30(3));
    const reader = new SampleStreamReader(track.source);

    for (let ms = 0; ms < 400; ms += 16) {
      await reader.getFrameAt(ms);
    }

    expect(track.seeks).toEqual([0]);
    const seeksAtEnd = track.seeks.length;
    for (let ms = 400; ms < 1200; ms += 16) {
      expect(await reader.getFrameAt(ms)).toBeNull();
    }
    expect(track.seeks).toHaveLength(seeksAtEnd);
    reader.dispose();
  });

  it('survives a broken stream by falling back to a seek', async () => {
    const track = makeSource(fps30(30));
    const broken: SampleStreamSource = {
      seek: track.source.seek,
      async *stream(startSec: number) {
        track.streamStarts.push(startSec);
        throw new Error('decoder reset');
      },
    };
    const reader = new SampleStreamReader(broken);

    await reader.getFrameAt(0);
    const afterFailure = await reader.getFrameAt(100);
    expect(afterFailure).not.toBeNull();
    // The failed stream was replaced by a seek, not a frozen clip.
    expect(track.seeks.length).toBeGreaterThanOrEqual(2);
    expect(await reader.getFrameAt(200)).not.toBeNull();
    reader.dispose();
  });

  it('closes buffers and stops working on dispose', async () => {
    const track = makeSource(fps30(30));
    const reader = new SampleStreamReader(track.source);

    await reader.getFrameAt(0);
    // Consume one frame and buffer the next.
    await reader.getFrameAt(40);
    const buffered = track.samples[2];
    expect(buffered.closed).toBe(false);

    reader.dispose();
    expect(buffered.closed).toBe(true);
    // Closing an async generator settles a microtask later.
    await Promise.resolve();
    await Promise.resolve();
    expect(track.openStreams).toBe(0);
    expect(await reader.getFrameAt(80)).toBeNull();

    const seeks = track.seeks.length;
    await reader.getFrameAt(5000);
    expect(track.seeks).toHaveLength(seeks);
  });

  it('uses the backward tolerance it is given', async () => {
    const track = makeSource(fps30(60));
    const reader = new SampleStreamReader(track.source, {
      backwardToleranceSec: 0.5,
    });

    await reader.getFrameAt(1000);
    expect(await reader.getFrameAt(1000 - 300)).toBeNull();
    expect(track.seeks).toHaveLength(1);
    // The default tolerance would have treated that as a seek.
    expect(DEFAULT_BACKWARD_TOLERANCE_SEC).toBeLessThan(0.3);
    reader.dispose();
  });
});
