/**
 * ai/context-checker.ts
 * Main-process adapter: looks up model context windows, then delegates the
 * Electron-independent budget math to `@qeda/agent-core`.
 */

import Database from 'better-sqlite3';
import {
  estimateContextTokens,
  evaluateContextFill,
  type ContextCheckResult,
} from '@qeda/agent-core';
import { getModelContextWindow } from '../db/token-usage';
import { getRegistryContextWindow } from './registry';

export { estimateContextTokens };
export type { ContextCheckResult };

export function checkContextWindow(
  db: Database.Database,
  providerId: string,
  modelId: string,
  estimatedTokens: number,
): ContextCheckResult {
  let contextWindow = getModelContextWindow(db, providerId, modelId);
  if (!contextWindow) {
    contextWindow = getRegistryContextWindow(providerId, modelId) ?? null;
  }

  if (!contextWindow) {
    console.warn(
      `[context-checker] Unknown context window for ${providerId}/${modelId}; assuming safe`,
    );
  }

  return evaluateContextFill(estimatedTokens, contextWindow);
}

export function estimateTurnCost(
  _db: Database.Database,
  _provider: string,
  _model: string,
  _estimatedTokens: number,
): number | undefined {
  return undefined;
}
