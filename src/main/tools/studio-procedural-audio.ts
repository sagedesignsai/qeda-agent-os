/**
 * tools/studio-procedural-audio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Agent tool that scores a project with offline procedural audio. The rendered
 * WAV is content-addressed under the app's studio folder and lands as one
 * editable audio clip. No external audio assets are involved.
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
} from '../../lib/studio/audio/procedural/score.js';
import {
  MUSIC_MOODS,
  SFX_KINDS,
} from '../../lib/studio/audio/procedural/synth.js';
import { encodeWav16 } from '../../lib/studio/audio/procedural/wav.js';
import { placeAudioAsset } from '../../lib/studio/editing/procedural-audio.js';
import { createMediaAsset } from '../../lib/studio/editing/media.js';
import type { StudioTake } from '../../lib/studio/types.js';
import type { StudioEditingToolContext } from './studio-editing.js';

export interface StudioProceduralAudioToolContext extends StudioEditingToolContext {
  /** Directory for rendered scores. Files are named by content hash, so re-renders reuse them. */
  audioOutputDir: string;
}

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

        const request = {
          mood,
          durationSec: durationMs / 1000,
          seed,
          cues: (cues ?? []).map((cue) => ({
            sfx: cue.sfx,
            startSec: cue.atMs / 1000,
            gain: cue.gain,
          })),
        };
        const problem = validateProceduralScoreRequest(request);
        if (problem) return { success: false, error: problem };

        const rendered = renderProceduralScore(request);
        const file = writeProceduralScoreWav(
          ctx.audioOutputDir,
          rendered.hash,
          rendered.samples,
        );
        const asset = createMediaAsset({
          path: file,
          kind: 'audio',
          name: `Procedural score (${mood})`,
          durationMs,
        });

        const withAsset: StudioTake = {
          ...take,
          mediaAssets: [...(take.mediaAssets ?? []), asset],
        };
        const placed = placeAudioAsset(withAsset, {
          assetId: asset.id,
          startMs,
        });
        if (placed.error) return { success: false, error: placed.error };

        const saved = persist(placed.take);
        ctx.notify();
        return {
          success: true,
          takeId: saved.id,
          assetId: asset.id,
          clipId: placed.clipId,
          cueCount: cues?.length ?? 0,
          measuredLufs: Number(rendered.measuredLufs.toFixed(1)),
          targetReached: rendered.targetReached,
        };
      },
    }),
  };
}
