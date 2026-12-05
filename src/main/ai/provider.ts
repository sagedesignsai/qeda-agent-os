/**
 * ai/provider.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Model provider factory built on the AI Gateway (@ai-sdk/gateway) for
 * multi-provider access and the OpenAI-compatible adapter
 * (@ai-sdk/openai-compatible) for everything else.
 *
 * Provider definitions live in registry.ts. Credentials are read from
 * Electron's encrypted store first (see ai/settings.ts), then from the
 * environment, so a `.env.local` alone is enough to get running.
 *
 * Chat and embeddings resolve through the SAME construction path, deliberately.
 * They used to share only `resolveModel`, which returned a `LanguageModel` for
 * both — so `tools/rag.ts` handed `embed()` a chat model and every RAG tool
 * failed at runtime even when correctly configured. The two now differ only in
 * which factory method they call: `provider(modelId)` vs
 * `provider.embeddingModel(modelId)`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { createGateway } from '@ai-sdk/gateway';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createCohere } from '@ai-sdk/cohere';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createOpenAI } from '@ai-sdk/openai';
import { wrapLanguageModel, type EmbeddingModel, type LanguageModel } from 'ai';
import { getSettings, type AppSettings } from './settings';
import {
  getActiveChatGPTAccount,
  hasChatGPTPlanScope,
} from './chatgpt-account';
import { createChatGPTResponseFetch } from './chatgpt-response';
import {
  PROVIDERS,
  chooseProviderApiKey,
  getProvider,
  envApiKey,
  hasEnvApiKey,
  type ProviderConfig,
} from './registry';
import { resolveChain, type ModelTarget } from './fallback';
import { listOllamaModels } from './ollama';
import { OFFLINE_MODELS } from '../../lib/offline-ai/models';

export { PROVIDERS, type ProviderConfig };

/** True when this provider needs an API key (i.e. it is not local). */
function requiresApiKey(provider: ProviderConfig): boolean {
  return (provider.apiKeyEnvs?.length ?? 0) > 0;
}

/**
 * Materialise a user-defined OpenAI-compatible provider as a registry entry.
 *
 * Custom providers live in `settings.customProviders` rather than the static
 * registry because they are per-install. Every resolution path accepts this
 * shape, so they behave like any other OpenAI-compatible backend once found.
 */
function findCustomProvider(
  providerId: string,
  settings: AppSettings,
): ProviderConfig | undefined {
  const custom = settings.customProviders?.find((c) => c.id === providerId);
  if (!custom) return undefined;
  return {
    id: custom.id,
    name: custom.name,
    baseURL: custom.baseURL,
    freeModels: [],
    // A custom endpoint is assumed to be OpenAI-compatible, embeddings included.
    supportsEmbeddings: true,
    note: 'Custom OpenAI-compatible provider.',
  };
}

/** Registry entry for a built-in or user-defined provider. */
function findProvider(
  providerId: string,
  settings: AppSettings,
): ProviderConfig | undefined {
  return getProvider(providerId) ?? findCustomProvider(providerId, settings);
}

/** Validate the provider id, naming the alternatives rather than failing bare. */
function requireProvider(
  providerId: string,
  settings: AppSettings = getSettings(),
): ProviderConfig {
  const provider = findProvider(providerId, settings);
  if (!provider) {
    throw new Error(
      `Unknown provider "${providerId}". Known providers: ${[
        ...PROVIDERS.map((p) => p.id),
        ...(settings.customProviders ?? []).map((p) => p.id),
      ].join(', ')}.`,
    );
  }
  return provider;
}

/**
 * Resolve the API key, or explain which variable would fix it.
 *
 * Settings win over the environment so an explicit key in the UI is honoured.
 * Returns undefined for keyless providers such as a local Ollama.
 */
