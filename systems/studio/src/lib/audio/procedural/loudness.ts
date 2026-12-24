/**
 * lib/studio/audio/procedural/loudness.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Integrated loudness per ITU-R BS.1770-4 for mono 48 kHz audio, plus
 * normalisation to a target such as the -15 LUFS mix standard.
 *
 * Measurement: K-weighting (high shelf, then RLB high-pass), 400 ms blocks with
 * 75% overlap, an absolute gate at -70 LUFS, then a relative gate 10 LU below
 * the ungated mean.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PROCEDURAL_SAMPLE_RATE } from './format';

interface Biquad {
  b: readonly [number, number, number];
  a: readonly [number, number, number];
}

/** BS.1770-4 K-weighting stages, published for 48 kHz. */
const K_HIGH_SHELF: Biquad = {
  b: [1.53512485958697, -2.69169618940638, 1.19839281085285],
  a: [1, -1.69065929318241, 0.73248077421585],
};
const K_HIGH_PASS: Biquad = {
  b: [1, -2, 1],
  a: [1, -1.99004745483398, 0.99007225036621],
};

const BLOCK_SECONDS = 0.4;
const HOP_SECONDS = 0.1;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;

function applyBiquad(input: Float64Array, { b, a }: Biquad): Float64Array {
  const out = new Float64Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = b[0] * x0 + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

function blockLoudness(meanSquare: number): number {
  return meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : -Infinity;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Integrated loudness in LUFS. Returns -Infinity for silence or for input shorter
 * than one 400 ms gating block, since the standard defines no measurement there.
 */
export function measureIntegratedLoudness(
  samples: Float32Array,
  sampleRate: number = PROCEDURAL_SAMPLE_RATE,
): number {
  if (sampleRate !== PROCEDURAL_SAMPLE_RATE) {
    throw new Error(
      'Loudness measurement here is defined for 48 kHz audio only',
    );
  }
  const blockLength = Math.round(BLOCK_SECONDS * sampleRate);
  const hop = Math.round(HOP_SECONDS * sampleRate);
  const weighted = applyBiquad(
    applyBiquad(Float64Array.from(samples), K_HIGH_SHELF),
    K_HIGH_PASS,
  );
  if (weighted.length < blockLength) return -Infinity;

  const meanSquares: number[] = [];
  for (let start = 0; start + blockLength <= weighted.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + blockLength; i++)
      sum += weighted[i] * weighted[i];
    meanSquares.push(sum / blockLength);
  }

  const absoluteGated = meanSquares.filter(
    (meanSquare) => blockLoudness(meanSquare) > ABSOLUTE_GATE_LUFS,
  );
  if (absoluteGated.length === 0) return -Infinity;

  const relativeThreshold =
    blockLoudness(mean(absoluteGated)) + RELATIVE_GATE_LU;
  const relativeGated = absoluteGated.filter(
    (meanSquare) => blockLoudness(meanSquare) > relativeThreshold,
  );
  return blockLoudness(mean(relativeGated));
}

export interface NormalizedAudio {
  samples: Float32Array;
  /** Gain actually applied, which is less than requested when the peak ceiling limits it. */
  appliedGainDb: number;
  measuredLufs: number;
  /** False when the peak ceiling stopped the gain short of the requested loudness. */
  targetReached: boolean;
}

const PEAK_CEILING = 1;

/**
 * Scale audio toward `targetLufs`. Gain is never allowed to push a sample past full
 * scale: if the target would clip, the gain stops at the peak ceiling and
 * `targetReached` reports it. Silence is returned unchanged.
 */
export function normalizeToLoudness(
  samples: Float32Array,
  targetLufs = -15,
): NormalizedAudio {
  const measuredLufs = measureIntegratedLoudness(samples);
  if (!Number.isFinite(measuredLufs)) {
    return {
      samples: Float32Array.from(samples),
      appliedGainDb: 0,
      measuredLufs,
      targetReached: false,
    };
  }

  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  const requestedGain = Math.pow(10, (targetLufs - measuredLufs) / 20);
  const peakLimitedGain = peak > 0 ? PEAK_CEILING / peak : Infinity;
  const gain = Math.min(requestedGain, peakLimitedGain);

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
  return {
    samples: out,
    appliedGainDb: 20 * Math.log10(gain),
    measuredLufs,
    targetReached: gain === requestedGain,
  };
}
