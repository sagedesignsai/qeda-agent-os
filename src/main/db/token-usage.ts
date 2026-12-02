/**
 * db/token-usage.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Token usage tracking and cost accounting for all AI SDK calls across
 * providers and agents.
 *
 * Records every API call with:
 * - Input/output/cache token counts (normalized across providers)
 * - Estimated cost (using dated pricing table)
 * - Provider, model, session, agent context
 * - Parent/subagent relationships for budget attribution
 *
 * Supports queries:
 * - Session spend (cumulative, by provider, by turn)
 * - Free-tier quota tracking (Groq requests/day, OpenRouter requests/day, etc.)
 * - Context window fill forecasting (before each turn)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { nanoid } from 'nanoid';

/**
 * Pricing table: input/output/cache_read costs per 1M tokens.
 * Cache_read costs 90% of input (Anthropic standard).
 * Updated manually or fetched from provider /models on session start.
 */
export interface ModelPricing {
  provider: string;
  model: string;
  inputPrice: number; // per 1M tokens, in USD
  outputPrice: number; // per 1M tokens, in USD
  cacheReadPrice?: number; // per 1M tokens, defaults to 10% of input (Anthropic cache)
  cacheCreatePrice?: number; // per 1M tokens, defaults to 25% of input
  lastUpdated: number; // unix timestamp
}

/**
 * Row in token_usage table: one API call.
 */
export interface TokenUsageRecord {
  id: string;
  sessionId: string;
  turnNumber: number;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreatedTokens: number; // Anthropic prompt_cache_creation_input_tokens
  cacheReadTokens: number; // Anthropic prompt_cache_read_input_tokens
  estimatedCost: number; // USD
  agentName?: string; // 'chat', 'terminal-agent', 'task-copilot', etc.
  parentAgentId?: string; // for subagent attribution
  toolName?: string; // which tool (if applicable)
  createdAt: number; // unix timestamp
}

/**
 * Row in model_context_windows table: model metadata.
 */
export interface ModelContextWindow {
  id: string;
  provider: string;
  model: string;
  contextWindowSize: number; // e.g. 128000
  pricing: ModelPricing;
  lastUpdated: number;
}

/**
 * Row in session_budget_history table: checkpoint of spend.
 */
export interface SessionBudgetCheckpoint {
  id: string;
  sessionId: string;
  checkpointAt: number; // unix timestamp
  cumulativeTokens: number;
  cumulativeCost: number; // USD
  inputTokens: number; // sum of input only
  outputTokens: number; // sum of output only
  cacheTokens: number; // sum of cache (read + create)
  turnCount: number;
  agentDistribution: Record<string, number>; // { 'chat': 50000, 'task-copilot': 10000, ... }
}

// ─── Default pricing table ────────────────────────────────────────────────────

/**
 * Hardcoded pricing as of 2026-12. Use as fallback when provider /models
 * endpoint is unavailable or unauthenticated.
 *
 * Rules:
 * - Free tiers: set to 0
 * - Groq: free tier only
 * - OpenRouter: varies; shown are free tiers (ending in :free)
 * - Gemini Flash: free tier only
 * - Cache prices: Anthropic at 10% of input (read) and 25% of input (create)
 */