function requireApiKey(
  providerId: string,
  provider: ProviderConfig,
  settings: AppSettings,
): string | undefined {
  const apiKey = resolveApiKey(providerId, settings);
  if (apiKey) return apiKey;

  // ChatGPT is keyless in the registry (its credential is an OAuth token), so
  // `requiresApiKey` cannot catch it. Check it explicitly before that gate,
  // otherwise an expired session silently becomes an unauthenticated request.
  if (providerId === 'chatgpt') {
    throw new Error(
      'ChatGPT is not signed in or its session expired. Sign in again in Settings.',
    );
  }

  if (requiresApiKey(provider)) {
    const env = provider.apiKeyEnvs?.[0] ?? 'API key';
    throw new Error(
      `No API key for "${provider.name}". Add one in Settings or set ${env}.`,
    );
  }
  return apiKey;
}

const RETRYABLE_CHATGPT_AVAILABILITY_CODES = new Set([
  'subscription_sharing_usage_unavailable',
  'subscription_sharing_user_unavailable',
]);

function isTemporaryChatGPTAvailabilityError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const details = error as Error & {
    isRetryable?: boolean;
    statusCode?: number;
    responseBody?: string;
  };
  if (!details.isRetryable || details.statusCode !== 503) return false;

  let code: string | undefined;
  if (details.responseBody) {
    try {
      const body = JSON.parse(details.responseBody) as {
        code?: string;
        error?: { code?: string };
      };
      code = body.error?.code ?? body.code;
    } catch {
      // Direct-admission 503s can use a non-JSON diagnostic body.
    }
  }
  return !code || RETRYABLE_CHATGPT_AVAILABILITY_CODES.has(code);
}

function disableUnapprovedChatGPTRetry(error: unknown): never {
  if (isTemporaryChatGPTAvailabilityError(error)) throw error;
  if (
    error instanceof Error &&
    (error as Error & { isRetryable?: boolean }).isRetryable === true
  ) {
    throw new Error(error.message, { cause: error });
  }
  throw error;
}

/**
 * Build the OpenAI-compatible provider handle for an id.
 *
 * Shared by chat and embeddings so the two cannot drift again: the only thing
 * that should differ between them is which factory method is called on the
 * result, not how the base URL and credentials were assembled.
 */
function openAICompatible(
  providerId: string,
  settings: AppSettings,
  apiKey: string | undefined,
) {
  const baseURL = resolveBaseURL(providerId, settings);
  if (!baseURL) {
    throw new Error(`Provider "${providerId}" has no base URL configured.`);
  }
  return createOpenAICompatible({
    name: providerId,
    baseURL,
    // apiKey is optional so a local Ollama server works without one.
    ...(apiKey ? { apiKey } : {}),
    includeUsage: true,
  });
}

/** Trim an env-provided URL and drop trailing slashes. */
function envURL(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value.replace(/\/+$/, '') : undefined;
}

interface AlibabaEndpointConfig {
  baseURL: string;
  apiKey: string;
}

/**
 * Complete environment pairs for Alibaba Model Cloud.
 *
 * The Token Plan and regular Model Studio endpoints are separate workspaces
 * whose API keys are not interchangeable: a key from one is rejected by the
 * other with HTTP 401 `invalid_api_key`. Resolving the key and base URL
 * independently can therefore pair a valid key with the wrong workspace — and
 * because providers rotate across `apiKeyEnvs`, it can do so intermittently.
 * Only complete pairs are returned so the two are never mixed.
 */
function alibabaEnvPairs(): AlibabaEndpointConfig[] {
  const candidates = [
    {
      baseURL: envURL('ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT'),
      apiKey: process.env.ALIBABA_TOKEN_PLAN_API_KEY?.trim(),
    },
    {
      baseURL: envURL('ALIBABA_OPENAI_ENDPOINT'),
      apiKey: process.env.ALIBABA_API_KEY?.trim(),
    },
  ];

  return candidates.filter(
    (pair): pair is AlibabaEndpointConfig => Boolean(pair.baseURL && pair.apiKey),
  );
}

