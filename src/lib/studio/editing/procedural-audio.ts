/**
 * lib/studio/editing/procedural-audio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Places a rendered procedural score on the audio lane as one ordinary, editable
 * audio clip. Preview and export already mix audio media assets, so no new
 * playback path is needed.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { StudioTake } from '../types';
import { materializeProjectTracks } from './materialize';
import { addClipFromAsset, autoCreateTracks } from './media';

export interface PlaceAudioAssetInput {
  assetId: string;
  startMs?: number;
}

export function placeAudioAsset(
  take: StudioTake,
  input: PlaceAudioAssetInput,
): { take: StudioTake; clipId?: string; error?: string } {
  const withTracks = autoCreateTracks(materializeProjectTracks(take), {
    withAudio: true,
  });
  if (!withTracks.audioTrackId) {
    return { take, error: 'Could not create an audio track for the score' };
  }
  return addClipFromAsset(withTracks.take, {
    assetId: input.assetId,
    trackId: withTracks.audioTrackId,
    startMs: input.startMs ?? 0,
  });
}
