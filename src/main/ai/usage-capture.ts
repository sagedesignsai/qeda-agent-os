/**
 * ai/usage-capture.ts
 * Main-process adapter: normalizes usage with `@qeda/agent-core`, then persists
 * through the SQLite token-usage store.
 */

import Database from 'better-sqlite3';
import {
  estimateTokens,
  evaluateUsageFill,
  normalizeUsage,
  type NormalizedUsage,
  type RawUsage,
} from '@qeda/agent-core';
import { recordTokenUsage, getModelContextWindow } from '../db/token-usage';

export { estimateTokens, normalizeUsage };
export type { NormalizedUsage, RawUsage };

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
    const record = recordTokenUsage(
      db,
      options.sessionId,
      options.turnNumber,
      options.provider,
      options.model,
      normalized,
      {
        agentName: options.agentName,
        toolName: options.toolName,
      },
    );
    return record;
  } catch (error) {
    console.warn(
      `[usage-capture] Failed to record usage for session ${options.sessionId}:`,
      error,
    );
    return undefined;
  }
}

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
    console.warn(
      `[context-check] Unknown context window for ${provider}/${model}; assuming safe`,
    );
  }

  return evaluateUsageFill(estimatedTokens, contextWindow);
}