/**
 * The Alibaba key and endpoint that belong together.
 *
 * The endpoint is resolved first (Settings override, then Token Plan, then the
 * regular workspace) and the matching pair supplies the key. A Settings-only
 * endpoint has no pair to match, so the highest-priority pair is used; the
 * saved key still wins when `apiKeySource` is `settings`.
 */
function alibabaEnvironment(
  settings: AppSettings,
): AlibabaEndpointConfig | undefined {
  const pairs = alibabaEnvPairs();
  if (pairs.length === 0) return undefined;
  const baseURL = resolveBaseURL('alibaba-token-plan', settings);
  return pairs.find((pair) => pair.baseURL === baseURL) ?? pairs[0];
}

/**
 * Resolve the API key for a provider.
 * Settings win over the environment so an explicit key in the UI is honoured.
 * Returns undefined for keyless providers such as a local Ollama.
 */
export function resolveApiKey(
  providerId: string,
  settings: AppSettings = getSettings(),
): string | undefined {
  if (providerId === 'chatgpt') {
    const auth = getActiveChatGPTAccount(settings);
    if (
      !auth?.accessToken ||
      !hasChatGPTPlanScope(auth) ||
      (auth.expiresAt !== undefined && auth.expiresAt <= Date.now())
    ) {
      return undefined;
    }
    return auth?.accessToken;
  }
  const custom = settings.customProviders?.find((c) => c.id === providerId);
  if (custom) return custom.apiKey?.trim() || undefined;
  const provider = getProvider(providerId);
  const providerSettings = settings.providers?.[providerId];
  const fromEnvironment =
    providerId === 'alibaba-token-plan'
      ? alibabaEnvironment(settings)?.apiKey
      : provider
        ? envApiKey(provider)
        : undefined;
  return chooseProviderApiKey(
    providerSettings?.apiKeySource,
    providerSettings?.apiKey,
    fromEnvironment,
  );
}

/** Resolve the base URL, allowing a per-provider override from Settings. */
function resolveBaseURL(
  providerId: string,
  settings: AppSettings,
): string | undefined {
  const custom = settings.customProviders?.find((c) => c.id === providerId);
  if (custom?.baseURL?.trim()) return custom.baseURL.trim();
  const fromSettings = settings.providers?.[providerId]?.baseURL;
  if (fromSettings && fromSettings.trim()) return fromSettings.trim();
  if (providerId === 'ollama') {
    const fromEnvironment = process.env.OLLAMA_BASE_URL?.trim();
    if (fromEnvironment) return fromEnvironment.replace(/\/+$/, '');
  }
  if (providerId === 'alibaba-token-plan') {
    // Alibaba base URLs are workspace-specific per-account. Prefer a complete
    // key/endpoint pair so the credential can authenticate, then rotate from
    // Token Plan to the regular Model Studio endpoint. A bare endpoint is still
    // returned as a last resort so the error names the missing key rather than
    // claiming the provider has no base URL.
    const pair = alibabaEnvPairs()[0];
    if (pair) return pair.baseURL;
    return (
      envURL('ALIBABA_TOKEN_PLAN_OPENAI_ENDPOINT') ??
      envURL('ALIBABA_OPENAI_ENDPOINT')
    );
  }
  return findProvider(providerId, settings)?.baseURL;
}

/**
 * Only the base URL the user explicitly supplied.
 *
 * Dedicated SDKs already know their own default endpoint, and the registry's
 * `baseURL` describes the OpenAI-compatible route (Cohere's is
 * `/compatibility/v1`, which is not the endpoint `@ai-sdk/cohere` expects).
 * Passing the registry value would silently break those providers, so the
 * dedicated-SDK branches use this helper and only override when Settings or a
 * custom entry says to.
 */
function resolveBaseURLOverride(
  providerId: string,
  settings: AppSettings,
): string | undefined {
  const custom = settings.customProviders?.find((c) => c.id === providerId);
  if (custom?.baseURL?.trim()) return custom.baseURL.trim();
  return settings.providers?.[providerId]?.baseURL?.trim() || undefined;
}

