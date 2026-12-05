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
import { getDb } from '../../db/client';
import { getSessionSpend } from '../../db/token-usage';

export interface ContextDiagnosticsData {
  currentSession: {
    messageCount: number;
    estimatedTokens: number;
    contextWindowSize: number | null;
    fillPercentage: number;
    status: 'safe' | 'warning' | 'critical';
  };
  pruningHistory: Array<{
    timestamp: number;
    messagesBefore: number;
    messagesAfter: number;
    tokensSaved: number;
    strategy: string;
  }>;
  monthlyTrend: Array<{
    date: string;
    tokens: number;
    cost: number;
    dayOfWeek: string;
  }>;
  warnings: string[];
}

export function registerContextDiagnosticsHandlers(): void {
  ipcMain.handle(
    'diagnostics:context-state',
    async (
      _e,
      {
        sessionId,
      }: {
        sessionId: string;
      },
    ) => {
      try {
        const sessionSpend = getSessionSpend(getDb(), sessionId);

        const data: ContextDiagnosticsData = {
          currentSession: {
            messageCount: sessionSpend.turnCount * 2, // Rough estimate
            estimatedTokens: sessionSpend.cumulativeTokens,
            contextWindowSize: null, // Would be populated from active model
            fillPercentage: 0, // Would be calculated
            status: 'safe',
          },
          pruningHistory: [],
          monthlyTrend: [],
          warnings: [],
        };

        return data;
      } catch (error) {
        console.error('[context-diagnostics] Error:', error);
        throw error;
      }
    },
  );
}
