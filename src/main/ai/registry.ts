/**
 * ai/registry.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The provider registry — the single source of truth for every backend the app
 * can talk to through `@ai-sdk/openai-compatible`.
 *
 * Everything here is deliberately dependency-free (it imports nothing from the
 * app) so both `settings.ts` (for default selection) and `provider.ts` (for
 * model resolution) can use it without a circular import.
 *
 * Providers are ordered by preference: free/free-tier coding providers first,
 * paid and local last. `pickDefaultProvider` walks that order, so a machine
 * with `GROQ_API_KEY` (and nothing else) starts on Groq out of the box.
 *
 * `freeModels` are curated, well-known-good coding model ids used as
 * suggestions and as a fallback when the live `/models` lookup is unavailable.
 * The live list always wins — see `listProviderModels` in provider.ts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ProviderConfig {
  /** Stable id used in settings, IPC and the UI. */
  id: string;
  /** Human-readable label. */
  name: string;
  /** OpenAI-compatible base URL. Omitted for the AI Gateway (own SDK). */
  baseURL?: string;
  /** Environment variable(s) checked for a key, in priority order. */
  apiKeyEnvs?: string[];
  /** Curated free/free-tier coding models, best first. */
  freeModels?: string[];
  /** Free-tier caveat surfaced in the Settings dialog. */
  note?: string;
  /**
   * True when the provider exposes an OpenAI-compatible embeddings endpoint.
   *
   * This is deliberately explicit rather than inferred from `baseURL`: several
   * OpenAI-compatible providers (Groq, OpenRouter, ChatGPT's Codex backend) serve
   * chat completions but have no `/embeddings` route, and Anthropic's own SDK has
   * none at all. The Embeddings settings screen and `resolveEmbeddingModel` both
   * consult this flag so an unsupported choice fails with an explanation instead
   * of an opaque HTTP error.
   */
  supportsEmbeddings?: boolean;
  /** Context window sizes for curated models, keyed by model id. */
  modelContextWindows?: Record<string, number>;
}

/**
 * Priority order matters: `pickDefaultProvider` takes the first entry that has
 * both a key in the environment and a suggested model.
 */
