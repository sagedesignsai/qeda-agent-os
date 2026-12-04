/**
 * __tests__/studio-procedural-score-into-take.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared render path used by the agent tool and the timeline control: writes a
 * content-addressed WAV, places it as an audio clip, and rejects bad requests.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderScoreIntoTake } from '../main/tools/studio-procedural-audio';
import type { StudioTake } from '../lib/studio/types';

function emptyTake(): StudioTake {
  return {
    id: 'take-1',
    projectId: null,
    title: 'Demo',
    durationMs: 10_000,
    tracks: [],
    mediaAssets: [],
  } as unknown as StudioTake;
}

describe('renderScoreIntoTake', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'procedural-score-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, { recursive: true, force: true });
  });

  it('writes the score as a WAV and places it on the audio lane', () => {
    const result = renderScoreIntoTake(
      emptyTake(),
      { mood: 'calm', durationSec: 4, cues: [{ sfx: 'tick', startSec: 1 }] },
      outputDir,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [file] = fs.readdirSync(outputDir);
    expect(file).toMatch(/^procedural-score-[0-9a-f]{8}\.wav$/);
    expect(result.take.tracks?.some((track) => track.type === 'audio')).toBe(
      true,
    );
    expect(
      result.take.mediaAssets?.some((asset) => asset.id === result.assetId),
    ).toBe(true);
  });

  it('reuses the same file when the same score is rendered again', () => {
    const request = { mood: 'tense' as const, durationSec: 3, cues: [] };
    renderScoreIntoTake(emptyTake(), request, outputDir);
    renderScoreIntoTake(emptyTake(), request, outputDir);

    expect(fs.readdirSync(outputDir)).toHaveLength(1);
  });

  it('returns the validation problem and writes nothing for an invalid score', () => {
    const result = renderScoreIntoTake(
      emptyTake(),
      { mood: 'calm', durationSec: 2, cues: [{ sfx: 'click', startSec: 5 }] },
      outputDir,
    );

    expect(result).toEqual({
      ok: false,
      error: 'Cue 1 must start inside the score',
    });
    expect(fs.readdirSync(outputDir)).toHaveLength(0);
  });
});
