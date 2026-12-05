/**
 * tools/studio-procedural-audio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Scores a take with offline procedural audio. The rendered WAV is
 * content-addressed under the app's studio folder and lands as one editable
 * audio clip. The agent tool and the timeline UI both call `renderScoreIntoTake`,
 * so they produce identical results.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';
import {
  SCORE_MAX_CUES,
  SCORE_MAX_DURATION_SEC,
  renderProceduralScore,
  validateProceduralScoreRequest,
  type ProceduralScoreRequest,
} from '../../lib/studio/audio/procedural/score.js';
import {
  MUSIC_MOODS,
  SFX_KINDS,
} from '../../lib/studio/audio/procedural/synth.js';
import { encodeWav16 } from '../../lib/studio/audio/procedural/wav.js';
import { createMediaAsset } from '../../lib/studio/editing/media.js';
import { placeAudioAsset } from '../../lib/studio/editing/procedural-audio.js';
import type { StudioTake } from '../../lib/studio/types.js';
import type { StudioEditingToolContext } from './studio-editing.js';

export interface StudioProceduralAudioToolContext extends StudioEditingToolContext {
  /** Directory for rendered scores. Files are named by content hash, so re-renders reuse them. */
  audioOutputDir: string;
}

export interface ScoreIntoTakeInput extends ProceduralScoreRequest {
  startMs?: number;
}

export type ScoreIntoTakeResult =
  | {
      ok: true;
      take: StudioTake;
      assetId: string;
      clipId?: string;
      measuredLufs: number;
      targetReached: boolean;
    }
  | { ok: false; error: string };

const takeIdSchema = z
  .string()
  .optional()
  .describe('Take/project id (defaults to the active take)');

function writeProceduralScoreWav(
  dir: string,
  hash: string,
  samples: Float32Array,
): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `procedural-score-${hash}.wav`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, encodeWav16(samples));
  return file;
}

/** Render a score and place it on the take's audio lane. The caller persists the returned take. */
export function renderScoreIntoTake(
  take: StudioTake,
  input: ScoreIntoTakeInput,
  audioOutputDir: string,
): ScoreIntoTakeResult {
  const problem = validateProceduralScoreRequest(input);
  if (problem) return { ok: false, error: problem };

  const rendered = renderProceduralScore(input);
  const file = writeProceduralScoreWav(
    audioOutputDir,
    rendered.hash,
    rendered.samples,
  );
  const asset = createMediaAsset({
    path: file,
    kind: 'audio',
    name: `Procedural score (${input.mood})`,
    durationMs: Math.round(input.durationSec * 1000),
  });

  const withAsset: StudioTake = {
    ...take,
    mediaAssets: [...(take.mediaAssets ?? []), asset],
  };
  const placed = placeAudioAsset(withAsset, {
    assetId: asset.id,
    startMs: input.startMs,
  });
  if (placed.error) return { ok: false, error: placed.error };

  return {
    ok: true,
    take: placed.take,
    assetId: asset.id,
    clipId: placed.clipId,
    measuredLufs: rendered.measuredLufs,
    targetReached: rendered.targetReached,
  };
}

export function createStudioProceduralAudioTools(
  ctx: StudioProceduralAudioToolContext,
) {
  const persist = (take: StudioTake): StudioTake => ctx.persist?.(take) ?? take;

  return {
    addProceduralScore: tool({
      description: `Score the project with a procedural music bed and SFX cues rendered offline (no external audio). The score is normalised to -15 LUFS and lands as one editable audio clip on the audio lane. Cue times are milliseconds from the start of the score. Accepts at most ${SCORE_MAX_CUES} cues and ${SCORE_MAX_DURATION_SEC} seconds.`,
      inputSchema: z.object({
        takeId: takeIdSchema,
        mood: z.enum(MUSIC_MOODS).describe('Music bed mood'),
        durationMs: z
          .number()
          .min(1000)
          .max(SCORE_MAX_DURATION_SEC * 1000)
          .describe('Score length in milliseconds'),
        seed: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Seed for the bed and noisy cues'),
        cues: z
          .array(
            z.object({
              sfx: z.enum(SFX_KINDS).describe('Sound effect to place'),
              atMs: z
                .number()
                .min(0)
                .describe('Cue start, ms from the start of the score'),
              gain: z
                .number()
                .gt(0)
                .max(2)
                .optional()
                .describe('Relative cue level, default 1'),
            }),
          )
          .max(SCORE_MAX_CUES)
          .optional(),
        startMs: z
          .number()
          .min(0)
          .optional()
          .describe('Timeline position for the score clip (defaults to 0)'),
      }),
      execute: async ({ takeId, mood, durationMs, seed, cues, startMs }) => {
        const take = ctx.resolveTake(takeId);
        if (!take) {
          return {
            success: false,
            error: `Take ${takeId || '(active)'} not found. Record or open a Studio project first.`,
          };
        }

        const result = renderScoreIntoTake(
          take,
          {
            mood,
            durationSec: durationMs / 1000,
            seed,
            cues: (cues ?? []).map((cue) => ({
              sfx: cue.sfx,
              startSec: cue.atMs / 1000,
              gain: cue.gain,
            })),
            startMs,
          },
          ctx.audioOutputDir,
        );
        if (!result.ok) return { success: false, error: result.error };

        const saved = persist(result.take);
        ctx.notify();
        return {
          success: true,
          takeId: saved.id,
          assetId: result.assetId,
          clipId: result.clipId,
          cueCount: cues?.length ?? 0,
          measuredLufs: Number(result.measuredLufs.toFixed(1)),
          targetReached: result.targetReached,
        };
      },
    }),
  };
}
