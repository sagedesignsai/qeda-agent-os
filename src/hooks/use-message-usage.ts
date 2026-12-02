/**
 * hooks/use-message-usage.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Manage token usage metadata attached to UIMessages and compute session totals.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useMemo } from 'react';
import type { UIMessage } from 'ai';
import type {
  MessageUsage,
  SessionUsageSummary,
} from '@/types/token-usage';

/**
 * Store usage metadata on a message by attaching it to a custom property.
 * UIMessage is extensible, so we use a well-known key.
 */
const USAGE_KEY = '__usage__' as const;

export function getMessageUsage(message: UIMessage): MessageUsage | undefined {
  return (message as unknown as Record<string, unknown>)[USAGE_KEY] as
    | MessageUsage
    | undefined;
}

export function setMessageUsage(
  message: UIMessage,
  usage: MessageUsage,
): UIMessage {
  return {
    ...message,
    [USAGE_KEY]: usage,
  } as UIMessage;
}

export function attachUsageToMessages(
  messages: UIMessage[],
  usageMap: Record<string, MessageUsage>,
): UIMessage[] {
  return messages.map((msg) => {
    const usage = usageMap[msg.id];
    if (usage) {
      return setMessageUsage(msg, usage);
    }
    return msg;
  });
}

/**
 * Aggregate usage across all assistant messages in a conversation.
 */
export function computeSessionUsageSummary(
  messages: UIMessage[],
): SessionUsageSummary {
  const assistantMessages = messages.filter((m) => m.role === 'assistant');
  const usages = assistantMessages
    .map((m) => getMessageUsage(m))
    .filter((u): u is MessageUsage => !!u);

  const totalTokens = usages.reduce((sum, u) => sum + u.totalTokens, 0);
  const totalCost = usages.reduce((sum, u) => sum + u.estimatedCost, 0);
  const turnCount = usages.length;

  const byProvider: Record<
    string,
    { tokens: number; cost: number; turnCount: number }
  > = {};
  usages.forEach((u) => {
    if (!byProvider[u.provider]) {
      byProvider[u.provider] = { tokens: 0, cost: 0, turnCount: 0 };
    }
    byProvider[u.provider].tokens += u.totalTokens;
    byProvider[u.provider].cost += u.estimatedCost;
    byProvider[u.provider].turnCount += 1;
  });

  const percentage: Record<string, number> = {};
  Object.entries(byProvider).forEach(([provider, data]) => {
    percentage[provider] = totalTokens > 0 ? (data.tokens / totalTokens) * 100 : 0;
  });

  const costs = usages.map((u) => u.estimatedCost);
  const maxTurnCost = costs.length > 0 ? Math.max(...costs) : 0;
  const minTurnCost = costs.length > 0 ? Math.min(...costs) : 0;

  const byProviderWithPercentage = Object.entries(byProvider).reduce(
    (acc, [provider, data]) => {
      acc[provider] = { ...data, percentage: percentage[provider] };
      return acc;
    },
    {} as Record<
      string,
      { tokens: number; cost: number; turnCount: number; percentage: number }
    >,
  );

  return {
    totalTokens,
    totalCost,
    turnCount,
    costPerTurn: turnCount > 0 ? totalCost / turnCount : 0,
    byProvider: byProviderWithPercentage,
    maxTurnCost,
    minTurnCost,
    lastUpdated: Date.now(),
  };
}

/**
 * React hook for computing session usage summary from messages.
 * Memoized to avoid recalculation on every render.
 */
export function useSessionUsageSummary(
  messages: UIMessage[],
): SessionUsageSummary {
  return useMemo(
    () => computeSessionUsageSummary(messages),
    [messages],
  );
}

/**
 * Format a cost value as a currency string.
 */
export function formatCost(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(cents / 100);
}

/**
 * Format token count with K/M abbreviation.
 */
export function formatTokens(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}K`;
  }
  return String(count);
}

/**
 * Hook to fetch and memoize usage metadata for a session.
 * Returns undefined while loading, and updates when sessionId changes.
 */
export function useSessionUsageData(sessionId: string | undefined) {
  const [usageData, setUsageData] = React.useState<Record<string, MessageUsage> | undefined>();

  React.useEffect(() => {
    if (!sessionId) {
      setUsageData(undefined);
      return;
    }

    // Load usage data from IPC if available
    // For now, this is a placeholder; actual implementation depends on
    // how usage data is persisted and fetched from the backend.
    // The parent component (Chat page) will provide this via context or props.
  }, [sessionId]);

  return usageData;
}

// Re-export React for the hook
import React from 'react';
