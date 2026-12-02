/**
 * ai/usage-capture.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Intercept and persist AI SDK usage data from every stream and generateText call.
 *
 * The AI SDK captures usage in result.usage when `includeUsage: true` is set on
 * the provider. This module:
 *
 * 1. Normalizes usage across providers (Anthropic cache token double-counting)
 * 2. Routes to db/token-usage for persistence
 * 3. Emits events for UI consumption (cost badges, budget warnings)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { recordTokenUsage, getModelContextWindow } from '../db/token-usage';
import { generateId } from '../../lib/utils';

/**
 * Raw usage data from the AI SDK result object.
 *
 * Not all providers report all fields; most will have inputTokens + outputTokens.
 * Anthropic adds cacheCreationInputTokens and cacheReadInputTokens.
 */
export interface RawUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  // Anthropic-specific
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
}

/**
 * Normalized usage ready for storage.
 */
export interface NormalizedUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreatedTokens: number;
  cacheReadTokens: number;
}

/**
 * Normalize AI SDK usage across providers.
 *
 * Anthropic bug (AI SDK v6): inputTokens includes cached tokens that were
 * created/read in this same call. The normalized form separates them:
 *   - inputTokens = regular input (excludes cache)
 *   - cacheReadTokens = cache_read_input_tokens (read from existing cache)
 *   - cacheCreatedTokens = cache_creation_input_tokens (newly cached)
 *
 * Cost calculation then applies different multipliers:
 *   - inputTokens × input_price
 *   - cacheReadTokens × input_price × 0.1 (or provider's cacheReadPrice)
 *   - cacheCreatedTokens × input_price × 0.25 (or provider's cacheCreatePrice)
 *   - outputTokens × output_price
 */
export function normalizeUsage(raw: RawUsage, provider?: string): NormalizedUsage {
  const inputTokens = raw.inputTokens ?? 0;
  const outputTokens = raw.outputTokens ?? 0;

  // Anthropic-specific: separate cache tokens
  const cacheReadTokens = raw.cacheReadInputTokens ?? 0;
  const cacheCreatedTokens = raw.cacheCreationInputTokens ?? 0;

  return {
    inputTokens: Math.max(0, inputTokens - cacheReadTokens - cacheCreatedTokens),
    outputTokens: Math.max(0, outputTokens),
    cacheCreatedTokens,
    cacheReadTokens,
  };
}

/**
 * Capture usage from a completed stream or generateText call.
 *
 * Returns the recorded TokenUsageRecord if usage data was present,
 * undefined otherwise.
 */
export function captureUsage(
  db: Database.Database,
  options: {
    sessionId: string;
    turnNumber: number;
    provider: string;
    model: string;
    usage?: RawUsage;
    agentName?: string;
    toolName?: string;
  },
) {
  if (!options.usage) {
    return undefined;
  }

  const normalized = normalizeUsage(options.usage, options.provider);

  try {
    const record = recordTokenUsage(db, options.sessionId, options.turnNumber, options.provider, options.model, normalized, {
      agentName: options.agentName,
      toolName: options.toolName,
    });
    return record;
  } catch (error) {
    console.warn(
      `[usage-capture] Failed to record usage for session ${options.sessionId}:`,
      error,
    );
    return undefined;
  }
}

/**
 * Estimate total tokens for a message set before sending.
 *
 * Uses provider-specific tokenizers:
 *  - OpenAI-compatible: internal SDK counter (~4 chars per token fallback)
 *  - Anthropic: call their token-counting API
 *  - Others: conservative estimate
 *
 * This is a placeholder that returns a conservative estimate.
 * Real implementation will call provider-specific APIs.
 */
export function estimateTokens(
  provider: string,
  model: string,
  messages: Array<{ role: string; content: string }>,
  tools?: Array<{ name: string; description: string }>,
): number {
  // Conservative estimate: 1 token ≈ 4 characters
  let charCount = 0;

  for (const msg of messages) {
    charCount += (msg.content?.length ?? 0);
  }

  if (tools) {
    for (const tool of tools) {
      charCount += (tool.name?.length ?? 0) + (tool.description?.length ?? 0);
    }
  }

  // Add overhead for system prompts, formatting (~5%)
  return Math.ceil(charCount / 4 * 1.05);
}

/**
 * Check if estimated tokens exceed a threshold relative to the model's context window.
 *
 * Returns:
 *  - fillPercentage: 0-100
 *  - status: 'safe' | 'warning' | 'critical'
 *  - action: suggested remediation (prune, switch model, etc.)
 */
export function checkContextFill(
  db: Database.Database,
  provider: string,
  model: string,
  estimatedTokens: number,
): {
  fillPercentage: number;
  status: 'safe' | 'warning' | 'critical';
  contextWindow: number | null;
} {
  const contextWindow = getModelContextWindow(db, provider, model);

  if (!contextWindow) {
    // Unknown context window; assume safe and log a warning
    console.warn(
      `[context-check] Unknown context window for ${provider}/${model}; assuming safe`,
    );
    return {
      fillPercentage: 0,
      status: 'safe',
      contextWindow: null,
    };
  }

  const fillPercentage = (estimatedTokens / contextWindow) * 100;

  let status: 'safe' | 'warning' | 'critical';
  if (fillPercentage <= 80) {
    status = 'safe';
  } else if (fillPercentage <= 95) {
    status = 'warning';
  } else {
    status = 'critical';
  }

  return {
    fillPercentage,
    status,
    contextWindow,
  };
}