/**
 * Resolve a LanguageModel for the given provider + model id.
 *
 * @param providerId – a registry id such as "groq" or "openrouter"
 * @param modelId    – provider-specific model id, e.g. "qwen/qwen3.8-27b:free"
 */
export function resolveModel(
  providerId: string,
  modelId: string,
): LanguageModel {
  const settings = getSettings();
  const provider = requireProvider(providerId, settings);

  if (!modelId) {
    throw new Error(
      `No model selected for provider "${providerId}". Pick one in Settings.`,
    );
  }

  if (providerId === 'offline') {
    throw new Error(
      'Offline models are available in Focus Copilot and Offline AI, not main-process agents.',
    );
  }

  const apiKey = requireApiKey(providerId, provider, settings);

  // ── AI Gateway ──────────────────────────────────────────────────────────────
  if (providerId === 'gateway') {
    const baseURL = resolveBaseURLOverride(providerId, settings);
    const gateway = createGateway({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
    });
    return gateway(modelId) as unknown as LanguageModel;
  }

  // ── Cohere (dedicated provider for proper API format) ───────────────────────
  if (providerId === 'cohere') {
    const baseURL = resolveBaseURLOverride(providerId, settings);
    const cohere = createCohere({ apiKey, ...(baseURL ? { baseURL } : {}) });
    return cohere(modelId) as unknown as LanguageModel;
  }

  // Anthropic uses the Messages API, not the OpenAI Chat Completions protocol.
  if (providerId === 'anthropic') {
    const baseURL = resolveBaseURLOverride(providerId, settings);
    const anthropic = createAnthropic({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
    });
    return anthropic(modelId) as unknown as LanguageModel;
  }

  // Sign in with ChatGPT supports the public Responses API, not the private
  // ChatGPT/Codex backend or the Chat Completions endpoint. The transport also
  // applies the plan-flow's stream/store requirements for every generation.
  // The account plan must not receive the AI SDK's default automatic retries:
  // rate-limit responses are actionable plan state, not transient API-key
  // failures, and retrying can consume additional plan capacity.
  if (providerId === 'chatgpt') {
    const openai = createOpenAI({
      apiKey,
      baseURL: 'https://api.openai.com/v1',
      fetch: createChatGPTResponseFetch(),
    });
    return wrapLanguageModel({
      model: openai.responses(modelId) as any,
      middleware: {
        specificationVersion: 'v4',
        wrapGenerate: async ({ doGenerate }) => {
          try {
            return await doGenerate();
          } catch (error) {
            disableUnapprovedChatGPTRetry(error);
          }
        },
        wrapStream: async ({ doStream }) => {
          try {
            return await doStream();
          } catch (error) {
            disableUnapprovedChatGPTRetry(error);
          }
        },
      },
    }) as unknown as LanguageModel;
  }

  // ── OpenAI-compatible (every other provider) ────────────────────────────────
  const compatibleModel = openAICompatible(
    providerId,
    settings,
    apiKey,
  )(modelId) as unknown as LanguageModel;

  // `prepareModelMessages` sanitizes the renderer's prior conversation, but a
  // ToolLoopAgent also feeds its own assistant responses back into the model
  // between tool steps. Reasoning models can add reasoning parts to those
  // internal messages, and the OpenAI-compatible adapter serializes them as
  // `reasoning_content`. Strict endpoints (notably Groq) reject that field with
  // HTTP 400. Strip it at the provider boundary so every internal iteration is
  // covered, not just the first request in a turn.
  return wrapLanguageModel({
    model: compatibleModel as any,
    middleware: {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => ({
        ...params,
        prompt: params.prompt.map((message) => {
          if (message.role !== 'assistant') return message;
          const content = message.content.filter(
            (part) =>
              part.type !== 'reasoning' && part.type !== 'reasoning-file',
          );
          return {
            ...message,
            content:
              content.length > 0
                ? content
                : [{ type: 'text' as const, text: '' }],
          };
        }),
      }),
    },
  }) as unknown as LanguageModel;
}

