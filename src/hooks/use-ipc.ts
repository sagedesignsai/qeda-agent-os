/**
 * hooks/use-ipc.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Thin React hook that wraps window.electron.ipc for use in components.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect } from 'react';

/** Make a typed IPC invoke call. */
export function useIpcInvoke() {
  return useCallback(
    <T = unknown>(channel: string, payload?: unknown): Promise<T> =>
      window.electron.ipc.invoke<T>(channel, payload),
    [],
  );
}

/**
 * Subscribe to IPC events pushed from main process.
 * Automatically unsubscribes when the component unmounts.
 * 
 * FIX: Caller MUST memoize the listener callback (useCallback) or include it in deps.
 * This ensures the event listener is properly re-registered when the callback changes.
 */
export function useIpcEvent(
  channel: string,
  listener: (...args: unknown[]) => void,
  deps: React.DependencyList = [],
): void {
  useEffect(() => {
    const cleanup = window.electron.ipc.on(channel, listener);
    return () => {
      cleanup();
    };
    // FIX: Include listener in deps to ensure cleanup when callback changes
  }, [channel, listener, ...deps]);
}
