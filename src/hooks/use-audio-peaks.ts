/**
 * hooks/use-audio-peaks.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Decode a real audio asset and bucket it into waveform peaks.
 *
 * The Voiceover Studio must never draw a decorative "looks like audio" shape:
 * rows and timeline blocks show the actual decoded envelope, and a failed decode
 * renders a neutral baseline instead. Decoding is cached per URL, de-duplicated
 * while in flight, and limited to a couple of concurrent jobs so opening a long
 * history does not block playback.
 */

import { useEffect, useState } from 'react';
import { computePeaksFromFloat32 } from '@/lib/studio/audio-peaks';

const PEAKS_PER_SECOND = 64;
const MAX_PEAKS = 6000;
const MAX_CONCURRENT_DECODES = 2;

const peaksCache = new Map<string, Float32Array | null>();
const inFlight = new Map<string, Promise<Float32Array | null>>();

let sharedContext: AudioContext | null = null;
let activeDecodes = 0;
const decodeQueue: Array<() => void> = [];

function schedule<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeDecodes += 1;
      void task()
        .then(resolve, reject)
        .finally(() => {
          activeDecodes -= 1;
          const next = decodeQueue.shift();
          if (next) next();
        });
    };
    if (activeDecodes < MAX_CONCURRENT_DECODES) run();
    else decodeQueue.push(run);
  });
}

function getAudioContext(): AudioContext {
  if (!sharedContext || sharedContext.state === 'closed') {
    sharedContext = new AudioContext();
  }
  return sharedContext;
}

async function decodePeaks(url: string): Promise<Float32Array | null> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not read audio (HTTP ${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength === 0) return null;

  const context = getAudioContext();
  const buffer = await context.decodeAudioData(bytes.slice(0));
  if (!buffer.length) return null;

  const channels = buffer.numberOfChannels;
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < channels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      mono[i] += data[i] / channels;
    }
  }

  return computePeaksFromFloat32(mono, {
    sampleRate: buffer.sampleRate,
    peaksPerSecond: PEAKS_PER_SECOND,
    maxPeaks: MAX_PEAKS,
    amplitudeScale: 2.2,
  });
}

function loadPeaks(url: string): Promise<Float32Array | null> {
  const existing = inFlight.get(url);
  if (existing) return existing;

  const promise = schedule(() => decodePeaks(url))
    .then((peaks) => {
      const value = peaks && peaks.length > 0 ? peaks : null;
      peaksCache.set(url, value);
      return value;
    })
    .catch((error: unknown) => {
      console.warn('Voiceover waveform unavailable:', error);
      peaksCache.set(url, null);
      return null;
    })
    .finally(() => {
      inFlight.delete(url);
    });

  inFlight.set(url, promise);
  return promise;
}

export interface AudioPeaksState {
  peaks: Float32Array | null;
  loading: boolean;
  failed: boolean;
}

export function useAudioPeaks(
  url: string | null | undefined,
  enabled = true,
): AudioPeaksState {
  const [peaks, setPeaks] = useState<Float32Array | null>(() =>
    url ? (peaksCache.get(url) ?? null) : null,
  );
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!url || !enabled) {
      if (!url) {
        setPeaks(null);
        setLoading(false);
        setFailed(false);
      }
      return;
    }

    if (peaksCache.has(url)) {
      const cached = peaksCache.get(url) ?? null;
      setPeaks(cached);
      setLoading(false);
      setFailed(cached === null);
      return;
    }

    let cancelled = false;
    setPeaks(null);
    setLoading(true);
    setFailed(false);

    void loadPeaks(url).then((next) => {
      if (cancelled) return;
      setPeaks(next);
      setLoading(false);
      setFailed(next === null);
    });

    return () => {
      cancelled = true;
    };
  }, [url, enabled]);

  return { peaks, loading, failed };
}
