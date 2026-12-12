/**
 * lib/studio/render/webcodecs/frame-source-manager.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Owns the decoder pool for the preview: which clips have a sample source, and
 * which frame each of them should paint this tick.
 *
 * `StudioCanvas` calls exactly two things:
 *   - `update(activeClips)` once per rendered frame, which returns the frames to
 *     install plus the clips whose sources were dropped, and
 *   - `dispose()` on unmount.
 *
 * Sources are created lazily (a project can reference dozens of clips but only
 * a few are ever on screen), capped in number, and released after the clip has
 * been inactive long enough that scrubbing back to it still feels instant.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  AssetSessionPool,
  type AssetSessionLease,
  type AssetSessionOpener,
} from './asset-session-pool';
import { ClipSampleSource } from './clip-sample-source';
import { openStudioMediaAssetSession } from './mediabunny-session';

export interface ActiveVideoClip {
  clipId: string;
  assetId: string;
  /** Source-media time the clip's frame should be resolved at. */
  sourceTimeMs: number;
}

export interface FrameSourcesUpdate {
  /** Frames to paint for this tick, keyed by clip id. */
  frames: Map<string, VideoFrame>;
  /** Clips whose source was released; their installed frame is now closed. */
  removedClipIds: string[];
}

export interface FrameSourceManagerOptions {
  /** Injected in tests; defaults to the Mediabunny session opener. */
  openAsset?: AssetSessionOpener;
  ringSize?: number;
  /** Live decoders kept warm beyond the active clips. */
  maxLiveSources?: number;
  /** How long an inactive clip keeps its decoder before it is released. */
  idleTimeoutMs?: number;
  onFrameReady?: () => void;
  now?: () => number;
}

interface LiveSource {
  source: ClipSampleSource;
  lease: AssetSessionLease;
  assetId: string;
  lastActiveMs: number;
}

const DEFAULT_MAX_LIVE_SOURCES = 8;
const DEFAULT_IDLE_TIMEOUT_MS = 2500;

/** WebCodecs is present in Chromium, but guard anyway (jsdom, older builds). */
export function hasWebCodecsSupport(): boolean {
  return (
    typeof VideoDecoder !== 'undefined' && typeof VideoFrame !== 'undefined'
  );
}

export class WebCodecsFrameSourceManager {
  private readonly pool: AssetSessionPool;
  private readonly sources = new Map<string, LiveSource>();
  /** clip id → asset id currently being opened for it. */
  private readonly creating = new Map<string, string>();
  private readonly unsupported = new Set<string>();
  private readonly now: () => number;
  private readonly maxLiveSources: number;
  private readonly idleTimeoutMs: number;
  private disposed = false;

  constructor(private readonly options: FrameSourceManagerOptions = {}) {
    this.pool = new AssetSessionPool(
      options.openAsset ?? openStudioMediaAssetSession,
    );
    this.now = options.now ?? (() => performance.now());
    this.maxLiveSources = Math.max(1, options.maxLiveSources ?? DEFAULT_MAX_LIVE_SOURCES);
    this.idleTimeoutMs = Math.max(0, options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS);
  }

  /** True once an asset failed to open; callers keep it on `<video>`. */
  isUnsupported(assetId: string): boolean {
    return this.unsupported.has(assetId);
  }

  /** Number of decoders currently held. */
  get liveSourceCount(): number {
    return this.sources.size;
  }

  update(clips: readonly ActiveVideoClip[]): FrameSourcesUpdate {
    const frames = new Map<string, VideoFrame>();
    const removedClipIds: string[] = [];
    if (this.disposed) return { frames, removedClipIds };

    const now = this.now();
    const activeIds = new Set<string>();

    for (const clip of clips) {
      activeIds.add(clip.clipId);
      const live = this.ensureSource(clip.clipId, clip.assetId);
      if (!live) continue;
      live.lastActiveMs = now;
      live.source.ensure(clip.sourceTimeMs);
      const frame = live.source.frameAt(clip.sourceTimeMs);
      if (frame) frames.set(clip.clipId, frame);
    }

    this.pruneIdle(activeIds, now, removedClipIds);
    this.enforceSourceCap(activeIds, removedClipIds);
    return { frames, removedClipIds };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const clipId of [...this.sources.keys()]) {
      this.dropSource(clipId);
    }
    this.sources.clear();
    this.creating.clear();
    this.pool.dispose();
  }

  private ensureSource(clipId: string, assetId: string): LiveSource | undefined {
    const existing = this.sources.get(clipId);
    if (existing) {
      if (existing.assetId === assetId) return existing;
      this.dropSource(clipId);
    }
    if (this.unsupported.has(assetId)) return undefined;
    // Already opening this exact asset for this clip.
    if (this.creating.get(clipId) === assetId) return undefined;

    this.creating.set(clipId, assetId);
    void this.pool
      .acquire(assetId)
      .then((lease) => {
        // The clip may have moved to another asset while this was opening.
        const stillWanted = this.creating.get(clipId) === assetId;
        if (stillWanted) this.creating.delete(clipId);
        if (this.disposed || !stillWanted) {
          lease.release();
          return;
        }
        const source = new ClipSampleSource(lease.createReader(), {
          ringSize: this.options.ringSize,
          onFrameReady: this.options.onFrameReady,
        });
        this.sources.set(clipId, {
          source,
          lease,
          assetId,
          // Starts the idle clock at creation: a source opened for a clip that
          // is already gone is released on the next update.
          lastActiveMs: this.now(),
        });
        this.options.onFrameReady?.();
      })
      .catch(() => {
        if (this.creating.get(clipId) === assetId) {
          this.creating.delete(clipId);
        }
        // One undecodable asset must not take the whole preview down.
        this.unsupported.add(assetId);
        this.options.onFrameReady?.();
      });

    return undefined;
  }

  private pruneIdle(
    activeIds: ReadonlySet<string>,
    now: number,
    removedClipIds: string[],
  ): void {
    for (const clipId of [...this.sources.keys()]) {
      if (activeIds.has(clipId)) continue;
      const live = this.sources.get(clipId);
      if (!live) continue;
      if (now - live.lastActiveMs < this.idleTimeoutMs) continue;
      this.dropSource(clipId);
      removedClipIds.push(clipId);
    }
  }

  private enforceSourceCap(
    activeIds: ReadonlySet<string>,
    removedClipIds: string[],
  ): void {
    while (this.sources.size > this.maxLiveSources) {
      let oldestId: string | null = null;
      let oldestMs = Infinity;
      for (const [clipId, live] of this.sources) {
        if (activeIds.has(clipId)) continue;
        if (live.lastActiveMs < oldestMs) {
          oldestMs = live.lastActiveMs;
          oldestId = clipId;
        }
      }
      // Every remaining source is on screen; stop rather than black out a clip.
      if (oldestId === null) return;
      this.dropSource(oldestId);
      removedClipIds.push(oldestId);
    }
  }

  private dropSource(clipId: string): void {
    const live = this.sources.get(clipId);
    if (!live) return;
    this.sources.delete(clipId);
    live.source.dispose();
    live.lease.release();
  }
}