export const PROVIDERS: ProviderConfig[] = [
  {
    id: 'groq',
    name: 'Groq (free tier)',
    baseURL: 'https://api.groq.com/openai/v1',
    apiKeyEnvs: ['GROQ_API_KEY'],
    freeModels: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    note: 'Free tier is rate-limited (requests + tokens per minute/day). Very fast.',
    modelContextWindows: {
      'openai/gpt-oss-120b': 128000,
      'openai/gpt-oss-20b': 128000,
    },
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (free models)',
    baseURL: 'https://openrouter.ai/api/v1',
    apiKeyEnvs: [
      'OPENROUTER_API_KEY',
      'OPENROUTER_API_KEY_2',
      'OPENROUTER_API_KEY_3',
    ],
    freeModels: [
      'qwen/qwen3.8-27b:free',
      'z-ai/glm-5.2:free',
      'nvidia/nemotron-3-super-120b-a12b:free',
      'cohere/north-mini-code:free',
    ],
    note: 'Models ending in :free cost nothing, capped at ~20 req/min and 200 req/day.',
    modelContextWindows: {
      'qwen/qwen3.8-27b:free': 200000,
      'z-ai/glm-5.2:free': 128000,
      'nvidia/nemotron-3-super-120b-a12b:free': 128000,
      'cohere/north-mini-code:free': 200000,
    },
  },
  {
    id: 'gemini',
    name: 'Google Gemini (free tier)',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    apiKeyEnvs: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    supportsEmbeddings: true,
    freeModels: [
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ],
    note: 'Flash models are the free-tier workhorses; Pro tiers are billed.',
    modelContextWindows: {
      'gemini-3.8-flash': 1000000,
      'gemini-3.1-flash-lite': 1000000,
      'gemini-2.5-flash': 1000000,
    },
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM (free credits)',
    baseURL: 'https://integrate.api.nvidia.com/v1',
    apiKeyEnvs: ['NVIDIA_API_KEY', 'NVIDIA_NIM_API_KEY'],
    supportsEmbeddings: true,
    freeModels: ['moonshotai/kimi-k2.6', 'z-ai/glm-5.2', 'openai/gpt-oss-120b'],
    note: 'Hosted open-weight models with free credits and a low default rate limit.',
    modelContextWindows: {
      'moonshotai/kimi-k2.6': 128000,
      'z-ai/glm-5.2': 128000,
      'openai/gpt-oss-120b': 128000,
    },
  },
  {
    id: 'cohere',
    name: 'Cohere (trial key)',
    baseURL: 'https://api.cohere.ai/compatibility/v1',
    apiKeyEnvs: ['COHERE_API_KEY'],
    supportsEmbeddings: true,
    // Model ids are not curated: they churn, so use the live lookup.
    freeModels: [],
    note: 'Trial keys are free but rate-limited and not licensed for production.',
  },
  {
    id: 'opencode',
    name: 'OpenCode Zen',
    baseURL: 'https://opencode.ai/zen/v1',
    apiKeyEnvs: ['OPENCODE_ZEN_API_KEY'],
    /*
     * Deliberately empty: Zen's catalogue includes models whose ids end in
     * `-free`, but Zen answers a free-tier call from anywhere other than its
     * own client with HTTP 403 `FreeTierError: OpenCode's free tier can only be
     * used from within OpenCode` (verified against the live endpoint). Listing
     * them as curated free models would make `pickDefaultProvider` — and the
     * model picker — recommend something that cannot run. Paid Zen models do
     * work with this base URL, so the live /models lookup is the way in.
     */
    freeModels: [],
    note: 'One key for curated coding models (GPT-5.x, Claude, Gemini, Grok, Kimi). Zen free-tier models only run inside the OpenCode client, so this needs credits — pick a model from the live list.',
  },
  {
    id: 'gateway',
    name: 'AI Gateway (multi-provider)',
    apiKeyEnvs: ['AI_GATEWAY_API_KEY'],
    supportsEmbeddings: true,
    freeModels: ['openai/gpt-4o-mini', 'anthropic/claude-haiku-4.5'],
    note: 'One key for many providers. Billed per token.',
    modelContextWindows: {
      'openai/gpt-4o-mini': 128000,
      'anthropic/claude-haiku-4.5': 200000,
    },
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseURL: 'https://api.openai.com/v1',
    apiKeyEnvs: ['OPENAI_API_KEY'],
    supportsEmbeddings: true,
    freeModels: ['gpt-4o-mini'],
    note: 'Paid.',
    modelContextWindows: {
      'gpt-4o-mini': 128000,
      'gpt-4o': 128000,
      'gpt-3.5-turbo': 16000,
    },
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseURL: 'https://api.anthropic.com/v1',
    apiKeyEnvs: ['ANTHROPIC_API_KEY'],
    freeModels: ['claude-haiku-4-5'],
    note: 'Paid. Uses the Anthropic Messages API.',
    modelContextWindows: {
      'claude-haiku-4-5': 200000,
      'claude-sonnet-4-6': 200000,
      'claude-opus-4-1': 200000,
    },
  },
  {
    id: 'ollama',
    name: 'Ollama (local, no key)',
    baseURL: 'http://localhost:11434/v1',
    supportsEmbeddings: true,
    freeModels: ['qwen3.5:0.8b', 'mistral', 'neural-chat', 'dolphin-mixtral'],
    note: 'Fully local and free. Start with "ollama serve", then list available models in Settings. Pull models with "ollama pull <model-name>".',
    modelContextWindows: {
      'qwen3.5:0.8b': 32768,
      'mistral': 32768,
      'neural-chat': 4096,
      'dolphin-mixtral': 32768,
    },
  },
  {
    id: 'alibaba-token-plan',
    name: 'Alibaba Model Cloud (Token Plan)',
    baseURL: undefined,
    apiKeyEnvs: ['ALIBABA_TOKEN_PLAN_API_KEY', 'ALIBABA_API_KEY'],
    supportsEmbeddings: false,
    freeModels: [
      'qwen4-max',
      'qwen3.8-max',
      'qwen3.8-flash',
      'qwen3.7-plus',
      'qwen3.7-max',
      'qwen3.6-flash',
      'deepseek-v4.1-flash',
      'deepseek-v4-pro',
      'glm-5.3',
      'glm-5.2',
      'auto',
    ],
    note: 'Token plan limits apply per-account. Base URL is workspace-specific; set ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT or ALIBABA_OPENAI_ENDPOINT.',
    modelContextWindows: {
      'qwen4-max': 128000,
      'qwen3.8-max': 128000,
      'qwen3.8-flash': 128000,
      'deepseek-v4-pro': 64000,
    },
  },
  {
    id: 'offline',
    name: 'Offline (Transformers.js)',
    freeModels: [],
    note: 'Runs locally in the browser via WebGPU. Download models in Settings → Offline Models first.',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT (subscription, browser sign-in)',
    baseURL: 'https://chatgpt.com/backend-api/codex',
    freeModels: ['gpt-5'],
    note: 'Uses your ChatGPT Plus/Pro/Business plan via browser OAuth. No API key required.',
    modelContextWindows: {
      'gpt-5': 128000,
    },
  },
];

