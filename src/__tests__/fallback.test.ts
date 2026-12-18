import {
  buildModelChain,
  describeFallbackReason,
  isOutputChunk,
  isRetryableProviderError,
  resolveChain,
} from '../main/ai/fallback';

const allConfigured = () => true;
const noneConfigured = () => false;

describe('buildModelChain', () => {
  it('always tries the user selection first', async () => {
    const chain = await buildModelChain({
      activeProvider: 'openrouter',
      activeModel: 'qwen/qwen3.8-27b:free',
      isConfigured: allConfigured,
    });

    expect(chain[0]).toEqual({
      providerId: 'openrouter',
      modelId: 'qwen/qwen3.8-27b:free',
    });
  });

  it('never repeats the active provider as a fallback', async () => {
    const chain = await buildModelChain({
      activeProvider: 'groq',
      activeModel: 'openai/gpt-oss-120b',
      isConfigured: allConfigured,
    });

    expect(chain.filter((t) => t.providerId === 'groq')).toHaveLength(1);
  });

  it('only includes configured providers', async () => {
    const chain = await buildModelChain({
      activeProvider: 'openrouter',
      activeModel: 'qwen/qwen3.8-27b:free',
      isConfigured: (id) => id === 'groq',
    });

    expect(chain.map((t) => t.providerId)).toEqual(['openrouter', 'groq']);
  });

  it('skips providers with no curated default model', async () => {
    // Cohere has keys but no curated model, so it cannot be offered as a
    // fallback without an extra /models round-trip. It is still allowed as the
    // primary when the user picked it and supplied a model id.
    const chain = await buildModelChain({
      activeProvider: 'cohere',
      activeModel: 'command-a',
      isConfigured: allConfigured,
    });

    expect(chain[0].providerId).toBe('cohere');
    expect(chain.slice(1).map((t) => t.providerId)).not.toContain('cohere');
  });

  it("uses each fallback provider's curated free model", async () => {
    const chain = await buildModelChain({
      activeProvider: 'cohere',
      activeModel: 'command-a',
      isConfigured: (id) => id === 'groq',
    });

    expect(chain[1]).toEqual({
      providerId: 'groq',
      modelId: 'openai/gpt-oss-120b',
    });
  });

  it('tries NVIDIA Kimi K3.1 Pro before Groq as the first fallback', async () => {
    const chain = await buildModelChain({
      activeProvider: 'cohere',
      activeModel: 'command-a',
      isConfigured: (id) => id === 'nvidia' || id === 'groq',
      maxAttempts: 3,
    });

    expect(chain).toEqual([
      { providerId: 'cohere', modelId: 'command-a' },
      { providerId: 'nvidia', modelId: 'moonshotai/kimi-k3.1-pro' },
      { providerId: 'groq', modelId: 'openai/gpt-oss-120b' },
    ]);
  });

  it('caps the number of attempts', async () => {
    const chain = await buildModelChain({
      activeProvider: 'openrouter',
      activeModel: 'qwen/qwen3.8-27b:free',
      isConfigured: allConfigured,
      maxAttempts: 2,
    });

    expect(chain).toHaveLength(2);
  });

  it('returns nothing when no provider is configured', async () => {
    const chain = await buildModelChain({
      activeProvider: 'groq',
      activeModel: 'openai/gpt-oss-120b',
      isConfigured: noneConfigured,
      maxAttempts: 3,
    });

    // The primary is still included; it is the user's explicit choice.
    expect(chain).toEqual([
      { providerId: 'groq', modelId: 'openai/gpt-oss-120b' },
    ]);
  });

  it('uses an installed Ollama model when one exists', async () => {
    const chain = await buildModelChain({
      activeProvider: 'groq',
      activeModel: 'openai/gpt-oss-120b',
      isConfigured: (id) => id === 'ollama',
      getInstalledModels: async () => ['llava:7b', 'qwen3.5:0.8b'],
    });

    expect(chain[1]).toEqual({
      providerId: 'ollama',
      modelId: 'llava:7b',
    });
  });

  it('skips Ollama when nothing is installed instead of using a curated id', async () => {
    const chain = await buildModelChain({
      activeProvider: 'groq',
      activeModel: 'openai/gpt-oss-120b',
      isConfigured: (id) => id === 'ollama',
      getInstalledModels: async () => [],
    });

    // Curated ids are `ollama pull` suggestions, not proof of installation.
    expect(chain.map((t) => t.providerId)).toEqual(['groq']);
  });

  it('skips Ollama when the installed-model lookup fails', async () => {
    const chain = await buildModelChain({
      activeProvider: 'groq',
      activeModel: 'openai/gpt-oss-120b',
      isConfigured: (id) => id === 'ollama',
      getInstalledModels: async () => {
        throw new Error('ollama is not running');
      },
    });

    expect(chain.map((t) => t.providerId)).toEqual(['groq']);
  });
});

