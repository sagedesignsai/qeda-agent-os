/**
 * __tests__/vision-media.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Ensures generated local media URLs can be passed safely to vision scoring.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const mockScoreAsset = jest.fn();

jest.mock('electron', () => {
  let userData = '';
  return {
    app: {
      getPath: (name: string) => (name === 'userData' ? userData : os.tmpdir()),
      __setUserData: (dir: string) => {
        userData = dir;
      },
    },
  };
});

jest.mock('../main/ai/vision-system', () => ({
  visionSystem: {
    scoreAsset: (...args: unknown[]) => mockScoreAsset(...args),
  },
}));

import { app } from 'electron';
import { visionTools } from '../main/tools/vision';

describe('scorePreview generated media URLs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'vision-media-test-'));
    (app as unknown as { __setUserData: (dir: string) => void }).__setUserData(tmpDir);
    mockScoreAsset.mockResolvedValue({
      success: true,
      data: { match: 0.9, issues: [], strengths: [], suggestions: [] },
      modelUsed: 'test-vision',
      timingMs: 1,
    });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    mockScoreAsset.mockReset();
  });

  it('resolves and scores generated illustration URLs', async () => {
    const illustrationDir = path.join(tmpDir, 'illustrations');
    mkdirSync(illustrationDir, { recursive: true });
    const filePath = path.join(illustrationDir, 'ill_test.png');
    writeFileSync(filePath, Buffer.from([137, 80, 78, 71]));

    const result = await visionTools.scorePreview.execute!(
      {
        imageUrl: 'qeda-media://illustration/ill_test.png',
        brief: 'A clean chart with a bright accent',
      },
      { toolCallId: 'score-1', messages: [], context: undefined as never },
    );

    expect(result).toEqual(expect.objectContaining({ success: true, match: 0.9 }));
    expect(mockScoreAsset).toHaveBeenCalledWith(
      filePath,
      'A clean chart with a bright accent',
      undefined,
    );
  });

  it('refuses external URLs and paths outside the generated-media allow-list', async () => {
    const external = await visionTools.scorePreview.execute!(
      {
        imageUrl: 'https://example.com/preview.png',
        brief: 'A generated illustration',
      },
      { toolCallId: 'score-2', messages: [], context: undefined as never },
    );
    expect(external).toEqual(
      expect.objectContaining({ success: false, error: expect.stringMatching(/qeda-media/i) }),
    );
    expect(mockScoreAsset).not.toHaveBeenCalled();
  });
});
