/**
 * lib/studio/render/webcodecs/sample-stream-reader.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Turns a decoder into a playback-friendly frame source.
 *
 * Random access — `seek to the frame at t` — means seek to the previous keyframe
 * and decode forward to `t`. Doing that once per rendered frame, 60 times a
 * second, per clip throws away the decoder's progress every tick and caps the
 * preview at roughly one frame per seek. That is fine for a scrub (one request
 * per pointer move) and ruinous for playback.
 *
 * This reader keeps a forward run alive instead. While the playhead advances, it
 * pulls from a presentation-ordered stream and consumes each sample at most
 * once; a scrub, a jump, or a broken read tears the run down and does exactly
 * one random-access seek, which is all a scrub needs.
 *
 * Like `ClipSampleSource` this never hands out a frame it still owns: every
 * frame it returns was created from a sample and is closed by the caller.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ClipFrameReader } from './clip-sample-source';

/** One decoded sample, as much of Mediabunny's `VideoSample` as this needs. */
export interface DecodedSampleHandle {
  /** Presentation timestamp in seconds. */
  readonly timestamp: number;
  /** A frame independent of this handle; closing the handle must not close it. */
  toVideoFrame(): VideoFrame;
  close(): void;
}

/**
 * The two decode shapes this reader needs. `mediabunny-session.ts` adapts a
 * `VideoSampleSink`; tests can hand in a fake.
 */
export interface SampleStreamSource {
  /** The last sample at or before `timeSec`. */
  seek(timeSec: number): Promise<DecodedSampleHandle | null>;
  /** Samples in presentation order, starting at `timeSec` (inclusive). */
  stream(startSec: number): AsyncGenerator<DecodedSampleHandle, void, unknown>;
}

export interface SampleStreamReaderOptions {
  /**
   * How far ahead of the last served frame the playhead may move before this is
   * treated as a jump. Also bounds how much video one catch-up pull decodes.
   */
  forwardWindowSec?: number;
  /**
   * A step this far *backwards* is playhead jitter, not a seek. Real backward
   * jumps go through `seek`.
   */
  backwardToleranceSec?: number;
}

/** Long enough that frame-rate jitter never trips it, short enough to be a jump. */
export const DEFAULT_FORWARD_WINDOW_SEC = 1.5;
export const DEFAULT_BACKWARD_TOLERANCE_SEC = 0.2;

const TIMESTAMP_EPSILON_SEC = 1e-4;

export class SampleStreamReader implements ClipFrameReader {
  private stream: AsyncGenerator<DecodedSampleHandle, void, unknown> | null =
    null;
  /** The next sample in presentation order; heads every pull. */
  private head: DecodedSampleHandle | null = null;
  /** Timestamp of the newest frame handed out; the stream's decode position. */
  private lastServedSec: number | null = null;
  /** The stream ran to the end of the track; do not reopen it at the same spot. */
  private streamEnded = false;
  /** The last stream read threw; the next request re-seeks instead of stalling. */
  private streamErrored = false;
  /** Settles once a torn-down stream stopped touching the decoder. */
  private closing: Promise<void> | null = null;
  private disposed = false;
  private readonly forwardWindowSec: number;
  private readonly backwardToleranceSec: number;

  constructor(
    private readonly source: SampleStreamSource,
    options: SampleStreamReaderOptions = {},
  ) {
    this.forwardWindowSec = Math.max(
      0,
      options.forwardWindowSec ?? DEFAULT_FORWARD_WINDOW_SEC,
    );
    this.backwardToleranceSec = Math.max(
      0,
      options.backwardToleranceSec ?? DEFAULT_BACKWARD_TOLERANCE_SEC,
    );
  }

  async getFrameAt(sourceMs: number): Promise<VideoFrame | null> {
    if (this.disposed) return null;
    const target = Math.max(0, sourceMs) / 1000;
    const last = this.lastServedSec;

    // Nothing decoded yet: the first request is always a seek.
    if (last === null) {
      this.closeStream();
      return this.seekTo(target);
    }

    const delta = target - last;
    if (delta <= TIMESTAMP_EPSILON_SEC && delta >= -this.backwardToleranceSec) {
      // The frame already handed out covers this playhead, and no newer one is
      // due yet: keep the caller painting it instead of decoding anything.
      return null;
    }
    if (delta < 0 || delta > this.forwardWindowSec) {
      // A scrub or a jump: one seek, then playback resumes forward from there.
      this.closeStream();
      return this.seekTo(target);
    }
    if (!this.stream && !this.streamEnded) {
      this.openStream(last + TIMESTAMP_EPSILON_SEC);
    }
    if (!this.stream) return null;
    const frame = await this.pullTo(target);
    if (frame || !this.streamErrored) return frame;
    this.streamErrored = false;
    this.closeStream();
    return this.seekTo(target);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.closeStream();
  }

  /**
   * Consume every sample that starts at or before `targetSec`, returning the
   * newest of them. Returns null when no new frame is due yet — the caller keeps
   * the frame it already has, exactly as a `<video>` would hold its last frame.
   */
  private async pullTo(targetSec: number): Promise<VideoFrame | null> {
    let frame: VideoFrame | null = null;
    for (;;) {
      if (!this.head) {
        const next = await this.readNext();
        if (!next) {
          if (this.stream) this.endStream();
          return frame;
        }
        this.head = next;
      }
      const sample = this.head;
      // The sample is in the future: keep it for the next pull.
      if (sample.timestamp > targetSec) return frame;

      this.head = null;
      const timestamp = sample.timestamp;
      const alreadyServed =
        this.lastServedSec !== null &&
        timestamp <= this.lastServedSec + TIMESTAMP_EPSILON_SEC;
      try {
        // A stream may re-yield the frame it was opened on; that one is already
        // on screen, so decode past it instead of painting it twice.
        if (!alreadyServed) {
          frame?.close();
          frame = sample.toVideoFrame();
        }
      } finally {
        sample.close();
      }
      if (this.lastServedSec === null || timestamp > this.lastServedSec) {
        this.lastServedSec = timestamp;
      }
    }
  }

  private async readNext(): Promise<DecodedSampleHandle | null> {
    const stream = this.stream;
    if (!stream) return null;
    try {
      const result = await stream.next();
      return result.done ? null : result.value;
    } catch {
      // A broken read ends the run; the caller re-seeks rather than freezing
      // the clip on a stale frame.
      this.streamErrored = true;
      return null;
    }
  }

  private async seekTo(timeSec: number): Promise<VideoFrame | null> {
    // An explicit seek is a fresh position, so streaming may start again.
    this.streamEnded = false;
    this.streamErrored = false;
    // Let the previous run finish releasing the decoder before steering it.
    const closing = this.closing;
    this.closing = null;
    if (closing) await closing;
    const sample = await this.source.seek(Math.max(0, timeSec));
    if (this.disposed) {
      sample?.close();
      return null;
    }
    if (!sample) return null;
    try {
      const frame = sample.toVideoFrame();
      this.lastServedSec = sample.timestamp;
      return frame;
    } finally {
      sample.close();
    }
  }

    private openStream(startSec: number): void {
    this.head = null;
    this.stream = this.source.stream(startSec);
  }

  private endStream(): void {
    this.streamEnded = true;
    this.closeStream();
  }

  private closeStream(): void {
    const stream = this.stream;
    this.stream = null;
    this.head?.close();
    this.head = null;
    if (!stream) return;
    try {
      this.closing = Promise.resolve(stream.return(undefined)).then(
        () => undefined,
        () => undefined,
      );
    } catch {
      // Already finished; nothing to release.
    }
  }
}