/** Look up a registry entry by id. */
export function getProvider(id: string): ProviderConfig | undefined {
  return PROVIDERS.find((provider) => provider.id === id);
}

/**
 * Get the context window size for a model from the registry.
 * Returns the size in tokens, or undefined if not found.
 */
export function getRegistryContextWindow(
  providerId: string,
  modelId: string,
): number | undefined {
  const provider = getProvider(providerId);
  if (!provider?.modelContextWindows) return undefined;
  return provider.modelContextWindows[modelId];
}

/**
 * Round-robin key rotation counter — keyed by provider id.
 *
 * We rotate across all configured `apiKeyEnvs` entries so that rate-limit
 * budgets are spread evenly across keys. The counter is in-process and resets
 * on restart, which is fine: the goal is load distribution, not strict fairness.
 */
const keyRotationIndex = new Map<string, number>();

/**
 * Return the provider's configured API keys that are actually present in the
 * environment, in priority order. Pure: does not advance the rotation counter.
 */
function availableEnvKeys(provider: ProviderConfig): string[] {
  const envs = provider.apiKeyEnvs ?? [];
  return envs
    .map((name) => process.env[name]?.trim())
    .filter((value): value is string => Boolean(value));
}

/**
 * Look at a provider's environment key without consuming a rotation slot.
 *
 * Use this for capability/configuration checks. Calling `envApiKey` merely to
 * answer "is this provider configured?" would advance the round-robin cursor
 * for every probe, so the key a real request receives would depend on how many
 * times the Settings dialog happened to refresh.
 */
export function peekEnvApiKey(provider: ProviderConfig): string | undefined {
  return availableEnvKeys(provider)[0];
}

/** True when at least one of the provider's environment variables is set. */
export function hasEnvApiKey(provider: ProviderConfig): boolean {
  return availableEnvKeys(provider).length > 0;
}

/**
 * Return one of the provider's configured API keys, rotating round-robin across
 * all env vars that are set.
 *
 * Legacy behaviour (single key, or fallback names like GEMINI_API_KEY vs
 * GOOGLE_GENERATIVE_AI_API_KEY) is fully preserved: if only one entry is set
 * that one is always returned.
 */
export function envApiKey(provider: ProviderConfig): string | undefined {
  const available = availableEnvKeys(provider);

  if (available.length === 0) return undefined;
  if (available.length === 1) return available[0];

  // Round-robin: start at the highest-priority key, then wrap around. Seeding
  // the cursor at 0 on the first call (rather than advancing from an implicit
  // 0) keeps `apiKeyEnvs` order meaningful — otherwise the first request skips
  // the primary key entirely.
  const prev = keyRotationIndex.get(provider.id);
  const next = prev === undefined ? 0 : (prev + 1) % available.length;
  keyRotationIndex.set(provider.id, next);
  return available[next];
}

/**
 * Select a provider credential while preserving legacy settings behavior.
 * Explicit source selection never silently falls through to the other source:
 * environment mode means environment-only, and Settings mode means saved-only.
 */
export function chooseProviderApiKey(
  preference: 'settings' | 'environment' | undefined,
  savedKey: string | undefined,
  environmentKey: string | undefined,
): string | undefined {
  const saved = savedKey?.trim() || undefined;
  const environment = environmentKey?.trim() || undefined;
  if (preference === 'environment') return environment;
  if (preference === 'settings') return saved;
  return saved || environment;
}

/**
 * Choose the provider + model to use when the user has no saved settings.
 *
 * Prefers providers that are both configured in the environment and have a
 * curated free model, so a fresh checkout lands on something that actually
 * works rather than on a paid provider with no key.
 */
export function pickDefaultProvider(): { provider: string; model: string } {
  // A capability probe must not consume a rotation slot; use the non-advancing
  // peek so the first real request still gets the highest-priority key.
  const keyed = PROVIDERS.filter((provider) => peekEnvApiKey(provider));

  const ready = keyed.find((provider) => provider.freeModels?.length);
  if (ready) {
    return { provider: ready.id, model: ready.freeModels![0] };
  }

  // A key exists but the catalog is unknown (e.g. Cohere) – the user has to
  // pick a model in Settings, but we still point them at the right provider.
  if (keyed.length > 0) {
    return { provider: keyed[0].id, model: '' };
  }

  // Nothing configured: default to a free provider so the error message the
  // user sees is "add a key", not "you owe money".
  const fallback = PROVIDERS.find((provider) => provider.freeModels?.length)!;
  return { provider: fallback.id, model: fallback.freeModels![0] };
}