describe('resolveChain', () => {
  it('refuses to run without a selected model', async () => {
    expect(
      await resolveChain({
        activeProvider: 'cohere',
        activeModel: '',
        fallbackEnabled: true,
        isConfigured: allConfigured,
      }),
    ).toEqual([]);
  });

  it('returns only the primary when fallback is disabled', async () => {
    const chain = await resolveChain({
      activeProvider: 'openrouter',
      activeModel: 'qwen/qwen3.8-27b:free',
      fallbackEnabled: false,
      isConfigured: allConfigured,
    });

    expect(chain).toEqual([
      { providerId: 'openrouter', modelId: 'qwen/qwen3.8-27b:free' },
    ]);
  });

  it('trims the selected model id', async () => {
    const chain = await resolveChain({
      activeProvider: 'groq',
      activeModel: '  openai/gpt-oss-120b  ',
      fallbackEnabled: false,
      isConfigured: allConfigured,
    });

    expect(chain[0].modelId).toBe('openai/gpt-oss-120b');
  });
});

describe('isRetryableProviderError', () => {
  it('retries on rate limits, quota issues, and upstream failures', () => {
    expect(isRetryableProviderError({ statusCode: 429 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 503 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 500 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 408 })).toBe(true);
  });

  it('retries on provider-side rejections and catalog issues', () => {
    // 400 from strict providers (e.g. Groq reasoning_content rejection or context window)
    expect(isRetryableProviderError({ statusCode: 400 })).toBe(true);
    // 401/402/403/404 from expired keys, unpaid credits, or decommissioned models
    expect(isRetryableProviderError({ statusCode: 401 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 402 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 403 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 404 })).toBe(true);
  });

  it('explains a missing authentication header distinctly from a bad key', () => {
    expect(
      describeFallbackReason({
        statusCode: 401,
        responseBody: '{"error":{"message":"Missing Authentication header"}}',
      }),
    ).toBe('API key was not sent by the provider client');
    expect(
      describeFallbackReason({
        statusCode: 401,
        responseBody: '{"error":{"message":"Invalid API key"}}',
      }),
    ).toBe('provider rejected the API key');
  });

  it('detects AI SDK typed provider error markers', () => {
    expect(
      isRetryableProviderError({
        [Symbol.for('vercel.ai.error.AI_NoSuchModelError')]: true,
      }),
    ).toBe(true);
    expect(
      isRetryableProviderError({
        [Symbol.for('vercel.ai.error.AI_UnsupportedFunctionalityError')]: true,
      }),
    ).toBe(true);
    expect(
      isRetryableProviderError({
        [Symbol.for('vercel.ai.error.AI_EmptyResponseBodyError')]: true,
      }),
    ).toBe(true);
    expect(
      isRetryableProviderError({
        [Symbol.for('vercel.ai.error.AI_StreamProviderError')]: true,
      }),
    ).toBe(true);
  });

  it('does not retry aborted requests or local client errors', () => {
    expect(isRetryableProviderError({ name: 'AbortError' })).toBe(false);
    expect(
      isRetryableProviderError({
        name: 'AI_RetryError',
        reason: 'abort',
      }),
    ).toBe(false);
    expect(
      isRetryableProviderError({
        [Symbol.for('vercel.ai.error.AI_MessageConversionError')]: true,
      }),
    ).toBe(false);
    expect(
      isRetryableProviderError({
        [Symbol.for('vercel.ai.error.AI_InvalidArgumentError')]: true,
      }),
    ).toBe(false);
  });

  it('unwraps the SDK RetryError to find the real cause', () => {
    expect(isRetryableProviderError({ lastError: { statusCode: 429 } })).toBe(
      true,
    );
    expect(isRetryableProviderError({ lastError: { statusCode: 400 } })).toBe(
      true,
    );
    expect(
      isRetryableProviderError({
        errors: [{ statusCode: 429 }],
      }),
    ).toBe(true);
  });

  it('unwraps `cause` chains', () => {
    expect(isRetryableProviderError({ cause: { status: 503 } })).toBe(true);
    expect(isRetryableProviderError({ cause: { statusCode: 404 } })).toBe(true);
  });

  it('trusts an explicit isRetryable flag', () => {
    expect(isRetryableProviderError({ isRetryable: true })).toBe(true);
  });

  it('sniffs transient network messages', () => {
    expect(isRetryableProviderError(new Error('fetch failed'))).toBe(true);
    expect(isRetryableProviderError(new Error('Rate limit exceeded'))).toBe(
      true,
    );
    expect(isRetryableProviderError(new Error('socket hang up'))).toBe(true);
    expect(isRetryableProviderError(new Error('bad gateway'))).toBe(true);
  });

  it('handles junk without throwing', () => {
    expect(isRetryableProviderError(undefined)).toBe(false);
    expect(isRetryableProviderError(null)).toBe(false);
    expect(isRetryableProviderError('429')).toBe(false);
    // Bounded unwrapping: a self-referential chain must not recurse forever.
    const loop: { cause?: unknown } = {};
    loop.cause = loop;
    expect(isRetryableProviderError(loop)).toBe(false);
  });
});

