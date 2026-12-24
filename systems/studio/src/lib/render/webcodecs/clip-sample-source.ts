/**
 * lib/studio/render/webcodecs/clip-sample-source.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * One decoded-frame source per timeline video clip.
 *
 * The render loop is synchronous, so this class never awaits during a paint:
 * `frameAt()` returns whatever frame is ready right now, and `ensure()` schedules
 * a read for the frame the playhead actually wants.
 *
 * Decoding is strictly serialised per clip and **latest-wins**: while a read is
 * in flight every newer request replaces the queued target, so a fast scrub
 * cannot pile up seeks the way a naive `seek(playhead)` per pointermove does.
 * That coalescing replaces a timer-based debounce — it adds no latency and
 * cannot leave a stale frame on screen once the drag stops.
 *
 * Frame ownership is the subtle part. The ring is a cache and is never handed
 * to the renderer; `display` is the single frame the canvas may be painting.
 * Ring eviction closes cache frames, but never `display` — that one is only
 * closed when a newer frame replaces it, or on dispose. A closed `VideoFrame`
 * reaching `drawImage` throws, so this invariant is what keeps the preview from
 * flickering black during a scrub.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Minimal reader contract; the Mediabunny adapter implements this. */
export interface ClipFrameReader {
  /** The last frame at or before `sourceMs`, or null when none is available. */
  getFrameAt(sourceMs: number): Promise<VideoFrame | null>;
  dispose(): void;
}

export interface ClipSampleSourceOptions {
  /** How many decoded frames to retain for cheap back-scrubbing. */
  ringSize?: number;
  /** Called whenever a new frame becomes available and a repaint is useful. */
  onFrameReady?: () => void;
  /** A failed read; the source keeps its current frame and retries later. */
  onError?: (error: unknown) => void;
}

interface RingEntry {
  timeMs: number;
  frame: VideoFrame;
}

export const DEFAULT_RING_SIZE = 6;

/**
 * A jump larger than this is treated as a seek: the cache is dropped instead of
 * painting frames from the old playhead position. Large enough that ordinary
 * playback never trips it.
 */
export const SEEK_RESET_THRESHOLD_MS = 500;

/** Two requests closer than this are the same frame as far as a playhead cares. */
const COVERAGE_TOLERANCE_MS = 4;

export class ClipSampleSource {
  private readonly ring: RingEntry[] = [];
  private readonly ringSize: number;
  /** The only frame the renderer is allowed to hold. */
  private display: VideoFrame | null = null;
  private draining: Promise<void> | null = null;
  private pendingTargetMs: number | null = null;
  private lastRequestedMs: number | null = null;
  private epoch = 0;
  private disposed = false;

  constructor(
    private readonly reader: ClipFrameReader,
    private readonly options: ClipSampleSourceOptions = {},
  ) {
    this.ringSize = Math.max(1, options.ringSize ?? DEFAULT_RING_SIZE);
  }

  /** Schedule a read for the frame covering `sourceMs`. Never blocks. */
  ensure(sourceMs: number): void {
    if (this.disposed) return;
    const target = Math.max(0, sourceMs);
    if (this.hasCoverage(target)) return;
    if (this.pendingTargetMs !== null) {
      // Latest wins: the in-flight read finishes, this replaces the rest.
      this.pendingTargetMs = target;
      return;
    }
    this.pendingTargetMs = target;
    if (this.draining) return;
    // Starts synchronously, so the first read of a scrub is issued this tick
    // instead of after a microtask hop.
    this.draining = this.drain().finally(() => {
      this.draining = null;
    });
  }

  /**
   * The best frame available right now. Never returns a closed frame, and never
   * returns null once this clip has painted anything.
   */
  frameAt(sourceMs: number): VideoFrame | null {
    if (this.disposed) return null;
    const target = Math.max(0, sourceMs);

    let best: RingEntry | null = null;
    for (const entry of this.ring) {
      if (entry.timeMs > target + COVERAGE_TOLERANCE_MS) continue;
      if (!best || entry.timeMs > best.timeMs) best = entry;
    }

    if (!best) return this.display;
    if (best.frame === this.display) return this.display;

    // The canvas replaces its installed frame in the same tick, before paint,
    // so the previous display can be released here.
    this.display?.close();
    this.display = best.frame;
    return this.display;
  }

  /** Frames currently held open; used by tests and a dev counter. */
  get openFrameCount(): number {
    let count = this.ring.length;
    if (this.display && !this.ring.some((entry) => entry.frame === this.display)) {
      count += 1;
    }
    return count;
  }

  /** Resolves once every queued read has settled. */
  async settle(): Promise<void> {
    while (this.draining) {
      await this.draining.catch(() => undefined);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingTargetMs = null;
    this.clearRing();
    this.display?.close();
    this.display = null;
    this.reader.dispose();
  }

  private hasCoverage(target: number): boolean {
    return this.ring.some(
      (entry) => Math.abs(entry.timeMs - target) <= COVERAGE_TOLERANCE_MS,
    );
  }

  private async drain(): Promise<void> {
    while (this.pendingTargetMs !== null && !this.disposed) {
      const target = this.pendingTargetMs;
      this.pendingTargetMs = null;

      if (
        this.lastRequestedMs !== null &&
        Math.abs(target - this.lastRequestedMs) > SEEK_RESET_THRESHOLD_MS
      ) {
        this.epoch += 1;
        this.clearRing();
      }
      this.lastRequestedMs = target;
      const requestEpoch = this.epoch;

      try {
        const frame = await this.reader.getFrameAt(target);
        if (this.disposed || requestEpoch !== this.epoch) {
          // The playhead moved while this was decoding; the frame is stale.
          frame?.close();
          continue;
        }
        if (!frame) continue;
        this.push(target, frame);
        this.options.onFrameReady?.();
      } catch (error) {
        this.options.onError?.(error);
      }
    }
  }

  private push(timeMs: number, frame: VideoFrame): void {
    const index = this.ring.findIndex((entry) => entry.timeMs > timeMs);
    const entry: RingEntry = { timeMs, frame };
    if (index === -1) this.ring.push(entry);
    else this.ring.splice(index, 0, entry);

    while (this.ring.length > this.ringSize) {
      const evicted = this.ring.shift();
      if (!evicted) break;
      // Never close the frame the renderer may still be painting.
      if (evicted.frame === this.display) continue;
      evicted.frame.close();
    }
  }

  private clearRing(): void {
    for (const entry of this.ring) {
      if (entry.frame !== this.display) entry.frame.close();
    }
    this.ring.length = 0;
  }
}