/**
 * Resolve an EmbeddingModel for the given provider + model id.
 *
 * This is the one thing `tools/rag.ts` needs and could not previously get: it
 * used to call `resolveModel`, which hands back a chat model. `embed()` and
 * `embedMany()` call `doEmbed` on what they are given, and a chat model has no
 * such method — so every RAG tool threw a TypeError instead of indexing
 * anything, no matter how correct the configuration was.
 */
export function resolveEmbeddingModel(
  providerId: string,
  modelId: string,
): EmbeddingModel {
  const settings = getSettings();
  const provider = requireProvider(providerId, settings);

  if (!modelId) {
    throw new Error(
      `No embedding model selected for provider "${providerId}". ` +
        'Pick one in Settings → Embeddings.',
    );
  }

  // Fail with a configuration message before any credential check: whether a
  // provider is signed in is irrelevant when it has no /embeddings route.
  if (providerId === 'anthropic') {
    throw new Error('Anthropic does not provide an embeddings endpoint.');
  }
  if (provider.supportsEmbeddings !== true) {
    throw new Error(
      `"${provider.name}" does not provide an embeddings endpoint. ` +
        'Choose an embeddings-capable provider in Settings → Embeddings.',
    );
  }

  const apiKey = requireApiKey(providerId, provider, settings);

  if (providerId === 'gateway') {
    const baseURL = resolveBaseURLOverride(providerId, settings);
    const gateway = createGateway({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
    });
    // The gateway's embedding factory is typed to its own model id union; the
    // cast is the same one resolveModel already makes for chat.
    return gateway.embeddingModel(modelId) as unknown as EmbeddingModel;
  }

  // ── Cohere (dedicated provider for proper API format) ───────────────────────
  if (providerId === 'cohere') {
    const baseURL = resolveBaseURLOverride(providerId, settings);
    const cohere = createCohere({ apiKey, ...(baseURL ? { baseURL } : {}) });
    return cohere.embeddingModel(modelId) as unknown as EmbeddingModel;
  }

  // `.embeddingModel(...)` is the whole point of this function: calling the
  // provider as a function would hand back a chat model again.
  return openAICompatible(providerId, settings, apiKey).embeddingModel(
    modelId,
  ) as EmbeddingModel;
}

/**
 * Whether a provider can be attempted without a network round-trip.
 *
 * Uses a non-rotating environment probe so building a fallback chain does not
 * consume key-rotation slots, and separates the two keyless cases: Ollama needs
 * no credential at all, while ChatGPT needs a live OAuth token even though its
 * registry entry has no `apiKeyEnvs`.
 */
function isProviderConfigured(
  providerId: string,
  settings: AppSettings,
): boolean {
  if (settings.customProviders?.some((c) => c.id === providerId)) return true;
  if (providerId === 'chatgpt') {
    return Boolean(resolveApiKey('chatgpt', settings));
  }
  const provider = getProvider(providerId);
  if (!provider) return false;
  // Keyless providers (a local Ollama) count as configured.
  if (!provider.apiKeyEnvs?.length) return true;

  const saved = settings.providers?.[providerId]?.apiKey?.trim();
  const preference = settings.providers?.[providerId]?.apiKeySource;
  if (preference === 'settings') return Boolean(saved);
  if (preference === 'environment') return hasEnvApiKey(provider);
  return Boolean(saved) || hasEnvApiKey(provider);
}

/**
 * Resolve the ordered list of provider/model pairs a turn may use.
 *
 * Returns an empty list when no model is selected, so the caller can surface an
 * actionable error rather than silently running on a provider the user did not
 * choose.
 *
 * For Ollama, dynamically fetches installed models so they can be included in
 * the fallback chain.
 */
