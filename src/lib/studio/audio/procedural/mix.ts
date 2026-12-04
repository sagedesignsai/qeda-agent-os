/**
 * lib/studio/audio/procedural/mix.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Scores a music bed with timed SFX cues. The bed is ducked under every cue, and
 * cues are summed on top without re-ducking. Cues that run past the end of the
 * bed are truncated.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PROCEDURAL_SAMPLE_RATE } from './format';
import { applyDucking, buildDuckingEnvelope } from './ducking';

export interface SfxCue {
  samples: Float32Array;
  startSec: number;
  gain?: number;
}

export interface ScoreOptions {
  duckDb?: number;
  sampleRate?: number;
}

export function scoreWithCues(
  bed: Float32Array,
  cues: readonly SfxCue[],
  options: ScoreOptions = {},
): Float32Array {
  const sampleRate = options.sampleRate ?? PROCEDURAL_SAMPLE_RATE;
  const windows = cues.map((cue) => ({
    startSec: cue.startSec,
    durationSec: cue.samples.length / sampleRate,
  }));
  const envelope = buildDuckingEnvelope(bed.length, windows, {
    depthDb: options.duckDb ?? -6,
    sampleRate,
  });
  const out = applyDucking(bed, envelope);

  for (const cue of cues) {
    const start = Math.round(cue.startSec * sampleRate);
    const gain = cue.gain ?? 1;
    for (let j = 0; j < cue.samples.length; j++) {
      const index = start + j;
      if (index < 0) continue;
      if (index >= out.length) break;
      out[index] += cue.samples[j] * gain;
    }
  }
  return out;
}