describe('isOutputChunk', () => {
  it('counts chunks the renderer actually shows', () => {
    expect(isOutputChunk('text-delta')).toBe(true);
    expect(isOutputChunk('reasoning-delta')).toBe(true);
    expect(isOutputChunk('tool-call')).toBe(true);
    expect(isOutputChunk('tool-result')).toBe(true);
  });

  it('ignores lifecycle chunks emitted before a provider error', () => {
    // The SDK emits `start` before failing, so treating it as output would
    // make every failed attempt look committed and disable fallback.
    expect(isOutputChunk('start')).toBe(false);
    expect(isOutputChunk('start-step')).toBe(false);
    expect(isOutputChunk('finish-step')).toBe(false);
    expect(isOutputChunk('finish')).toBe(false);
    expect(isOutputChunk(undefined)).toBe(false);
  });
});

describe('describeFallbackReason', () => {
  it('names the common cases and unwraps RetryError', () => {
    expect(describeFallbackReason({ statusCode: 429 })).toBe(
      'rate limit reached',
    );
    expect(describeFallbackReason({ statusCode: 400 })).toBe(
      'request rejected by provider (HTTP 400)',
    );
    expect(describeFallbackReason({ statusCode: 401 })).toBe(
      'invalid or expired API key (HTTP 401)',
    );
    expect(describeFallbackReason({ statusCode: 404 })).toBe(
      'model not found or decommissioned (HTTP 404)',
    );
    expect(describeFallbackReason({ statusCode: 502 })).toBe(
      'provider error (HTTP 502)',
    );
    expect(
      describeFallbackReason({
        lastError: { statusCode: 429 },
      }),
    ).toBe('rate limit reached');
    expect(describeFallbackReason(new Error('fetch failed'))).toBe(
      'network connection failed',
    );
    expect(describeFallbackReason(undefined)).toBe('provider unavailable');
  });
});