export const HARDCODED_PRICING: ModelPricing[] = [
  // ─── Groq (free tier)
  {
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600, // 2026-01-01
  },
  {
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },

  // ─── OpenRouter (free tier models)
  {
    provider: 'openrouter',
    model: 'qwen/qwen3.8-27b:free',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },
  {
    provider: 'openrouter',
    model: 'z-ai/glm-5.2:free',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },
  {
    provider: 'openrouter',
    model: 'cohere/north-mini-code:free',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },

  // ─── Gemini (free tier)
  {
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },
  {
    provider: 'gemini',
    model: 'gemini-3.1-flash-lite',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },

  // ─── OpenAI
  {
    provider: 'openai',
    model: 'gpt-4o-mini',
    inputPrice: 0.15,
    outputPrice: 0.6,
    lastUpdated: 1735689600,
  },
  {
    provider: 'openai',
    model: 'gpt-4o',
    inputPrice: 2.5,
    outputPrice: 10,
    lastUpdated: 1735689600,
  },

  // ─── Anthropic (with cache pricing)
  {
    provider: 'anthropic',
    model: 'claude-haiku-4-5',
    inputPrice: 0.8,
    outputPrice: 4,
    cacheReadPrice: 0.08, // 10% of input
    cacheCreatePrice: 0.2, // 25% of input
    lastUpdated: 1735689600,
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-4-6',
    inputPrice: 3,
    outputPrice: 15,
    cacheReadPrice: 0.3, // 10% of input
    cacheCreatePrice: 0.75, // 25% of input
    lastUpdated: 1735689600,
  },

  // ─── NVIDIA NIM (free credits)
  {
    provider: 'nvidia',
    model: 'moonshotai/kimi-k2.6',
    inputPrice: 0,
    outputPrice: 0,
    lastUpdated: 1735689600,
  },
];

// ─── Default context windows ──────────────────────────────────────────────────

/**
 * Hardcoded context window sizes. Use as fallback when provider /models
 * endpoint is unavailable.
 */
export const HARDCODED_CONTEXT_WINDOWS: Record<string, number> = {
  'groq/openai/gpt-oss-120b': 128000,
  'groq/openai/gpt-oss-20b': 128000,
  'openrouter/qwen/qwen3.8-27b:free': 200000,
  'openrouter/z-ai/glm-5.2:free': 128000,
  'openrouter/cohere/north-mini-code:free': 200000,
  'gemini/gemini-3.8-flash': 1000000,
  'gemini/gemini-3.1-flash-lite': 1000000,
  'openai/gpt-4o': 128000,
  'openai/gpt-4o-mini': 128000,
  'anthropic/claude-haiku-4-5': 200000,
  'anthropic/claude-sonnet-4-6': 200000,
  'nvidia/moonshotai/kimi-k2.6': 128000,
};

// ─── Database operations ──────────────────────────────────────────────────────

/**
 * Record a single API call's token usage and estimated cost.
 */
