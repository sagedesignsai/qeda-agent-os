import { parseVisionModelSpec } from '@/main/ai/vision-provider';

describe('parseVisionModelSpec', () => {
  it('splits on the first slash so nested model ids survive', () => {
    expect(
      parseVisionModelSpec('openrouter/nvidia/nemotron-3.5-super-vl:free'),
    ).toEqual({
      providerId: 'openrouter',
      modelId: 'nvidia/nemotron-3.5-super-vl:free',
    });
  });

  it('accepts an explicit ollama vision model', () => {
    expect(parseVisionModelSpec('ollama/llava:7b')).toEqual({
      providerId: 'ollama',
      modelId: 'llava:7b',
    });
  });

  it('rejects empty and offline-only specs', () => {
    expect(parseVisionModelSpec('')).toBeNull();
    expect(parseVisionModelSpec('   ')).toBeNull();
    expect(parseVisionModelSpec('offline/some-model')).toBeNull();
  });
});