/**
 * Provider-agnostic usage normalization and token estimates.
 * Persistence stays in the main-process adapter.
 */

export interface RawUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
}

export interface NormalizedUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreatedTokens: number;
  cacheReadTokens: number;
}

export function normalizeUsage(raw: RawUsage, _provider?: string): NormalizedUsage {
  const inputTokens = raw.inputTokens ?? 0;
  const outputTokens = raw.outputTokens ?? 0;
  const cacheReadTokens = raw.cacheReadInputTokens ?? 0;
  const cacheCreatedTokens = raw.cacheCreationInputTokens ?? 0;

  return {
    inputTokens: Math.max(0, inputTokens - cacheReadTokens - cacheCreatedTokens),
    outputTokens: Math.max(0, outputTokens),
    cacheCreatedTokens,
    cacheReadTokens,
  };
}

export function estimateTokens(
  _provider: string,
  _model: string,
  messages: Array<{ role: string; content: string }>,
  tools?: Array<{ name: string; description: string }>,
): number {
  let charCount = 0;

  for (const msg of messages) {
    charCount += msg.content?.length ?? 0;
  }

  if (tools) {
    for (const tool of tools) {
      charCount += (tool.name?.length ?? 0) + (tool.description?.length ?? 0);
    }
  }

  return Math.ceil((charCount / 4) * 1.05);
}

export function evaluateUsageFill(
  estimatedTokens: number,
  contextWindow: number | null,
): {
  fillPercentage: number;
  status: 'safe' | 'warning' | 'critical';
  contextWindow: number | null;
} {
  if (!contextWindow) {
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

  return { fillPercentage, status, contextWindow };
}
