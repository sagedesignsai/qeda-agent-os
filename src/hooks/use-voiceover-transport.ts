/**
 * hooks/use-voiceover-transport.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * One audible transport for the Voiceover Studio. The history rows, the script
 * playhead and the section timeline all read from this single audio element, so
 * there is never more than one take playing at once.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TtsAsset } from '@/lib/tts/types';

export interface VoiceoverTransport {
  currentMs: number;
  durationMs: number;
  isPlaying: boolean;
  isLoading: boolean;
  volume: number;
  muted: boolean;
  error: string | null;
  load: (asset: TtsAsset | null, options?: { autoplay?: boolean }) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seekMs: (ms: number) => void;
  seekRatio: (ratio: number) => void;
  setVolume: (volume: number) => void;
  toggleMuted: () => void;
}

function finiteDurationMs(audio: HTMLAudioElement): number | null {
  const seconds = audio.duration;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.round(seconds * 1000);
}

export function useVoiceoverTransport(): VoiceoverTransport {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingAutoplayRef = useRef(false);
  const fallbackDurationRef = useRef(0);
  const activeAssetIdRef = useRef<string | null>(null);

  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    const syncDuration = () => {
      const measured = finiteDurationMs(audio);
      setDurationMs(measured ?? fallbackDurationRef.current);
      if (measured) setIsLoading(false);
    };

    const handleLoaded = () => {
      setIsLoading(false);
      syncDuration();
      if (pendingAutoplayRef.current) {
        pendingAutoplayRef.current = false;
        void audio.play().catch(() => {
          // Chromium can refuse autoplay outside a gesture; the play button is
          // still there, so no error needs to reach the user.
        });
      }
    };
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentMs(Math.round((audio.duration || 0) * 1000));
    };
    const handleTime = () => {
      if (Number.isFinite(audio.currentTime)) {
        setCurrentMs(Math.max(0, Math.round(audio.currentTime * 1000)));
      }
    };
    const handleError = () => {
      setIsLoading(false);
      setError('Could not play this take. The audio file may be unavailable.');
    };
    const handleVolume = () => {
      setVolumeState(audio.volume);
      setMuted(audio.muted);
    };

    audio.addEventListener('loadedmetadata', handleLoaded);
    audio.addEventListener('durationchange', syncDuration);
    audio.addEventListener('canplay', handleLoaded);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('timeupdate', handleTime);
    audio.addEventListener('error', handleError);
    audio.addEventListener('volumechange', handleVolume);

    return () => {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio.removeEventListener('loadedmetadata', handleLoaded);
      audio.removeEventListener('durationchange', syncDuration);
      audio.removeEventListener('canplay', handleLoaded);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('timeupdate', handleTime);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('volumechange', handleVolume);
      audioRef.current = null;
    };
  }, []);

  // A rAF clock keeps the playhead reasonably smooth without re-rendering the
  // whole studio on every native `timeupdate` (which is deliberately sparse).
  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let lastUpdate = 0;
    const tick = (now: number) => {
      if (now - lastUpdate >= 33) {
        lastUpdate = now;
        const audio = audioRef.current;
        if (audio && Number.isFinite(audio.currentTime)) {
          setCurrentMs(Math.max(0, Math.round(audio.currentTime * 1000)));
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [isPlaying]);

  const load = useCallback(
    (asset: TtsAsset | null, options?: { autoplay?: boolean }) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (!asset) {
        activeAssetIdRef.current = null;
        pendingAutoplayRef.current = false;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        fallbackDurationRef.current = 0;
        setCurrentMs(0);
        setDurationMs(0);
        setIsPlaying(false);
        setIsLoading(false);
        setError(null);
        return;
      }

      const sameAsset = activeAssetIdRef.current === asset.id;
      activeAssetIdRef.current = asset.id;
      if (sameAsset) {
        if (options?.autoplay) {
          void audio.play().catch(() => undefined);
        }
        return;
      }

      pendingAutoplayRef.current = options?.autoplay ?? false;
      fallbackDurationRef.current = asset.durationMs ?? 0;
      setCurrentMs(0);
      setDurationMs(asset.durationMs ?? 0);
      setError(null);
      setIsLoading(true);
      setIsPlaying(false);
      audio.src = asset.url;
      audio.load();
    },
    [],
  );

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.currentSrc) return;
    setError(null);
    void audio.play().catch((cause: unknown) => {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not start playback for this take.',
      );
    });
  }, []);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) play();
    else audio.pause();
  }, [play]);

  const seekMs = useCallback((ms: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const limitSeconds = Number.isFinite(audio.duration)
      ? audio.duration
      : fallbackDurationRef.current / 1000;
    const next = Math.max(0, Math.min(limitSeconds || 0, ms / 1000));
    if (!Number.isFinite(next)) return;
    audio.currentTime = next;
    setCurrentMs(Math.round(next * 1000));
  }, []);

  const seekRatio = useCallback(
    (ratio: number) => {
      const total = durationMs > 0 ? durationMs : fallbackDurationRef.current;
      if (total <= 0) return;
      seekMs(Math.max(0, Math.min(1, ratio)) * total);
    },
    [durationMs, seekMs],
  );

  const setVolume = useCallback((next: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(1, next));
    audio.volume = clamped;
    if (clamped > 0 && audio.muted) audio.muted = false;
    setVolumeState(clamped);
    setMuted(audio.muted);
  }, []);

  const toggleMuted = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  }, []);

  return {
    currentMs,
    durationMs,
    isPlaying,
    isLoading,
    volume,
    muted,
    error,
    load,
    play,
    pause,
    toggle,
    seekMs,
    seekRatio,
    setVolume,
    toggleMuted,
  };
}
