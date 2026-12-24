/**
 * Electron-independent context budget helpers.
 * Main-process shims inject model-window lookups from SQLite / the registry.
 */

export interface ContextCheckResult {
  estimatedTokens: number;
  contextWindow: number | null;
  fillPercentage: number;
  status: 'safe' | 'warning' | 'critical';
  recommendation?: string;
  estimatedCost?: number;
}

export function estimateContextTokens(
  messages: Array<{ role: string; content: string | unknown }>,
  systemPrompt?: string,
  tools?: Array<{ name: string; description: string }>,
): number {
  let totalChars = 0;

  if (systemPrompt) {
    totalChars += systemPrompt.length;
  }

  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      totalChars += msg.content.length;
    } else if (typeof msg.content === 'object' && msg.content !== null) {
      totalChars += JSON.stringify(msg.content).length;
    }
    totalChars += msg.role.length;
  }

  if (tools) {
    for (const tool of tools) {
      totalChars += tool.name.length + (tool.description?.length ?? 0) + 100;
    }
  }

  return Math.ceil((totalChars / 4) * 1.1);
}

export function evaluateContextFill(
  estimatedTokens: number,
  contextWindow: number | null,
): ContextCheckResult {
  if (!contextWindow) {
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
