import type {
  AssetSession,
  AssetSessionOpener,
} from '@/lib/studio/render/webcodecs/asset-session-pool';
import { AssetSessionPool } from '@/lib/studio/render/webcodecs/asset-session-pool';
import type { ClipFrameReader } from '@/lib/studio/render/webcodecs/clip-sample-source';
import { WebCodecsFrameSourceManager } from '@/lib/studio/render/webcodecs/frame-source-manager';

interface FakeFrame {
  timeMs: number;
  closed: boolean;
  close(): void;
}

function asVideoFrame(frame: FakeFrame): VideoFrame {
  return frame as unknown as VideoFrame;
}

function makeReader() {
  const requests: number[] = [];
  const reader: ClipFrameReader = {
    async getFrameAt(sourceMs: number) {
      requests.push(sourceMs);
      const frame: FakeFrame = {
        timeMs: sourceMs,
        closed: false,
        close() {
          frame.closed = true;
        },
      };
      return asVideoFrame(frame);
    },
    dispose() {},
  };
  return { reader, requests };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeOpener(options?: { fail?: (assetId: string) => boolean }) {
  const opened: string[] = [];
  const closed: string[] = [];
  const opener: AssetSessionOpener = async (assetId) => {
    opened.push(assetId);
    if (options?.fail?.(assetId)) throw new Error('cannot decode');
    const session: AssetSession = {
      createReader: () => makeReader().reader,
      close: () => closed.push(assetId),
    };
    return session;
  };
  return { opener, opened, closed };
}

describe('AssetSessionPool', () => {
  it('opens an asset once and closes it after the last lease is released', async () => {
    const { opener, opened, closed } = makeOpener();
    const pool = new AssetSessionPool(opener);

    const first = await pool.acquire('asset-1');
    const second = await pool.acquire('asset-1');
    expect(opened).toEqual(['asset-1']);

    first.release();
    expect(closed).toEqual([]);
    second.release();
    expect(closed).toEqual(['asset-1']);
  });

  it('does not poison later attempts after a failed open', async () => {
    let attempts = 0;
    const pool = new AssetSessionPool(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient');
      return { createReader: () => makeReader().reader, close: () => {} };
    });

    await expect(pool.acquire('asset-1')).rejects.toThrow('transient');
    const lease = await pool.acquire('asset-1');
    expect(attempts).toBe(2);
    lease.release();
  });
});

describe('WebCodecsFrameSourceManager', () => {
  it('shares one asset session between clips and installs frames', async () => {
    const { opener, opened, closed } = makeOpener();
    const manager = new WebCodecsFrameSourceManager({ openAsset: opener });

    const active = [
      { clipId: 'clip-a', assetId: 'asset-1', sourceTimeMs: 100 },
      { clipId: 'clip-b', assetId: 'asset-1', sourceTimeMs: 400 },
    ];
    // Tick 1 opens the session, tick 2 starts the reads, tick 3 has frames.
    manager.update(active);
    await flush();
    manager.update(active);
    await flush();
    const result = manager.update(active);

    expect(opened).toEqual(['asset-1']);
    expect(manager.liveSourceCount).toBe(2);
    expect(result.frames.has('clip-a')).toBe(true);
    expect(result.frames.has('clip-b')).toBe(true);

    manager.dispose();
    expect(closed).toEqual(['asset-1']);
  });

  it('marks an undecodable asset unsupported and stops retrying it', async () => {
    const { opener, opened } = makeOpener({ fail: (id) => id === 'bad' });
    const manager = new WebCodecsFrameSourceManager({ openAsset: opener });

    manager.update([{ clipId: 'clip-a', assetId: 'bad', sourceTimeMs: 0 }]);
    await flush();
    manager.update([{ clipId: 'clip-a', assetId: 'bad', sourceTimeMs: 0 }]);
    await flush();
    manager.update([{ clipId: 'clip-a', assetId: 'bad', sourceTimeMs: 0 }]);
    await flush();

    expect(opened).toEqual(['bad']);
    expect(manager.isUnsupported('bad')).toBe(true);
    expect(manager.liveSourceCount).toBe(0);
    manager.dispose();
  });

  it('releases a decoder after the clip has been inactive past the timeout', async () => {
    let clock = 0;
    const { opener, closed } = makeOpener();
    const manager = new WebCodecsFrameSourceManager({
      openAsset: opener,
      idleTimeoutMs: 1000,
      now: () => clock,
    });

    manager.update([{ clipId: 'clip-a', assetId: 'asset-1', sourceTimeMs: 0 }]);
    await flush();
    expect(manager.liveSourceCount).toBe(1);

    clock = 400;
    const kept = manager.update([]);
    expect(kept.removedClipIds).toEqual([]);

    clock = 1500;
    const dropped = manager.update([]);
    expect(dropped.removedClipIds).toEqual(['clip-a']);
    expect(manager.liveSourceCount).toBe(0);
    expect(closed).toEqual(['asset-1']);
    manager.dispose();
  });

  it('evicts inactive decoders before it ever evicts an on-screen clip', async () => {
    let clock = 0;
    const { opener } = makeOpener();
    const manager = new WebCodecsFrameSourceManager({
      openAsset: opener,
      maxLiveSources: 2,
      idleTimeoutMs: 60_000,
      now: () => clock,
    });

    manager.update([{ clipId: 'clip-a', assetId: 'a', sourceTimeMs: 0 }]);
    await flush();
    clock = 10;
    manager.update([{ clipId: 'clip-b', assetId: 'b', sourceTimeMs: 0 }]);
    await flush();
    clock = 20;
    manager.update([{ clipId: 'clip-c', assetId: 'c', sourceTimeMs: 0 }]);
    await flush();
    // The cap is enforced on the tick after the third source opens.
    manager.update([]);

    // clip-a is the only inactive one and goes first.
    expect(manager.liveSourceCount).toBe(2);
    const activeClips = [
      { clipId: 'clip-b', assetId: 'b', sourceTimeMs: 0 },
      { clipId: 'clip-c', assetId: 'c', sourceTimeMs: 0 },
    ];
    manager.update(activeClips);
    await flush();
    const active = manager.update(activeClips);
    expect(active.frames.has('clip-b')).toBe(true);
    expect(active.frames.has('clip-c')).toBe(true);
    manager.dispose();
  });

  it('replaces a clip decoder when the clip switches asset', async () => {
    const { opener, closed } = makeOpener();
    const manager = new WebCodecsFrameSourceManager({ openAsset: opener });

    manager.update([{ clipId: 'clip-a', assetId: 'asset-1', sourceTimeMs: 0 }]);
    await flush();
    manager.update([{ clipId: 'clip-a', assetId: 'asset-2', sourceTimeMs: 0 }]);
    await flush();

    expect(closed).toEqual(['asset-1']);
    expect(manager.liveSourceCount).toBe(1);
    manager.dispose();
  });

  it('releases everything on dispose', async () => {
    const { opener, closed } = makeOpener();
    const manager = new WebCodecsFrameSourceManager({ openAsset: opener });

    manager.update([{ clipId: 'clip-a', assetId: 'asset-1', sourceTimeMs: 0 }]);
    await flush();
    manager.dispose();

    expect(closed).toEqual(['asset-1']);
    expect(manager.liveSourceCount).toBe(0);
    expect(manager.update([{ clipId: 'clip-b', assetId: 'asset-1', sourceTimeMs: 0 }]).frames.size).toBe(0);
  });
});
