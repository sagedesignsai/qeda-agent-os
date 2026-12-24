/**
 * ipc/handlers/context-diagnostics.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Backend for the context window diagnostic page shown in Settings or via /tools/diagnostics.
 *
 * Shows:
 *  - Current context state (message count, tokens, fill %)
 *  - Pruning history (when and what was removed)
 *  - 30-day cost trend chart data
 *  - Model specs (context windows, pricing)
 *  - Warnings and budget alerts
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ipcMain } from 'electron';
import type { UIMessage } from 'ai';
import { getDb } from '../../db/client';
import { loadMessages, listSessions, getSession } from '../../db/sessions';
import {
  getModelContextWindow,
  getPricing,
  getSessionSpend,
} from '../../db/token-usage';
import { getSettings } from '../../ai/settings';
import { checkContextWindow, estimateContextTokens } from '../../ai/context-checker';
import { getRegistryContextWindow } from '../../ai/registry';
import type { ContextDiagnosticsData } from '../../../types/token-usage';

export type { ContextDiagnosticsData };

const EMPTY_MODEL_SPECS: ContextDiagnosticsData['modelSpecs'] = {
  provider: 'unknown',
  model: 'unknown',
  contextWindowSize: 0,
  inputPrice: 0,
  outputPrice: 0,
};

export function emptyContextDiagnostics(): ContextDiagnosticsData {
  return {
    currentSession: {
      messageCount: 0,
      estimatedTokens: 0,
      contextWindowSize: 0,
      fillPercentage: 0,
      status: 'safe',
    },
    pruningHistory: [],
    monthlyTrend: [],
    warnings: [],
    modelSpecs: { ...EMPTY_MODEL_SPECS },
  };
}

function messageText(message: UIMessage): string {
  return message.parts
    .map((part) =>
      typeof part === 'object' && 'text' in part && typeof part.text === 'string'
        ? part.text
        : '',
    )
    .join('');
}

function resolveSessionId(requested?: string): string | undefined {
  if (requested) {
    return getSession(requested)?.id ?? requested;
  }
  return listSessions()[0]?.id;
}

function readActiveModel(): { provider: string; model: string } {
  try {
    const settings = getSettings();
    return {
      provider: settings.activeProvider || 'unknown',
      model: settings.activeModel || 'unknown',
    };
  } catch {
    return { provider: 'unknown', model: 'unknown' };
  }
}

function monthlyTrend(
  db: ReturnType<typeof getDb>,
  sessionId: string | undefined,
): ContextDiagnosticsData['monthlyTrend'] {
  const since = Math.floor(Date.now() / 1000) - 30 * 86400;
  const rows = sessionId
    ? (db
        .prepare(
          `SELECT
             date(created_at, 'unixepoch') as date,
             SUM(input_tokens + output_tokens + cache_created_tokens + cache_read_tokens) as tokens,
             SUM(estimated_cost) as cost,
             COUNT(*) as messageCount
           FROM token_usage
           WHERE session_id = ? AND created_at >= ?
           GROUP BY date(created_at, 'unixepoch')
           ORDER BY date ASC`,
        )
        .all(sessionId, since) as Array<{
        date: string;
        tokens: number;
        cost: number;
        messageCount: number;
      }>)
    : (db
        .prepare(
          `SELECT
             date(created_at, 'unixepoch') as date,
             SUM(input_tokens + output_tokens + cache_created_tokens + cache_read_tokens) as tokens,
             SUM(estimated_cost) as cost,
             COUNT(*) as messageCount
           FROM token_usage
           WHERE created_at >= ?
           GROUP BY date(created_at, 'unixepoch')
           ORDER BY date ASC`,
        )
        .all(since) as Array<{
        date: string;
        tokens: number;
        cost: number;
        messageCount: number;
      }>);

  return rows.map((row) => ({
    date: row.date,
    tokens: row.tokens ?? 0,
    cost: row.cost ?? 0,
    messageCount: row.messageCount ?? 0,
  }));
}

/**
 * Build a typed diagnostics snapshot from live session, token, and model state.
 * Missing sessions or uninitialized settings return a clean empty payload.
 */
export function collectContextDiagnostics(
  sessionId?: string,
): ContextDiagnosticsData {
  try {
    const db = getDb();
    const resolvedSessionId = resolveSessionId(sessionId);
    const { provider, model } = readActiveModel();
    const pricing = getPricing(db, provider, model);
    const contextWindowSize =
      getModelContextWindow(db, provider, model) ??
      getRegistryContextWindow(provider, model) ??
      0;

    const modelSpecs: ContextDiagnosticsData['modelSpecs'] = {
      provider,
      model,
      contextWindowSize,
      inputPrice: pricing.inputPrice,
      outputPrice: pricing.outputPrice,
    };

    if (!resolvedSessionId) {
      return {
        ...emptyContextDiagnostics(),
        monthlyTrend: monthlyTrend(db, undefined),
        modelSpecs,
      };
    }

    const messages = loadMessages(resolvedSessionId);
    const estimatedFromMessages = estimateContextTokens(
      messages.map((message) => ({
        role: message.role,
        content: messageText(message),
      })),
    );
    const sessionSpend = getSessionSpend(db, resolvedSessionId);
    const estimatedTokens =
      estimatedFromMessages > 0
        ? estimatedFromMessages
        : sessionSpend.cumulativeTokens;

    const check = checkContextWindow(
      db,
      provider,
      model,
      estimatedTokens,
    );

    const warnings: ContextDiagnosticsData['warnings'] = [];
    if (check.status !== 'safe' && check.recommendation) {
      warnings.push({
        level: check.status,
        message: check.recommendation,
        timestamp: Date.now(),
        recommendation: check.recommendation,
      });
    }

    return {
      currentSession: {
        messageCount: messages.length,
        estimatedTokens,
        contextWindowSize: check.contextWindow ?? contextWindowSize,
        fillPercentage: check.fillPercentage,
        status: check.status,
      },
      // Pruning history is not persisted yet; return a typed empty list.
      pruningHistory: [],
      monthlyTrend: monthlyTrend(db, resolvedSessionId),
      warnings,
      modelSpecs,
    };
  } catch (error) {
    console.error('[context-diagnostics] Error:', error);
    return emptyContextDiagnostics();
  }
}

export function registerContextDiagnosticsHandlers(): void {
  ipcMain.handle(
    'diagnostics:context-state',
    async (
      _e,
      payload?: {
        sessionId?: string;
      },
    ) => collectContextDiagnostics(payload?.sessionId),
  );
}
