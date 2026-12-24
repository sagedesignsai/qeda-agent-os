/**
 * lib/studio/render/webcodecs/mediabunny-session.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The only module in the preview frame-source stack that knows about
 * Mediabunny. Everything else talks to `AssetSession` / `ClipFrameReader`.
 *
 * Assets are served over `qeda-media://studio-media-asset/<id>`, which the main
 * process answers with range support; `UrlSource` relies on that for seeking.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  ALL_FORMATS,
  Input,
  UrlSource,
  VideoSampleSink,
  type InputVideoTrack,
} from 'mediabunny';
import { studioMediaAssetUrl } from '../../media';
import type { AssetSession } from './asset-session-pool';
import {
  SampleStreamReader,
  type DecodedSampleHandle,
  type SampleStreamSource,
} from './sample-stream-reader';

/**
 * Enough for the packet index plus a GOP either side of the playhead. Bigger
 * caches multiply by the number of assets in a project.
 */
const SOURCE_CACHE_BYTES = 64 * 1024 * 1024;

/**
 * `VideoSampleSink` exposes both decode shapes the preview needs: a seek for a
 * scrub and a forward stream for playback. `SampleStreamReader` decides which
 * one a given playhead position should use.
 */
class MediabunnyFrameSource implements SampleStreamSource {
  private readonly sink: VideoSampleSink;

  constructor(track: InputVideoTrack) {
    // Decoders are owned by the shared `Input` and closed with the session, so
    // one sink per reader is all this needs.
    this.sink = new VideoSampleSink(track);
  }

  seek(timeSec: number): Promise<DecodedSampleHandle | null> {
    return this.sink.getSample(timeSec);
  }

  stream(startSec: number): AsyncGenerator<DecodedSampleHandle, void, unknown> {
    return this.sink.samples(startSec);
  }
}

/**
 * Open one asset as a shareable session.
 *
 * Rejects (so the caller falls back to `<video>`) when the asset has no video
 * track or this build cannot decode its codec — the two cases where a decoder
 * path would otherwise render nothing at all.
 */
export async function openStudioMediaAssetSession(
  assetId: string,
): Promise<AssetSession> {
  const input = new Input({
    source: new UrlSource(studioMediaAssetUrl(assetId), {
      maxCacheSize: SOURCE_CACHE_BYTES,
      parallelism: 2,
    }),
    formats: ALL_FORMATS,
  });

  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) {
      throw new Error(`Media asset ${assetId} has no video track`);
    }
    if (!(await track.canDecode())) {
      throw new Error(
        `Media asset ${assetId} uses a codec this build cannot decode`,
      );
    }

    let closed = false;
    return {
      createReader: () =>
        new SampleStreamReader(new MediabunnyFrameSource(track)),
      close: () => {
        if (closed) return;
        closed = true;
        input.dispose();
      },
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}
