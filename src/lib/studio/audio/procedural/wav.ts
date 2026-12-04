/**
 * lib/studio/audio/procedural/wav.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * 16-bit PCM mono WAV encoding, and a stable hash of the quantised samples for
 * golden-output tests. The hash works on the exact bytes that reach the file,
 * so it changes only when the audible output does.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PROCEDURAL_SAMPLE_RATE } from './format';

const HEADER_BYTES = 44;
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0
    ? Math.round(clamped * 32768)
    : Math.round(clamped * 32767);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++)
    view.setUint8(offset + i, text.charCodeAt(i));
}

export function encodeWav16(
  samples: Float32Array,
  sampleRate: number = PROCEDURAL_SAMPLE_RATE,
): Uint8Array {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < samples.length; i++) {
    view.setInt16(HEADER_BYTES + i * 2, toInt16(samples[i]), true);
  }
  return new Uint8Array(buffer);
}

/** FNV-1a over the little-endian 16-bit PCM bytes, as eight hex digits. */
export function hashPcm(samples: Float32Array): string {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < samples.length; i++) {
    const value = toInt16(samples[i]) & 0xffff;
    hash ^= value & 0xff;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
    hash ^= value >>> 8;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