export async function resolveModelChain(
  settings: AppSettings = getSettings(),
): Promise<ModelTarget[]> {
  // ChatGPT plan use is a separate billing path. Never silently move a failed
  // ChatGPT request to a configured API-key provider, even when generic
  // automatic fallback is enabled.
  if (settings.activeProvider === 'chatgpt') {
    const modelId = settings.activeModel.trim();
    if (!modelId) return [];
    const account = getActiveChatGPTAccount(settings);
    if (account) {
      const { refreshChatGPTToken } = await import('./chatgpt-auth.js');
      await refreshChatGPTToken(account.clientId);
    }
    return [{ providerId: 'chatgpt', modelId }];
  }

  return resolveChain({
    activeProvider: settings.activeProvider,
    activeModel: settings.activeModel ?? '',
    // Fallback is on unless the user explicitly turned it off.
    fallbackEnabled: settings.fallbackEnabled !== false,
    isConfigured: (providerId) => {
      if (providerId === settings.activeProvider) return true;
      return isProviderConfigured(providerId, settings);
    },
    // For Ollama, get installed models dynamically
    getInstalledModels: async (providerId) => {
      if (providerId !== 'ollama') return [];
      const baseURL = resolveBaseURL(providerId, settings);
      if (!baseURL) return [];
      const ollamaBase = baseURL.replace(/\/v1\/?$/, '');
      const result = await listOllamaModels(ollamaBase);
      return result.models || [];
    },
  });
}

export interface ProviderModelList {
  models: string[];
  /** Friendly labels keyed by model id when a provider supplies them. */
  modelLabels?: Record<string, string>;
  /** Present when the live lookup failed; `models` then holds suggestions. */
  error?: string;
}

/**
 * List the models a provider actually serves by calling its OpenAI-compatible
 * `/models` endpoint.
 *
 * Model catalogs change constantly, so the live list is authoritative and the
 * curated `freeModels` are only a fallback. Free models are sorted first.
 *
 * Ollama responses use `models` array format instead of the standard OpenAI
 * `data` array format, so we handle both. Ollama also supports its native
 * `/api/tags` endpoint which is more reliable.
 */
