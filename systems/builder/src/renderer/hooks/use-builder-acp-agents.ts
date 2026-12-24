/**
 * hooks/use-builder-acp-agents.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Discovers the ACP coding agents installed on this machine.
 *
 * Discovery is main-process work (PATH resolution); this hook only presents the
 * result. The chosen agent belongs to a session, so there is no "select" here:
 * the composer keeps the next-session choice and `session-create` records it.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useState } from 'react';
import type { AcpAgentAvailability } from '@qeda/ipc-contracts';

export function useBuilderAcpAgents(enabled: boolean) {
  const [agents, setAgents] = useState<AcpAgentAvailability[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setAgents([]);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await window.electron.ipc.invoke<AcpAgentAvailability[]>(
        'builder:acp-agents',
      );
      setAgents(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { agents, loading, error, refresh };
}
