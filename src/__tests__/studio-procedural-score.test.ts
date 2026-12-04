/**
 * __tests__/studio-procedural-score.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Scored-track rendering and timeline placement for procedural audio.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  renderProceduralScore,
  validateProceduralScoreRequest,
  type ProceduralScoreRequest,
} from '../lib/studio/audio/procedural/score';
import { measureIntegratedLoudness } from '../lib/studio/audio/procedural/loudness';
import type { SfxKind } from '../lib/studio/audio/procedural/synth';
import { placeAudioAsset } from '../lib/studio/editing/procedural-audio';
import { createMediaAsset } from '../lib/studio/editing/media';
import type { StudioTake } from '../lib/studio/types';

function request(
  overrides: Partial<ProceduralScoreRequest> = {},
): ProceduralScoreRequest {
  return {
    mood: 'driving',
    durationSec: 6,
    seed: 7,
    cues: [
      { sfx: 'whoosh', startSec: 1 },
      { sfx: 'chime', startSec: 3 },
    ],
    ...overrides,
  };
}

function emptyTake(overrides: Partial<StudioTake> = {}): StudioTake {
  return {
    id: 'take-1',
    projectId: null,
    title: 'Demo',
    description: null,
    sourceType: 'screen',
    sourceName: null,
    durationMs: 10_000,
    videoPath: '',
    audioPath: null,
    mouseEventsPath: null,
    cuts: [],
    zooms: [],
    captions: [],
    effects: [],
    overlays: [],
    socialKit: null,
    createdAt: 0,
    updatedAt: 0,
    tracks: [],
    mediaAssets: [],
    ...overrides,
  } as unknown as StudioTake;
}

describe('validateProceduralScoreRequest', () => {
  it('accepts a well-formed request', () => {
    expect(validateProceduralScoreRequest(request())).toBeNull();
  });

  it('rejects a cue that starts after the score ends', () => {
    expect(
      validateProceduralScoreRequest(
        request({ cues: [{ sfx: 'click', startSec: 9 }] }),
      ),
    ).toMatch(/Cue 1 must start inside the score/);
  });

  it('rejects an unknown sound', () => {
    expect(
      validateProceduralScoreRequest(
        request({ cues: [{ sfx: 'boom' as SfxKind, startSec: 1 }] }),
      ),
    ).toMatch(/unknown sound "boom"/);
  });

  it('rejects an out-of-range cue gain', () => {
    expect(
      validateProceduralScoreRequest(
        request({ cues: [{ sfx: 'pop', startSec: 1, gain: 3 }] }),
      ),
    ).toMatch(/gain must be/);
  });

  it('rejects a score with too many cues', () => {
    const cues = Array.from({ length: 33 }, () => ({
      sfx: 'tick' as const,
      startSec: 1,
    }));
    expect(validateProceduralScoreRequest(request({ cues }))).toMatch(
      /at most 32 cues/,
    );
  });
});

describe('renderProceduralScore', () => {
  it('renders the same request to the same hash', () => {
    expect(renderProceduralScore(request()).hash).toBe(
      renderProceduralScore(request()).hash,
    );
  });

  it('normalises the scored track to -15 LUFS within the peak ceiling', () => {
    const rendered = renderProceduralScore(request());
    expect(rendered.targetReached).toBe(true);
    expect(measureIntegratedLoudness(rendered.samples)).toBeCloseTo(-15, 1);
  });

  it('throws on an invalid request instead of rendering partial audio', () => {
    expect(() => renderProceduralScore(request({ durationSec: 0 }))).toThrow(
      /duration/,
    );
  });
});

describe('placeAudioAsset', () => {
  it('creates an audio lane and places the score as one clip at the requested start', () => {
    const asset = createMediaAsset({
      path: '/tmp/procedural-score.wav',
      kind: 'audio',
      name: 'Procedural score',
      durationMs: 6000,
    });
    const placed = placeAudioAsset(emptyTake({ mediaAssets: [asset] }), {
      assetId: asset.id,
      startMs: 1000,
    });

    expect(placed.error).toBeUndefined();
    const audioTrack = placed.take.tracks?.find(
      (track) => track.type === 'audio',
    );
    expect(audioTrack).toBeDefined();
    const clip = audioTrack?.clips.find((item) => item.id === placed.clipId);
    expect(clip?.mediaAssetId).toBe(asset.id);
    expect(clip?.startMs).toBe(1000);
  });

  it('reports a missing asset without changing the take', () => {
    const take = emptyTake();
    const placed = placeAudioAsset(take, { assetId: 'missing-asset' });
    expect(placed.error).toMatch(/not found/);
    expect(placed.take.mediaAssets ?? []).toHaveLength(0);
  });
});
