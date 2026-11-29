jest.mock('../main/ai/settings', () => ({
  getSettings: jest.fn(),
}));

import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { getSettings } from '../main/ai/settings';
import {
  listProviderModels,
  resolveApiKey,
  resolveModel,
} from '../main/ai/provider';
import type { AppSettings } from '../main/ai/settings';

describe('provider model resolution', () => {
  it('uses Anthropic Messages API provider instead of the OpenAI-compatible adapter', () => {
    const model = { modelId: 'claude-test' };
    const anthropicModel = jest.fn(() => model);
    (createAnthropic as jest.Mock).mockReturnValue(anthropicModel);
    (getSettings as jest.Mock).mockReturnValue({
      activeProvider: 'anthropic',
      activeModel: 'claude-test',
      providers: { anthropic: { apiKey: 'test-key' } },
    } satisfies AppSettings);

    expect(resolveModel('anthropic', 'claude-test')).toBe(model);
    expect(createAnthropic).toHaveBeenCalledWith({ apiKey: 'test-key' });
    expect(anthropicModel).toHaveBeenCalledWith('claude-test');
    expect(createOpenAICompatible).not.toHaveBeenCalled();
  });

  it('uses OLLAMA_BASE_URL when listing locally installed models', async () => {
    const previousUrl = process.env.OLLAMA_BASE_URL;
    process.env.OLLAMA_BASE_URL = 'http://ollama.example:11434/v1';
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ models: [{ name: 'llama3.2:latest' }] }),
    });
    const previousFetch = global.fetch;
    global.fetch = fetchMock as typeof fetch;
    (getSettings as jest.Mock).mockReturnValue({
      activeProvider: 'groq',
      activeModel: 'test-model',
      providers: {},
    } satisfies AppSettings);

    try {
      await expect(listProviderModels('ollama')).resolves.toEqual({
        models: ['llama3.2:latest'],
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://ollama.example:11434/api/tags',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    } finally {
      global.fetch = previousFetch;
      if (previousUrl === undefined) delete process.env.OLLAMA_BASE_URL;
      else process.env.OLLAMA_BASE_URL = previousUrl;
    }
  });
});

describe('Alibaba Token Plan credentials', () => {
  const ENV_NAMES = [
    'ALIBABA_TOKEN_PLAN_API_KEY',
    'ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT',
    'ALIBABA_API_KEY',
    'ALIBABA_OPENAI_ENDPOINT',
  ] as const;

  const savedEnv = new Map<string, string | undefined>();
  let previousFetch: typeof global.fetch;

  function alibabaSettings(
    apiKeySource: 'settings' | 'environment' = 'environment',
    apiKey?: string,
  ): AppSettings {
    return {
      activeProvider: 'alibaba-token-plan',
      activeModel: 'qwen4-max',
      providers: {
        'alibaba-token-plan': { apiKeySource, ...(apiKey ? { apiKey } : {}) },
      },
    } satisfies AppSettings;
  }

  beforeEach(() => {
    savedEnv.clear();
    for (const name of ENV_NAMES) {
      savedEnv.set(name, process.env[name]);
      delete process.env[name];
    }
    previousFetch = global.fetch;
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = previousFetch;
    for (const [name, value] of savedEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('pairs the token-plan key with the token-plan endpoint, without rotating to the workspace key', async () => {
    process.env.ALIBABA_TOKEN_PLAN_API_KEY = 'token-plan-key';
    process.env.ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT =
      'https://token-plan.example/compatible-mode/v1/';
    process.env.ALIBABA_API_KEY = 'workspace-key';
    process.env.ALIBABA_OPENAI_ENDPOINT =
      'https://workspace.example/compatible-mode/v1';

    const settings = alibabaSettings();
    (getSettings as jest.Mock).mockReturnValue(settings);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: 'qwen4-max' }] }),
    });
    global.fetch = fetchMock as typeof fetch;

    // Repeated resolution must keep the same pair: the two keys are for
    // different workspaces, so rotating between them would 401 on every
    // second call.
    expect(resolveApiKey('alibaba-token-plan', settings)).toBe(
      'token-plan-key',
    );
    expect(resolveApiKey('alibaba-token-plan', settings)).toBe(
      'token-plan-key',
    );

    await expect(listProviderModels('alibaba-token-plan')).resolves.toEqual({
      models: ['qwen4-max'],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://token-plan.example/compatible-mode/v1/models',
      expect.objectContaining({
        headers: { Authorization: 'Bearer token-plan-key' },
      }),
    );
  });

  it('falls back to a complete workspace pair rather than mixing key and endpoint', async () => {
    // Token Plan endpoint is present but its key is not, so that pair is
    // unusable and must not borrow the workspace key.
    process.env.ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT =
      'https://token-plan.example/compatible-mode/v1';
    process.env.ALIBABA_API_KEY = 'workspace-key';
    process.env.ALIBABA_OPENAI_ENDPOINT =
      'https://workspace.example/compatible-mode/v1';

    const settings = alibabaSettings();
    (getSettings as jest.Mock).mockReturnValue(settings);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: 'qwen4-max' }] }),
    });
    global.fetch = fetchMock as typeof fetch;

    expect(resolveApiKey('alibaba-token-plan', settings)).toBe('workspace-key');
    await expect(listProviderModels('alibaba-token-plan')).resolves.toEqual({
      models: ['qwen4-max'],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://workspace.example/compatible-mode/v1/models',
      expect.objectContaining({
        headers: { Authorization: 'Bearer workspace-key' },
      }),
    );
  });

  it('still honours an explicitly saved key when Settings is the chosen source', () => {
    process.env.ALIBABA_TOKEN_PLAN_API_KEY = 'token-plan-key';
    process.env.ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT =
      'https://token-plan.example/compatible-mode/v1';
    process.env.ALIBABA_API_KEY = 'workspace-key';
    process.env.ALIBABA_OPENAI_ENDPOINT =
      'https://workspace.example/compatible-mode/v1';

    expect(
      resolveApiKey(
        'alibaba-token-plan',
        alibabaSettings('settings', 'saved-key'),
      ),
    ).toBe('saved-key');
  });
});
