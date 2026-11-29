import fs from 'node:fs/promises';
import { generateText } from 'ai';
import {
  resolveVisionModel,
  selectVisionModel,
} from '@/main/ai/vision-provider';
import { critiqueReference } from '@/main/builder/reference-critic';

jest.mock('node:fs/promises', () => ({
  __esModule: true,
  default: { readFile: jest.fn() },
}));

jest.mock('ai', () => ({
  __esModule: true,
  generateText: jest.fn(),
}));

jest.mock('@/main/ai/vision-provider', () => ({
  __esModule: true,
  selectVisionModel: jest.fn(),
  resolveVisionModel: jest.fn(),
}));

const readFile = fs.readFile as jest.MockedFunction<typeof fs.readFile>;
const generate = generateText as jest.MockedFunction<typeof generateText>;
const select = selectVisionModel as jest.MockedFunction<typeof selectVisionModel>;
const resolve = resolveVisionModel as jest.MockedFunction<typeof resolveVisionModel>;

describe('reference critic vision selection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    readFile.mockResolvedValue(Buffer.from('image'));
    resolve.mockReturnValue({} as never);
  });

  it('uses automatic vision selection when no explicit setting is present', async () => {
    select.mockResolvedValue({
      providerId: 'openrouter',
      modelId: 'nvidia/nemotron-3.5-super-vl:free',
      modelName: 'Nemotron VL',
      offline: false,
      reason: 'Automatic',
    });
    generate.mockResolvedValue({
      text: JSON.stringify({ match: 0.72, issues: ['roof too flat'] }),
    } as never);

    const result = await critiqueReference({
      referencePath: '/tmp/reference.png',
      renderPath: '/tmp/render.png',
      brief: 'Sports complex',
    });

    expect(select).toHaveBeenCalledWith('asset-scoring');
    expect(resolve).toHaveBeenCalledWith(
      'openrouter',
      'nvidia/nemotron-3.5-super-vl:free',
    );
    expect(generate).toHaveBeenCalled();
    expect(result).toMatchObject({
      skipped: false,
      match: 0.72,
      issues: ['roof too flat'],
    });
  });

  it('skips cleanly when no vision model can serve the task', async () => {
    select.mockResolvedValue(null);
    const result = await critiqueReference({
      referencePath: '/tmp/reference.png',
      renderPath: '/tmp/render.png',
      brief: 'Sports complex',
    });
    expect(result.skipped).toBe(true);
    expect(result.reason).toContain('Settings → AI & Models → Vision model');
    expect(generate).not.toHaveBeenCalled();
  });
});