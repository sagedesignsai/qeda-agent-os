/**
 * lib/studio/audio/procedural/synth.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Deterministic sound effects and music beds. The same arguments always yield
 * identical samples, so preview, export and the golden-hash tests agree. Only
 * the seeded PRNG is used for noise; there is no Math.random, clock or Web
 * Audio dependency.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { mulberry32 } from '../../render/prng';
import { PROCEDURAL_SAMPLE_RATE } from './format';

export const SFX_KINDS = ['click', 'tick', 'pop', 'chime', 'whoosh'] as const;
export type SfxKind = (typeof SFX_KINDS)[number];

export const MUSIC_MOODS = ['calm', 'driving', 'tense'] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];

/**
 * Cues peak about 14 dB under full scale. The whole scored mix is normalised
 * afterwards, which adds roughly 7 dB at -15 LUFS. Hotter cues, especially the
 * noisy ones with a high peak-to-loudness ratio, would push that gain past full scale.
 */
export const SFX_CUE_PEAK = 0.2;
const TWO_PI = Math.PI * 2;

const SFX_DURATION_MS: Record<SfxKind, number> = {
  click: 30,
  tick: 60,
  pop: 180,
  chime: 700,
  whoosh: 600,
};

type SfxRenderer = (out: Float32Array, rand: () => number) => void;

const SFX_RENDERERS: Record<SfxKind, SfxRenderer> = {
  click(out, rand) {
    for (let i = 0; i < out.length; i++) {
      const t = i / PROCEDURAL_SAMPLE_RATE;
      out[i] = (rand() * 2 - 1) * Math.exp(-t * 900);
    }
  },
  tick(out) {
    for (let i = 0; i < out.length; i++) {
      const t = i / PROCEDURAL_SAMPLE_RATE;
      out[i] = Math.sin(TWO_PI * 2200 * t) * Math.exp(-t * 70);
    }
  },
  pop(out) {
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / PROCEDURAL_SAMPLE_RATE;
      const frequency = 420 * Math.exp(-t * 12) + 140;
      phase += (TWO_PI * frequency) / PROCEDURAL_SAMPLE_RATE;
      out[i] = Math.sin(phase) * Math.exp(-t * 22);
    }
  },
  chime(out) {
    for (let i = 0; i < out.length; i++) {
      const t = i / PROCEDURAL_SAMPLE_RATE;
      const tone =
        Math.sin(TWO_PI * 880 * t) + 0.5 * Math.sin(TWO_PI * 1320 * t);
      out[i] = tone * Math.exp(-t * 5);
    }
  },
  whoosh(out, rand) {
    let smoothed = 0;
    for (let i = 0; i < out.length; i++) {
      const progress = i / out.length;
      const coefficient = 0.02 + 0.28 * progress;
      smoothed += coefficient * (rand() * 2 - 1 - smoothed);
      out[i] = smoothed * Math.sin(Math.PI * progress);
    }
  },
};

function normalizePeak(samples: Float32Array, peak: number): Float32Array {
  let max = 0;
  for (const value of samples) max = Math.max(max, Math.abs(value));
  if (max === 0) return samples;
  const gain = peak / max;
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

export interface SfxOptions {
  seed?: number;
}

/** A short one-shot cue. Peak-normalised so every kind sits at the same level before mixing. */
export function renderSfx(
  kind: SfxKind,
  options: SfxOptions = {},
): Float32Array {
  const length = Math.max(
    1,
    Math.round((SFX_DURATION_MS[kind] / 1000) * PROCEDURAL_SAMPLE_RATE),
  );
  const out = new Float32Array(length);
  SFX_RENDERERS[kind](out, mulberry32(options.seed ?? 1));
  return normalizePeak(out, SFX_CUE_PEAK);
}

interface MoodSpec {
  bpm: number;
  rootHz: number;
  /** Semitone offsets from the root, one chord per bar, cycled. */
  chords: readonly (readonly number[])[];
  padLevel: number;
  bassLevel: number;
  hats: boolean;
}

const MOODS: Record<MusicMood, MoodSpec> = {
  calm: {
    bpm: 72,
    rootHz: 110,
    chords: [
      [0, 4, 7],
      [5, 9, 12],
      [7, 11, 14],
      [0, 4, 7],
    ],
    padLevel: 0.1,
    bassLevel: 0.18,
    hats: false,
  },
  driving: {
    bpm: 124,
    rootHz: 98,
    chords: [
      [0, 3, 7],
      [8, 12, 15],
      [10, 14, 17],
      [7, 11, 14],
    ],
    padLevel: 0.06,
    bassLevel: 0.22,
    hats: true,
  },
  tense: {
    bpm: 88,
    rootHz: 82.4,
    chords: [
      [0, 3, 6],
      [1, 4, 7],
      [0, 3, 6],
      [-4, 0, 3],
    ],
    padLevel: 0.09,
    bassLevel: 0.2,
    hats: false,
  },
};

const FADE_SAMPLES = Math.round(0.02 * PROCEDURAL_SAMPLE_RATE);

export interface MusicBedOptions {
  mood: MusicMood;
  durationSec: number;
  seed?: number;
}

/** A looping-friendly music bed: a slow pad, a beat-synced bass pulse, and optional hats. */
export function renderMusicBed({
  mood,
  durationSec,
  seed = 1,
}: MusicBedOptions): Float32Array {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('Music bed duration must be a positive number of seconds');
  }
  const spec = MOODS[mood];
  const length = Math.round(durationSec * PROCEDURAL_SAMPLE_RATE);
  const out = new Float32Array(length);
  const rand = mulberry32(seed);

  const beatSamples = (60 / spec.bpm) * PROCEDURAL_SAMPLE_RATE;
  const barSamples = beatSamples * 4;
  const halfBeatSamples = beatSamples / 2;

  for (let i = 0; i < length; i++) {
    const t = i / PROCEDURAL_SAMPLE_RATE;
    const chord = spec.chords[Math.floor(i / barSamples) % spec.chords.length];
    const swell = 0.75 + 0.25 * Math.sin(TWO_PI * 0.25 * t);

    let value = 0;
    for (const semitones of chord) {
      const frequency = spec.rootHz * 2 * Math.pow(2, semitones / 12);
      value +=
        (Math.sin(TWO_PI * frequency * t) * spec.padLevel * swell) /
        chord.length;
    }

    const beatPosition = (i % beatSamples) / PROCEDURAL_SAMPLE_RATE;
    const bassFrequency = spec.rootHz * Math.pow(2, chord[0] / 12);
    const bassEnvelope = Math.exp(-beatPosition / 0.3);
    value +=
      Math.sin(TWO_PI * bassFrequency * t) * bassEnvelope * spec.bassLevel;

    if (spec.hats && Math.floor(i / halfBeatSamples) % 2 === 1) {
      const hatPosition = (i % halfBeatSamples) / PROCEDURAL_SAMPLE_RATE;
      value += (rand() * 2 - 1) * Math.exp(-hatPosition / 0.012) * 0.05;
    }

    out[i] = value;
  }

  for (let i = 0; i < FADE_SAMPLES && i < length; i++) {
    const fade = i / FADE_SAMPLES;
    out[i] *= fade;
    out[length - 1 - i] *= fade;
  }
  return out;
}
