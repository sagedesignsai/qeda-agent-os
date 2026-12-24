/**
 * lib/studio/render/webcodecs/asset-session-pool.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Reference-counted media sessions, one per media asset.
 *
 * A demuxer plus its HTTP cache is expensive to build and is shared by every
 * clip that uses the asset, so the pool creates the session once and hands out
 * leases. Independent `VideoSampleSink`s are still created per clip by the
 * session, which is what keeps a transition's two clips from sharing decoder
 * state.
 *
 * Kept free of Mediabunny imports so the pooling logic is testable with a fake
 * opener; `mediabunny-session.ts` owns the real implementation.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ClipFrameReader } from './clip-sample-source';

export interface AssetSession {
  /** A new, independent frame reader. Each reader owns its own decoder. */
  createReader(): ClipFrameReader;
  /** Releases the shared demuxer, cache and decoders. Must be idempotent. */
  close(): void;
}

export type AssetSessionOpener = (assetId: string) => Promise<AssetSession>;

export interface AssetSessionLease {
  createReader(): ClipFrameReader;
  release(): void;
}

interface PoolEntry {
  refs: number;
  session: Promise<AssetSession>;
  closed: boolean;
}

export class AssetSessionPool {
  private readonly entries = new Map<string, PoolEntry>();
  private disposed = false;

  constructor(private readonly open: AssetSessionOpener) {}

  async acquire(assetId: string): Promise<AssetSessionLease> {
    if (this.disposed) throw new Error('Asset session pool is disposed');

    let entry = this.entries.get(assetId);
    if (!entry) {
      const session = this.open(assetId);
      const created: PoolEntry = { refs: 0, session, closed: false };
      entry = created;
      this.entries.set(assetId, created);
      // A failed open must not poison later attempts for the same asset.
      session.catch(() => {
        if (this.entries.get(assetId) === created) this.entries.delete(assetId);
      });
    }

    const target = entry;
    target.refs += 1;

    let session: AssetSession;
    try {
      session = await target.session;
    } catch (error) {
      target.refs -= 1;
      throw error;
    }

    let released = false;
    return {
      createReader: () => session.createReader(),
      release: () => {
        if (released) return;
        released = true;
        this.release(assetId, target, session);
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const entries = [...this.entries.values()];
    this.entries.clear();
    for (const entry of entries) {
      void entry.session
        .then((session) => {
          if (entry.closed) return;
          entry.closed = true;
          session.close();
        })
        .catch(() => {
          // A session that never opened has nothing to release.
        });
    }
  }

  private release(
    assetId: string,
    entry: PoolEntry,
    session: AssetSession,
  ): void {
    if (this.entries.get(assetId) === entry) {
      entry.refs -= 1;
      if (entry.refs > 0) return;
      this.entries.delete(assetId);
    }
    if (entry.closed) return;
    entry.closed = true;
    session.close();
  }
}
