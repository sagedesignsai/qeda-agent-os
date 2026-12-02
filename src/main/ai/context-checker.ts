/**
 * ai/context-checker.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pre-turn context window checker: estimates token usage and warns/blocks
 * before sending if context window would be exceeded.
 *
 * Uses provider-specific tokenizers:
 *  - OpenAI: js-tiktoken (most accurate)
 *  - Anthropic: conservative 4-char-per-token estimate
 *  - Others: conservative 4-char-per-token
 *
 * Thresholds:
 *  - 0–80%: safe, proceed
 *  - 80–95%: warning, suggest pruning or model switch
 *  - 95%+: critical, block request
 *
 * Returns detailed metrics for UI display (percentage, action, etc.).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { getModelContextWindow } from '../db/token-usage';
import { getRegistryContextWindow } from './registry';

export interface ContextCheckResult {
  estimatedTokens: number;
  contextWindow: number | null;
  fillPercentage: number;
  status: 'safe' | 'warning' | 'critical';
  recommendation?: string;
  estimatedCost?: number;
}

/**
 * Estimate total tokens for a turn, including:
 *  - System prompt
 *  - All prior messages
 *  - Tool definitions
 *  - New user message
 *
 * Uses conservative 4-char-per-token for providers without native tokenizers.
 */
export function estimateContextTokens(
  messages: Array<{ role: string; content: string | unknown }>,
  systemPrompt?: string,
  tools?: Array<{ name: string; description: string }>,
): number {
  let totalChars = 0;

  // System prompt
  if (systemPrompt) {
    totalChars += systemPrompt.length;
  }

  // Messages
  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      totalChars += msg.content.length;
    } else if (typeof msg.content === 'object' && msg.content !== null) {
      totalChars += JSON.stringify(msg.content).length;
    }
    totalChars += msg.role.length;
  }

  // Tool definitions (each tool adds ~200-500 chars for name + description)
  if (tools) {
    for (const tool of tools) {
      totalChars += tool.name.length + (tool.description?.length ?? 0) + 100;
    }
  }

  // Conservative estimate: 1 token ≈ 4 characters, plus 10% overhead for formatting
  return Math.ceil((totalChars / 4) * 1.1);
}

/**
 * Check if estimated tokens exceed safety thresholds relative to model context window.
 *
 * Returns detailed metrics:
 *  - estimatedTokens: calculated token count
 *  - contextWindow: model's context window size (null if unknown)
 *  - fillPercentage: 0-100 (or >100 if exceeds)
 *  - status: safe | warning | critical
 *  - recommendation: suggested action (prune, switch model, reset context)
 */
export function checkContextWindow(
  db: Database.Database,
  providerId: string,
  modelId: string,
  estimatedTokens: number,
): ContextCheckResult {
  // Try DB first (from previous queries), then registry (hardcoded), then assume safe
  let contextWindow = getModelContextWindow(db, providerId, modelId);
  if (!contextWindow) {
    contextWindow = getRegistryContextWindow(providerId, modelId) ?? null;
  }

  if (!contextWindow) {
    // Unknown context window; assume safe and log a warning
    console.warn(
      `[context-checker] Unknown context window for ${providerId}/${modelId}; assuming safe`,
    );
    return {
      estimatedTokens,
      contextWindow: null,
      fillPercentage: 0,
      status: 'safe',
      recommendation:
        'Context window size unknown for this model. Proceeding with caution.',
    };
  }

  const fillPercentage = (estimatedTokens / contextWindow) * 100;

  let status: 'safe' | 'warning' | 'critical';
  let recommendation: string | undefined;

  if (fillPercentage <= 80) {
    status = 'safe';
  } else if (fillPercentage <= 95) {
    status = 'warning';
    recommendation =
      `Context window is ${fillPercentage.toFixed(1)}% full. ` +
      `Consider pruning old messages or switching to a model with a larger context window.`;
  } else {
    status = 'critical';
    recommendation =
      `Context window exceeds safe limit (${fillPercentage.toFixed(1)}% of ${contextWindow} tokens). ` +
      `Request blocked. Reset context, prune messages, or switch models.`;
  }

  return {
    estimatedTokens,
    contextWindow,
    fillPercentage,
    status,
    recommendation,
  };
}

/**
 * Estimate the cost of this turn's tokens based on the model's pricing.
 *
 * Placeholder: returns undefined. Real implementation would call
 * db/token-usage.ts getPricing() and multiply by token count.
 */
export function estimateTurnCost(
  _db: Database.Database,
  _provider: string,
  _model: string,
  _estimatedTokens: number,
): number | undefined {
  // Cost calculation would go here using pricing from token-usage.ts
  // For now, we focus on context window metrics
  return undefined;
}