export async function listProviderModels(
  providerId: string,
): Promise<ProviderModelList> {
  const settings = getSettings();
  const provider = findProvider(providerId, settings);
  const suggestions = provider?.freeModels ?? [];

  if (!provider) {
    return { models: suggestions, error: `Unknown provider: ${providerId}` };
  }

  // Offline provider: no /models endpoint — return downloaded language models
  // that have chat templates (required by @browser-ai/transformers-js).
  if (providerId === 'offline') {
    const allDownloaded = settings.downloadedOfflineModels ?? [];
    // Filter to language models with chat templates only
    const chatModelIds = OFFLINE_MODELS.filter(
      (m) => m.category === 'language' && m.hasChatTemplate === true,
    ).map((m) => m.id);
    const downloaded = allDownloaded.filter((id: string) =>
      chatModelIds.includes(id),
    );
    if (downloaded.length === 0) {
      return {
        models: [],
        error:
          'No offline models downloaded. Download models in Settings → Offline Models first.',
      };
    }
    return { models: downloaded };
  }

  if (providerId === 'chatgpt') {
    const account = getActiveChatGPTAccount(settings);
    const accessToken = resolveApiKey(providerId, settings);
    if (!account || !accessToken) {
      return { models: [], error: 'Sign in with ChatGPT to load available models.' };
    }

    try {
      const response = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        return {
          models: [],
          error: `ChatGPT returned HTTP ${response.status} while loading models.`,
        };
      }

      const payload = (await response.json()) as {
        models?: Array<{
          slug?: string;
          display_name?: string;
          visibility?: string;
        }>;
      };
      const models: string[] = [];
      const modelLabels: Record<string, string> = {};
      for (const entry of payload.models ?? []) {
        if (entry.visibility !== 'list' || typeof entry.slug !== 'string') {
          continue;
        }
        models.push(entry.slug);
        if (typeof entry.display_name === 'string' && entry.display_name.trim()) {
          modelLabels[entry.slug] = entry.display_name.trim();
        }
      }
      return models.length > 0
        ? { models, ...(Object.keys(modelLabels).length ? { modelLabels } : {}) }
        : { models: [], error: 'ChatGPT returned no models available for this account.' };
    } catch (error) {
      return {
        models: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  // Ollama: Use native API endpoint (/api/tags) for more reliable model listing
  if (providerId === 'ollama') {
    const baseURL = resolveBaseURL(providerId, getSettings());
    if (!baseURL) {
      return { models: suggestions, error: 'Ollama base URL not configured.' };
    }

    // Strip the /v1 suffix if present, since /api/tags is a direct Ollama endpoint
    const ollamaBase = baseURL.replace(/\/v1\/?$/, '');
    const result = await listOllamaModels(ollamaBase);

    if (result.error) {
      return {
        models: suggestions,
        error: result.error,
      };
    }

    if (result.models.length === 0) {
      return {
        models: [],
        error:
          'No models installed. Download one with: ollama pull qwen3.5:0.8b',
      };
    }

    return { models: result.models };
  }

  const baseURL = resolveBaseURL(providerId, getSettings());
  if (!baseURL) {
    return { models: suggestions, error: 'Provider has no base URL.' };
  }

  const apiKey = resolveApiKey(providerId);
  if (!apiKey && requiresApiKey(provider)) {
    return { models: suggestions, error: 'No API key configured.' };
  }

  try {
    const headers: Record<string, string> = {};
    if (apiKey) {
      if (providerId === 'anthropic') {
        headers['x-api-key'] = apiKey;
        headers['anthropic-version'] = '2023-06-01';
      } else {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }

    const response = await fetch(`${baseURL.replace(/\/$/, '')}/models`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return {
        models: suggestions,
        error: `Provider returned HTTP ${response.status}.`,
      };
    }

    const payload = (await response.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ name?: string; model?: string }>;
    };

    // Extract model IDs: handle both OpenAI format (data array) and Ollama format (models array)
    let ids: string[] = [];

    if (Array.isArray(payload.models)) {
      // Ollama format: models have 'name' or 'model' field
      ids = payload.models
        .map((entry) => entry.name || entry.model)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
    } else if (Array.isArray(payload.data)) {
      // OpenAI-compatible format
      ids = payload.data
        .map((entry) => entry.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
    }

    // Normalise model IDs for specific providers
    const normalise = (id: string) => {
      if (providerId === 'gemini') {
        // Gemini prefixes models with "models/" in the listing
        return id.replace(/^models\//, '');
      }
      // Keep model names as-is (including tags like "qwen3.5:0.8b")
      return id;
    };

    const normalisedIds = ids.map(normalise);

    if (normalisedIds.length === 0) {
      if (providerId === 'ollama') {
        return {
          models: [],
          error:
            'No models found in Ollama. Pull a model with "ollama pull <model-name>".',
        };
      }
      return { models: suggestions, error: 'Provider returned no models.' };
    }

    // Surface the curated free models first, then everything else (reverse for newest-first)
    const free = normalisedIds.filter(
      (id) => suggestions.includes(id) || id.endsWith(':free'),
    );
    const rest = normalisedIds
      .filter((id) => !free.includes(id))
      .sort()
      .reverse();

    return { models: [...new Set([...free, ...rest])] };
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);

    if (
      message.includes('ECONNREFUSED') ||
      message.includes('Failed to fetch')
    ) {
      return {
        models: suggestions,
        error: `Cannot connect to provider at ${baseURL}.`,
      };
    }

    if (message.includes('timeout')) {
      return {
        models: suggestions,
        error: 'Provider server is not responding (timeout).',
      };
    }

    return {
      models: suggestions,
      error: message,
    };
  }
}
