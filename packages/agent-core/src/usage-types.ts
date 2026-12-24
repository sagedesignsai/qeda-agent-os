/**
 * types/token-usage.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Types for token tracking and cost visibility in UI messages.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * Usage metadata attached to assistant messages after streaming completes.
 * Represents the token and cost data for a single turn.
 */
export interface MessageUsage {
  /** Timestamp when usage was recorded (unix milliseconds) */
  recordedAt: number;

  /** Total input tokens (including cached reads) */
  inputTokens: number;

  /** Total output tokens */
  outputTokens: number;

  /** Tokens read from cache (Anthropic) */
  cacheReadTokens: number;

  /** Tokens written to cache (Anthropic) */
  cacheCreatedTokens: number;

  /** Total tokens for this turn */
  totalTokens: number;

  /** Estimated cost in USD */
  estimatedCost: number;

  /** Provider used (e.g. 'openai', 'anthropic', 'groq') */
  provider: string;

  /** Model used (e.g. 'gpt-4o', 'claude-sonnet-4') */
  model: string;

  /** Name of agent that executed (e.g. 'chat', 'task-copilot') */
  agentName?: string;

  /** Tool used by this turn, if any */
  toolName?: string;
}

/**
 * Session-level usage aggregation for display in headers and dashboards.
 */
export interface SessionUsageSummary {
  /** Total tokens consumed in this session */
  totalTokens: number;

  /** Total estimated cost of this session */
  totalCost: number;

  /** Number of turns completed */
  turnCount: number;

  /** Cost per turn average */
  costPerTurn: number;

  /** Breakdown by provider: { provider: { tokens, cost, turnCount, percentage } } */
  byProvider: Record<
    string,
    { tokens: number; cost: number; turnCount: number; percentage: number }
  >;

  /** Most expensive turn so far */
  maxTurnCost: number;

  /** Cheapest turn so far */
  minTurnCost: number;

  /** Last recorded timestamp */
  lastUpdated: number;
}

/**
 * Dashboard data fetched from backend for cost visualization.
 */
export interface UsageDashboardData {
  /** Current session total */
  currentSession: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
    agentDistribution: Record<string, number>;
  };

  /** Today's spend */
  today: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
  };

  /** This week's spend */
  week: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
  };

  /** This month's spend */
  month: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
  };

  /** Breakdown by provider and model */
  byProvider: Array<{
    provider: string;
    model: string;
    tokens: number;
    cost: number;
    percentage: number;
    turnsCount: number;
  }>;

  /** Pricing reference for display */
  pricingReference: Array<{
    provider: string;
    model: string;
    inputPrice: number;
    outputPrice: number;
    cacheReadPrice?: number;
    cacheCreatePrice?: number;
    contextWindowSize: number;
  }>;

  /** Quota information for free tiers */
  quotaInfo?: {
    provider: string;
    limit: number;
    remaining: number;
    resetAt?: number;
  };
}

/**
 * Diagnostics data for the /tools/diagnostics page.
 */
export interface ContextDiagnosticsData {
  /** Current context window state */
  currentSession: {
    messageCount: number;
    estimatedTokens: number;
    contextWindowSize: number;
    fillPercentage: number;
    status: 'safe' | 'warning' | 'critical';
  };

  /** History of pruning operations */
  pruningHistory: Array<{
    timestamp: number;
    messagesBefore: number;
    messagesAfter: number;
    tokensSaved: number;
    strategy: 'trim' | 'summarize';
  }>;

  /** 30-day trend data */
  monthlyTrend: Array<{
    date: string;
    tokens: number;
    cost: number;
    messageCount: number;
  }>;

  /** Active warnings */
  warnings: Array<{
    level: 'warning' | 'critical';
    message: string;
    timestamp: number;
    recommendation?: string;
  }>;

  /** Model specifications */
  modelSpecs: {
    provider: string;
    model: string;
    contextWindowSize: number;
    inputPrice: number;
    outputPrice: number;
  };
}
