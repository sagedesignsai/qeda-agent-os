/**
 * ipc/handlers/usage-dashboard.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Backend for the AI & Usage Settings dashboard.
 *
 * Provides aggregated spend data:
 *  - Current session spend (total, by provider, by agent)
 *  - Time-based rollups (today, week, month)
 *  - Free-tier quota tracking and usage
 *  - Model pricing reference
 *
 * All data is queried from token_usage and model_context_windows tables.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ipcMain } from 'electron';
import { getDb } from '../../db/client';
import {
  getSessionSpend,
  getSpendByTimeRange,
  getSpendByProvider,
  HARDCODED_PRICING,
} from '../../db/token-usage';

export interface DashboardData {
  currentSession: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
    agentDistribution: Record<string, number>;
  };
  today: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
  };
  week: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
  };
  month: {
    totalTokens: number;
    totalCost: number;
    turnCount: number;
  };
  byProvider: Array<{
    provider: string;
    model: string;
    tokens: number;
    cost: number;
    percentage: number;
  }>;
  pricingReference: Array<{
    provider: string;
    model: string;
    inputPrice: number;
    outputPrice: number;
  }>;
  quotaTracking: {
    groq: { used: number; limit: number; type: 'requests'; period: 'day' };
    openrouter: { used: number; limit: number; type: 'requests'; period: 'day' };
  };
}

export function registerUsageDashboardHandlers(): void {
  ipcMain.handle(
    'usage:dashboard-data',
    async (
      _e,
      {
        sessionId,
      }: {
        sessionId: string;
      },
    ) => {
      try {
        const db = getDb();
        const currentSession = getSessionSpend(db, sessionId);
        const today = getSpendByTimeRange(db, sessionId, 'today');
        const week = getSpendByTimeRange(db, sessionId, 'week');
        const month = getSpendByTimeRange(db, sessionId, 'month');
        const byProvider = getSpendByProvider(db, sessionId);

        // Build pricing reference from hardcoded table
        const pricingReference = HARDCODED_PRICING.map((p) => ({
          provider: p.provider,
          model: p.model,
          inputPrice: p.inputPrice,
          outputPrice: p.outputPrice,
        }));

        // Quota tracking: placeholder for now
        // Real implementation would call each provider's quota API
        const quotaTracking = {
          groq: { used: 0, limit: 0, type: 'requests' as const, period: 'day' as const },
          openrouter: { used: 0, limit: 0, type: 'requests' as const, period: 'day' as const },
        };

        const data: DashboardData = {
          currentSession: {
            totalTokens: currentSession.cumulativeTokens,
            totalCost: currentSession.cumulativeCost,
            turnCount: currentSession.turnCount,
            agentDistribution: currentSession.agentDistribution,
          },
          today: {
            totalTokens: today.cumulativeTokens,
            totalCost: today.cumulativeCost,
            turnCount: today.turnCount,
          },
          week: {
            totalTokens: week.cumulativeTokens,
            totalCost: week.cumulativeCost,
            turnCount: week.turnCount,
          },
          month: {
            totalTokens: month.cumulativeTokens,
            totalCost: month.cumulativeCost,
            turnCount: month.turnCount,
          },
          byProvider,
          pricingReference,
          quotaTracking,
        };

        return data;
      } catch (error) {
        console.error('[usage-dashboard] Error fetching dashboard data:', error);
        throw error;
      }
    },
  );
}
