/**
 * lib/studio/audio/procedural/ducking.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Music ducking: a gain envelope that dips while cues play, with a fast attack
 * on the dip and a slower release back to unity.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PROCEDURAL_SAMPLE_RATE } from './format';

export interface DuckWindow {
  startSec: number;
  durationSec: number;
}

export interface DuckingOptions {
  /** Reduction while a cue is active, in dB. Must be zero or negative. */
  depthDb?: number;
  attackMs?: number;
  releaseMs?: number;
  sampleRate?: number;
}

export function buildDuckingEnvelope(
  length: number,
  windows: readonly DuckWindow[],
  options: DuckingOptions = {},
): Float32Array {
  const depthDb = options.depthDb ?? -6;
  if (depthDb > 0) throw new Error('Ducking depth must be zero or negative');
  const sampleRate = options.sampleRate ?? PROCEDURAL_SAMPLE_RATE;
  const depthGain = Math.pow(10, depthDb / 20);
  const attackCoefficient =
    1 - Math.exp(-1 / (((options.attackMs ?? 10) / 1000) * sampleRate));
  const releaseCoefficient =
    1 - Math.exp(-1 / (((options.releaseMs ?? 250) / 1000) * sampleRate));

  const active = new Uint8Array(length);
  for (const window of windows) {
    const first = Math.max(0, Math.floor(window.startSec * sampleRate));
    const last = Math.min(
      length,
      Math.ceil((window.startSec + window.durationSec) * sampleRate),
    );
    active.fill(1, first, last);
  }

  const envelope = new Float32Array(length);
  let gain = 1;
  for (let i = 0; i < length; i++) {
    const target = active[i] ? depthGain : 1;
    const coefficient = target < gain ? attackCoefficient : releaseCoefficient;
    gain += (target - gain) * coefficient;
    envelope[i] = gain;
  }
  return envelope;
}

export function applyDucking(
  samples: Float32Array,
  envelope: Float32Array,
): Float32Array {
  if (samples.length !== envelope.length) {
    throw new Error('Ducking envelope must match the audio length');
  }
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * envelope[i];
  return out;
}
