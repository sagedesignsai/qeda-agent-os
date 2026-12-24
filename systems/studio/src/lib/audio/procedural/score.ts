/**
 * lib/studio/audio/procedural/score.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Renders a complete scored track offline: a music bed, SFX cues mixed over it
 * with ducking, and a -15 LUFS normalisation. Pure, so the same request always
 * yields the same samples and hash.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PROCEDURAL_SAMPLE_RATE } from './format';
import { normalizeToLoudness } from './loudness';
import { scoreWithCues, type SfxCue } from './mix';
import {
  MUSIC_MOODS,
  SFX_KINDS,
  renderMusicBed,
  renderSfx,
  type MusicMood,
  type SfxKind,
} from './synth';
import { hashPcm } from './wav';

export const SCORE_MAX_DURATION_SEC = 600;
export const SCORE_MAX_CUES = 32;

export interface ScoreCue {
  sfx: SfxKind;
  startSec: number;
  gain?: number;
}

export interface ProceduralScoreRequest {
  mood: MusicMood;
  durationSec: number;
  seed?: number;
  cues?: readonly ScoreCue[];
  duckDb?: number;
  targetLufs?: number;
}

export interface RenderedProceduralScore {
  samples: Float32Array;
  hash: string;
  measuredLufs: number;
  targetReached: boolean;
  appliedGainDb: number;
}

/** Returns a human-readable problem, or null when the request can be rendered. */
export function validateProceduralScoreRequest(
  request: ProceduralScoreRequest,
): string | null {
  if (!MUSIC_MOODS.includes(request.mood))
    return `Unknown mood "${request.mood}"`;
  if (!(
    request.durationSec > 0 && request.durationSec <= SCORE_MAX_DURATION_SEC
  )) {
    return `Score duration must be between 0 and ${SCORE_MAX_DURATION_SEC} seconds`;
  }
  const cues = request.cues ?? [];
  if (cues.length > SCORE_MAX_CUES)
    return `A score takes at most ${SCORE_MAX_CUES} cues`;
  for (const [index, cue] of cues.entries()) {
    const label = `Cue ${index + 1}`;
    if (!SFX_KINDS.includes(cue.sfx))
      return `${label} has unknown sound "${cue.sfx}"`;
    if (!(cue.startSec >= 0 && cue.startSec < request.durationSec)) {
      return `${label} must start inside the score`;
    }
    if (cue.gain !== undefined && !(cue.gain > 0 && cue.gain <= 2)) {
      return `${label} gain must be greater than 0 and at most 2`;
    }
  }
  return null;
}

export function renderProceduralScore(
  request: ProceduralScoreRequest,
): RenderedProceduralScore {
  const problem = validateProceduralScoreRequest(request);
  if (problem) throw new Error(problem);

  const bed = renderMusicBed({
    mood: request.mood,
    durationSec: request.durationSec,
    seed: request.seed,
  });
  const cues: SfxCue[] = (request.cues ?? []).map((cue) => ({
    samples: renderSfx(cue.sfx),
    startSec: cue.startSec,
    gain: cue.gain ?? 1,
  }));
  const mixed = scoreWithCues(bed, cues, {
    duckDb: request.duckDb ?? -6,
    sampleRate: PROCEDURAL_SAMPLE_RATE,
  });
  const normalized = normalizeToLoudness(mixed, request.targetLufs ?? -15);

  return {
    samples: normalized.samples,
    hash: hashPcm(normalized.samples),
    measuredLufs: normalized.measuredLufs,
    targetReached: normalized.targetReached,
    appliedGainDb: normalized.appliedGainDb,
  };
}
