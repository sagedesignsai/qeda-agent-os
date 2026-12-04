/**
 * __tests__/studio-procedural-audio.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Procedural audio core (phase 8): deterministic output hashes, BS.1770
 * loudness and the -15 LUFS target, music ducking, cue scoring and WAV encoding.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PROCEDURAL_SAMPLE_RATE } from '../lib/studio/audio/procedural/format';
import {
  MUSIC_MOODS,
  SFX_CUE_PEAK,
  SFX_KINDS,
  renderMusicBed,
  renderSfx,
} from '../lib/studio/audio/procedural/synth';
import {
  measureIntegratedLoudness,
  normalizeToLoudness,
} from '../lib/studio/audio/procedural/loudness';
import {
  applyDucking,
  buildDuckingEnvelope,
} from '../lib/studio/audio/procedural/ducking';
import { scoreWithCues } from '../lib/studio/audio/procedural/mix';
import {
  encodeWav16,
  hashPcm,
  toInt16,
} from '../lib/studio/audio/procedural/wav';

const SR = PROCEDURAL_SAMPLE_RATE;
const DUCK_6_DB = Math.pow(10, -6 / 20);

function sine(
  frequency: number,
  seconds: number,
  amplitude: number,
): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / SR);
  }
  return out;
}

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function peak(samples: Float32Array): number {
  let max = 0;
  for (const value of samples) max = Math.max(max, Math.abs(value));
  return max;
}

describe('procedural sound effects', () => {
  it.each(SFX_KINDS)('renders %s identically on every call', (kind) => {
    expect(hashPcm(renderSfx(kind))).toBe(hashPcm(renderSfx(kind)));
  });

  it('gives every kind a distinct output', () => {
    const hashes = new Set(SFX_KINDS.map((kind) => hashPcm(renderSfx(kind))));
    expect(hashes.size).toBe(SFX_KINDS.length);
  });

  it('peaks at the shared cue level and stays finite', () => {
    for (const kind of SFX_KINDS) {
      const samples = renderSfx(kind);
      expect(samples.every(Number.isFinite)).toBe(true);
      expect(peak(samples)).toBeCloseTo(SFX_CUE_PEAK, 6);
    }
  });

  it('varies noise-based cues with the seed but leaves tonal cues unchanged', () => {
    expect(hashPcm(renderSfx('click', { seed: 2 }))).not.toBe(
      hashPcm(renderSfx('click')),
    );
    expect(hashPcm(renderSfx('tick', { seed: 2 }))).toBe(
      hashPcm(renderSfx('tick')),
    );
  });
});

describe('procedural music beds', () => {
  it.each(MUSIC_MOODS)(
    'renders the %s mood identically for the same seed',
    (mood) => {
      const first = renderMusicBed({ mood, durationSec: 3, seed: 5 });
      const second = renderMusicBed({ mood, durationSec: 3, seed: 5 });
      expect(hashPcm(first)).toBe(hashPcm(second));
    },
  );

  it('changes with the seed when the mood uses noise hats', () => {
    const seedOne = renderMusicBed({
      mood: 'driving',
      durationSec: 3,
      seed: 1,
    });
    const seedTwo = renderMusicBed({
      mood: 'driving',
      durationSec: 3,
      seed: 2,
    });
    expect(hashPcm(seedOne)).not.toBe(hashPcm(seedTwo));
  });

  it('fades both ends so the bed cannot click', () => {
    const bed = renderMusicBed({ mood: 'tense', durationSec: 2 });
    expect(Math.abs(bed[0])).toBe(0);
    expect(Math.abs(bed[bed.length - 1])).toBe(0);
  });

  it('rejects a non-positive duration', () => {
    expect(() => renderMusicBed({ mood: 'calm', durationSec: 0 })).toThrow(
      /positive/,
    );
  });
});

describe('BS.1770 loudness measurement', () => {
  it('reports silence as -Infinity', () => {
    expect(measureIntegratedLoudness(new Float32Array(SR * 2))).toBe(-Infinity);
  });

  it('is linear in power: doubling the amplitude adds about 6.02 dB', () => {
    const tone = sine(1000, 2, 0.1);
    const doubled = tone.map((value) => value * 2);
    const difference =
      measureIntegratedLoudness(doubled) - measureIntegratedLoudness(tone);
    expect(difference).toBeCloseTo(20 * Math.log10(2), 2);
  });

  it('excludes fully silent blocks from the integrated reading', () => {
    const tone = sine(1000, 3, 0.2);
    const withSilence = concat(tone, new Float32Array(SR * 2));
    expect(
      Math.abs(
        measureIntegratedLoudness(withSilence) -
          measureIntegratedLoudness(tone),
      ),
    ).toBeLessThan(0.3);
  });

  it('normalises a bed to the -15 LUFS target', () => {
    const bed = renderMusicBed({ mood: 'calm', durationSec: 8, seed: 3 });
    const normalized = normalizeToLoudness(bed, -15);
    expect(normalized.targetReached).toBe(true);
    expect(measureIntegratedLoudness(normalized.samples)).toBeCloseTo(-15, 1);
  });

  it('stops at the peak ceiling and reports the miss instead of clipping', () => {
    const loud = sine(1000, 2, 0.5);
    const normalized = normalizeToLoudness(loud, 0);
    expect(normalized.targetReached).toBe(false);
    expect(peak(normalized.samples)).toBeCloseTo(1, 6);
    expect(measureIntegratedLoudness(normalized.samples)).toBeLessThan(0);
  });

  it('returns silence unchanged rather than inventing gain', () => {
    const silence = new Float32Array(SR);
    const normalized = normalizeToLoudness(silence, -15);
    expect(normalized.appliedGainDb).toBe(0);
    expect(peak(normalized.samples)).toBe(0);
  });
});

describe('music ducking', () => {
  it('dips during a cue and recovers after release', () => {
    const envelope = buildDuckingEnvelope(SR * 3, [
      { startSec: 0.5, durationSec: 0.2 },
    ]);
    expect(envelope[Math.round(0.1 * SR)]).toBe(1);
    expect(envelope[Math.round(0.6 * SR)]).toBeCloseTo(DUCK_6_DB, 2);
    expect(envelope[Math.round(2.5 * SR)]).toBeGreaterThan(0.99);
  });

  it('rejects a positive depth', () => {
    expect(() => buildDuckingEnvelope(100, [], { depthDb: 3 })).toThrow(
      /zero or negative/,
    );
  });

  it('applies the envelope sample by sample', () => {
    const samples = new Float32Array([1, 1, 1]);
    const envelope = new Float32Array([1, 0.5, 0.25]);
    expect(Array.from(applyDucking(samples, envelope))).toEqual([1, 0.5, 0.25]);
  });

  it('rejects mismatched lengths', () => {
    expect(() =>
      applyDucking(new Float32Array(2), new Float32Array(3)),
    ).toThrow(/match/);
  });
});

describe('scoring a demo with cues', () => {
  it('produces the same hash on repeat and normalises to -15 LUFS', () => {
    const bed = renderMusicBed({ mood: 'driving', durationSec: 6, seed: 7 });
    const cues = [
      { samples: renderSfx('whoosh'), startSec: 1 },
      { samples: renderSfx('chime'), startSec: 3 },
    ];

    const first = scoreWithCues(bed, cues);
    const second = scoreWithCues(bed, cues);
    expect(hashPcm(first)).toBe(hashPcm(second));

    const mixed = normalizeToLoudness(first, -15);
    expect(mixed.targetReached).toBe(true);
    expect(measureIntegratedLoudness(mixed.samples)).toBeCloseTo(-15, 1);
  });

  it('ducks the bed only inside the cue window', () => {
    const bed = new Float32Array(SR * 3).fill(0.3);
    const silentCue = new Float32Array(Math.round(0.2 * SR));
    const scored = scoreWithCues(bed, [{ samples: silentCue, startSec: 1 }], {
      duckDb: -12,
    });

    expect(scored[Math.round(0.5 * SR)]).toBeCloseTo(0.3, 6);
    expect(scored[Math.round(1.15 * SR)]).toBeCloseTo(
      0.3 * Math.pow(10, -12 / 20),
      2,
    );
    expect(scored[Math.round(2.5 * SR)]).toBeCloseTo(0.3, 2);
  });

  it('truncates cues that run past the end of the bed', () => {
    const bed = new Float32Array(SR / 10);
    const scored = scoreWithCues(bed, [
      { samples: renderSfx('chime'), startSec: 0.05 },
    ]);
    expect(scored.length).toBe(bed.length);
  });
});

describe('WAV encoding', () => {
  it('writes a 16-bit mono RIFF header with the sample rate and data length', () => {
    const samples = renderSfx('pop');
    const bytes = encodeWav16(samples);
    const view = new DataView(bytes.buffer);
    const tag = (offset: number) =>
      String.fromCharCode(...Array.from(bytes.slice(offset, offset + 4)));

    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(tag(12)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(SR);
    expect(view.getUint16(34, true)).toBe(16);
    expect(tag(36)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(bytes.length).toBe(44 + samples.length * 2);
  });

  it('clamps out-of-range samples when quantising', () => {
    expect(toInt16(2)).toBe(32767);
    expect(toInt16(-2)).toBe(-32768);
    expect(toInt16(0)).toBe(0);
  });
});
