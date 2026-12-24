/**
 * Derive the current AgentPlan from a BuilderSessionEvent array.
 * Deterministic and pure — replays buffered events on reconnect.
 */

import { useMemo } from 'react';
import type { AgentPlan, BuilderSessionEvent } from '@qeda/ipc-contracts';

export function useBuilderPlan(
  events: BuilderSessionEvent[],
): AgentPlan | null {
  return useMemo(() => {
    let current: AgentPlan | null = null;

    for (const event of events) {
      if (event.type === 'plan-created') {
        current = {
          ...event.plan,
          items: event.plan.items.map((item) => ({ ...item })),
        };
      } else if (event.type === 'plan-item-updated' && current !== null) {
        const existing: AgentPlan = current;
        current = {
          ...existing,
          items: existing.items.map((item) =>
            item.id === event.itemId ? { ...item, status: event.status } : item,
          ),
        };
      }
    }

    return current;
  }, [events]);
}