export function recordTokenUsage(
  db: Database.Database,
  sessionId: string,
  turnNumber: number,
  provider: string,
  model: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheCreatedTokens?: number;
    cacheReadTokens?: number;
  },
  options?: {
    agentName?: string;
    parentAgentId?: string;
    toolName?: string;
  },
): TokenUsageRecord {
  const pricing = getPricing(db, provider, model);
  const estimatedCost = calculateCost(usage, pricing);

  const record: TokenUsageRecord = {
    id: nanoid(),
    sessionId,
    turnNumber,
    provider,
    model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheCreatedTokens: usage.cacheCreatedTokens ?? 0,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    estimatedCost,
    agentName: options?.agentName,
    parentAgentId: options?.parentAgentId,
    toolName: options?.toolName,
    createdAt: Math.floor(Date.now() / 1000),
  };

  const stmt = db.prepare(`
    INSERT INTO token_usage (
      id, session_id, turn_number, provider, model,
      input_tokens, output_tokens, cache_created_tokens, cache_read_tokens,
      estimated_cost, agent_name, parent_agent_id, tool_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    record.id,
    record.sessionId,
    record.turnNumber,
    record.provider,
    record.model,
    record.inputTokens,
    record.outputTokens,
    record.cacheCreatedTokens,
    record.cacheReadTokens,
    record.estimatedCost,
    record.agentName ?? null,
    record.parentAgentId ?? null,
    record.toolName ?? null,
    record.createdAt,
  );

  return record;
}

/**
 * Get session cumulative spend.
 */
export function getSessionSpend(
  db: Database.Database,
  sessionId: string,
): SessionBudgetCheckpoint {
  const stmt = db.prepare(`
    SELECT
      COUNT(*) as turn_count,
      SUM(input_tokens) as total_input,
      SUM(output_tokens) as total_output,
      SUM(cache_created_tokens + cache_read_tokens) as total_cache,
      SUM(estimated_cost) as total_cost
    FROM token_usage
    WHERE session_id = ?
  `);

  const row = stmt.get(sessionId) as {
    turn_count: number;
    total_input: number;
    total_output: number;
    total_cache: number;
    total_cost: number;
  } | undefined;

  if (!row) {
    return {
      id: nanoid(),
      sessionId,
      checkpointAt: Math.floor(Date.now() / 1000),
      cumulativeTokens: 0,
      cumulativeCost: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheTokens: 0,
      turnCount: 0,
      agentDistribution: {},
    };
  }

  // Get agent distribution
  const agentStmt = db.prepare(`
    SELECT
      COALESCE(agent_name, 'unknown') as agent,
      SUM(input_tokens + output_tokens) as tokens
    FROM token_usage
    WHERE session_id = ?
    GROUP BY agent_name
  `);

  const agentRows = agentStmt.all(sessionId) as Array<{
    agent: string;
    tokens: number;
  }>;

  const agentDistribution: Record<string, number> = {};
  for (const ar of agentRows) {
    agentDistribution[ar.agent] = ar.tokens;
  }

  const totalTokens =
    (row.total_input ?? 0) +
    (row.total_output ?? 0) +
    (row.total_cache ?? 0);

  return {
    id: nanoid(),
    sessionId,
    checkpointAt: Math.floor(Date.now() / 1000),
    cumulativeTokens: totalTokens,
    cumulativeCost: row.total_cost ?? 0,
    inputTokens: row.total_input ?? 0,
    outputTokens: row.total_output ?? 0,
    cacheTokens: row.total_cache ?? 0,
    turnCount: row.turn_count ?? 0,
    agentDistribution,
  };
}

/**
 * Get spend by time range (session, today, week, month).
 */
export function getSpendByTimeRange(
  db: Database.Database,
  sessionId: string,
  range: 'session' | 'today' | 'week' | 'month',
): SessionBudgetCheckpoint {
  let whereClause = `session_id = ?`;
  const params: (string | number)[] = [sessionId];

  const now = Math.floor(Date.now() / 1000);
  const secondsPerDay = 86400;

  switch (range) {
    case 'today':
      const dayStart = now - (now % secondsPerDay);
      whereClause = `created_at >= ?`;
      params[0] = dayStart;
      break;
    case 'week':
      whereClause = `created_at >= ?`;
      params[0] = now - 7 * secondsPerDay;
      break;
    case 'month':
      whereClause = `created_at >= ?`;
      params[0] = now - 30 * secondsPerDay;
      break;
  }

  const stmt = db.prepare(`
    SELECT
      COUNT(*) as turn_count,
      SUM(input_tokens) as total_input,
      SUM(output_tokens) as total_output,
      SUM(cache_created_tokens + cache_read_tokens) as total_cache,
      SUM(estimated_cost) as total_cost
    FROM token_usage
    WHERE ${whereClause}
  `);

  const row = stmt.get(...params) as {
    turn_count: number;
    total_input: number;
    total_output: number;
    total_cache: number;
    total_cost: number;
  } | undefined;

  if (!row) {
    return {
      id: nanoid(),
      sessionId,
      checkpointAt: now,
      cumulativeTokens: 0,
      cumulativeCost: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheTokens: 0,
      turnCount: 0,
      agentDistribution: {},
    };
  }

  const totalTokens =
    (row.total_input ?? 0) +
    (row.total_output ?? 0) +
    (row.total_cache ?? 0);

  return {
    id: nanoid(),
    sessionId,
    checkpointAt: now,
    cumulativeTokens: totalTokens,
    cumulativeCost: row.total_cost ?? 0,
    inputTokens: row.total_input ?? 0,
    outputTokens: row.total_output ?? 0,
    cacheTokens: row.total_cache ?? 0,
    turnCount: row.turn_count ?? 0,
    agentDistribution: {},
  };
}

/**
 * Get spend by provider and model for a session.
 */
export function getSpendByProvider(
  db: Database.Database,
  sessionId: string,
): Array<{
  provider: string;
  model: string;
  tokens: number;
  cost: number;
  percentage: number;
}> {
  const stmt = db.prepare(`
    SELECT
      provider,
      model,
      SUM(input_tokens + output_tokens + cache_created_tokens + cache_read_tokens) as tokens,
      SUM(estimated_cost) as cost
    FROM token_usage
    WHERE session_id = ?
    GROUP BY provider, model
    ORDER BY cost DESC
  `);

  const rows = stmt.all(sessionId) as Array<{
    provider: string;
    model: string;
    tokens: number;
    cost: number;
  }>;

  const totalCost = rows.reduce((sum, r) => sum + r.cost, 0);

  return rows.map((r) => ({
    ...r,
    percentage: totalCost > 0 ? (r.cost / totalCost) * 100 : 0,
  }));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Get pricing for a model, checking DB first, then hardcoded fallback.
 */
export function getPricing(
  db: Database.Database,
  provider: string,
  model: string,
): ModelPricing {
  const stmt = db.prepare(`
    SELECT
      provider, model, input_price, output_price,
      cache_read_price, cache_create_price, last_updated
    FROM model_context_windows
    WHERE provider = ? AND model = ?
    LIMIT 1
  `);

  const row = stmt.get(provider, model) as {
    provider: string;
    model: string;
    input_price: number;
    output_price: number;
    cache_read_price?: number;
    cache_create_price?: number;
    last_updated: number;
  } | undefined;

  if (row) {
    return {
      provider: row.provider,
      model: row.model,
      inputPrice: row.input_price,
      outputPrice: row.output_price,
      cacheReadPrice: row.cache_read_price,
      cacheCreatePrice: row.cache_create_price,
      lastUpdated: row.last_updated,
    };
  }

  // Fallback to hardcoded
  const hardcoded = HARDCODED_PRICING.find(
    (p) => p.provider === provider && p.model === model,
  );
  if (hardcoded) return hardcoded;

  // Last resort: conservative defaults (assume paid, mid-tier pricing)
  return {
    provider,
    model,
    inputPrice: 1.0,
    outputPrice: 3.0,
    lastUpdated: Math.floor(Date.now() / 1000),
  };
}

/**
 * Calculate estimated cost for a single API call.
 *
 * Formula:
 *   costInputTokens = (inputTokens / 1_000_000) * inputPrice
 *   costOutputTokens = (outputTokens / 1_000_000) * outputPrice
 *   costCacheRead = (cacheReadTokens / 1_000_000) * cacheReadPrice (10% of input if not set)
 *   costCacheCreate = (cacheCreateTokens / 1_000_000) * cacheCreatePrice (25% of input if not set)
 *   total = costInputTokens + costOutputTokens + costCacheRead + costCacheCreate
 */
export function calculateCost(
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheCreatedTokens?: number;
    cacheReadTokens?: number;
  },
  pricing: ModelPricing,
): number {
  const inputCost = (usage.inputTokens / 1_000_000) * pricing.inputPrice;
  const outputCost = (usage.outputTokens / 1_000_000) * pricing.outputPrice;

  const cacheReadPrice = pricing.cacheReadPrice ?? pricing.inputPrice * 0.1;
  const cacheCost =
    ((usage.cacheReadTokens ?? 0) / 1_000_000) * cacheReadPrice;

  const cacheCreatePrice =
    pricing.cacheCreatePrice ?? pricing.inputPrice * 0.25;
  const cacheCreateCost =
    ((usage.cacheCreatedTokens ?? 0) / 1_000_000) * cacheCreatePrice;

  return inputCost + outputCost + cacheCost + cacheCreateCost;
}

/**
 * Get model context window size, checking DB first, then hardcoded fallback.
 */
export function getModelContextWindow(
  db: Database.Database,
  provider: string,
  model: string,
): number | null {
  const stmt = db.prepare(`
    SELECT context_window_size
    FROM model_context_windows
    WHERE provider = ? AND model = ?
    LIMIT 1
  `);

  const row = stmt.get(provider, model) as
    | { context_window_size: number }
    | undefined;

  if (row) return row.context_window_size;

  const key = `${provider}/${model}`;
  return HARDCODED_CONTEXT_WINDOWS[key] ?? null;
}
