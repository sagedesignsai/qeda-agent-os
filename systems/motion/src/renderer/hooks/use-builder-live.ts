/**
 * hooks/use-builder-live.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Polling bridge for the Architect live Blender panel.
 *
 * The addon is request/response and every command runs on Blender's main
 * thread, so polling has to stay cheap:
 *
 * - viewport captures and scene snapshots run on separate schedules;
 * - the next poll is scheduled only after the previous one finished, so a slow
 *   capture cannot stack requests behind it;
 * - background polls never show the busy spinner;
 * - polling stops when the document is hidden, slows when the app loses focus
 *   (the user is in Blender) or an agent turn is running, and can be paused;
 * - identical snapshots are dropped before they reach React.
 *
 * Commands never overlap; the main-process service coalesces them as well.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  BuilderLivePickResult,
  BuilderLiveSnapshot,
  BuilderLiveStatus,
  BuilderLiveViewport,
} from '@qeda/ipc-contracts';

const DEFAULT_STATUS: BuilderLiveStatus = {
  state: 'disconnected',
  host: '127.0.0.1',
  port: 9876,
};

const DEFAULT_SNAPSHOT_INTERVAL_MS = 6_000;
const DEFAULT_VIEWPORT_MAX_SIZE = 768;
/** Background snapshot polls may reuse a result this recent. */
const BACKGROUND_SNAPSHOT_MAX_AGE_MS = 2_500;

export interface UseBuilderLiveOptions {
  sessionId: string;
  enabled: boolean;
  /** Viewport refresh interval in ms. Defaults to 1500 ms. */
  intervalMs?: number;
  /**
   * Scene snapshot interval in ms. Defaults to 6000 ms — the snapshot walks the
   * whole scene and is far more expensive than a viewport capture.
   */
  snapshotIntervalMs?: number;
  /** Longest requested viewport edge. Defaults to 768 px. */
  maxSize?: number;
  /** Pause background polling while keeping manual refresh available. */
  paused?: boolean;
  /**
   * A Model Builder turn is running. The agent's Blender commands share the
   * addon queue with captures, so back off instead of slowing the build down.
   */
  agentRunning?: boolean;
}

interface BuilderLiveLaunchResult {
  launched: boolean;
  alreadyRunning?: boolean;
  pid?: number;
  path?: string;
  error?: string;
  status: BuilderLiveStatus;
}

export interface UseBuilderLiveReturn {
  status: BuilderLiveStatus;
  snapshot: BuilderLiveSnapshot | null;
  viewport: BuilderLiveViewport | null;
  busy: boolean;
  /** A GUI Blender is being opened and its add-on socket awaited. */
  launching: boolean;
  error: string | null;
  connect: () => Promise<void>;
  launch: () => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<void>;
  pick: (x: number, y: number) => Promise<BuilderLivePickResult | null>;
  select: (names: string[]) => Promise<void>;
  setFrame: (frame: number) => Promise<void>;
}

function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return window.electron.ipc.invoke(channel, payload) as Promise<T>;
}

export function useBuilderLive({
  sessionId,
  enabled,
  intervalMs = 1_500,
  snapshotIntervalMs = DEFAULT_SNAPSHOT_INTERVAL_MS,
  maxSize = DEFAULT_VIEWPORT_MAX_SIZE,
  paused = false,
  agentRunning = false,
}: UseBuilderLiveOptions): UseBuilderLiveReturn {
  const [status, setStatus] = useState<BuilderLiveStatus>(DEFAULT_STATUS);
  const [snapshot, setSnapshot] = useState<BuilderLiveSnapshot | null>(null);
  const [viewport, setViewport] = useState<BuilderLiveViewport | null>(null);
  const [busy, setBusy] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [documentVisible, setDocumentVisible] = useState(
    () =>
      typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );
  const [windowFocused, setWindowFocused] = useState(
    () => typeof document === 'undefined' || document.hasFocus(),
  );
  const mounted = useRef(true);
  const snapshotRunning = useRef(false);
  const viewportRunning = useRef(false);
  const snapshotKey = useRef('');
  const autoConnectTried = useRef(false);
  const maxSizeRef = useRef(maxSize);

  useEffect(() => {
    maxSizeRef.current = maxSize;
  }, [maxSize]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A minimized / occluded window still runs timers. Pause the Blender feed
  // instead of burning its main thread for frames nobody can see.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      setDocumentVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // When the app window is not focused the user is almost certainly working
  // inside Blender. Keep the preview alive on a second monitor, but slow it
  // down so captures stop competing with the modelling itself.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await invoke<BuilderLiveStatus>('builder-live:status');
      if (mounted.current) setStatus(next);
      return next;
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
      return null;
    }
  }, []);

  const refreshSnapshot = useCallback(
    async (options: { background?: boolean } = {}) => {
      if (snapshotRunning.current) return;
      snapshotRunning.current = true;
      try {
        const next = await invoke<BuilderLiveSnapshot>(
          'builder-live:snapshot',
          {
            maxAgeMs: options.background ? BACKGROUND_SNAPSHOT_MAX_AGE_MS : 0,
          },
        );
        if (!mounted.current) return;
        // The snapshot changes far less often than the frame. Skip the React
        // update (and the scene-tree rebuild) when nothing changed.
        const key = JSON.stringify(next);
        if (key !== snapshotKey.current) {
          snapshotKey.current = key;
          setSnapshot(next);
        }
        setError(null);
      } catch (cause) {
        if (!mounted.current) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        // A failed command usually means the socket died; reflect that instead
        // of showing a connected panel that cannot do anything.
        void refreshStatus();
      } finally {
        snapshotRunning.current = false;
      }
    },
    [refreshStatus],
  );

  const refreshViewport = useCallback(
    async (options: { background?: boolean } = {}) => {
      if (viewportRunning.current) return;
      viewportRunning.current = true;
      if (!options.background) setBusy(true);
      try {
        const next = await invoke<BuilderLiveViewport>(
          'builder-live:viewport',
          {
            sessionId,
            maxSize: maxSizeRef.current,
            // Background polls may reuse a fresh in-flight capture. Manual
            // refreshes and anything after a scene change must capture anew.
            fresh: !options.background,
          },
        );
        if (!mounted.current) return;
        if (next?.url) {
          setViewport(next);
          setError(null);
        } else if (next?.error) {
          setError(next.error);
        }
      } catch (cause) {
        if (!mounted.current) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        void refreshStatus();
      } finally {
        viewportRunning.current = false;
        if (mounted.current && !options.background) setBusy(false);
      }
    },
    [refreshStatus, sessionId],
  );

  const refresh = useCallback(async () => {
    const current = await refreshStatus();
    if (current?.state !== 'connected') return;
    await Promise.allSettled([refreshSnapshot(), refreshViewport()]);
  }, [refreshStatus, refreshSnapshot, refreshViewport]);

  const connect = useCallback(async () => {
    setError(null);
    try {
      const next = await invoke<BuilderLiveStatus>('builder-live:connect');
      if (!mounted.current) return;
      setStatus(next);
      if (next.state !== 'connected') {
        setError(next.error ?? 'Blender is not connected.');
        return;
      }
      await refresh();
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    }
  }, [refresh]);

  const launch = useCallback(async () => {
    setError(null);
    setLaunching(true);
    try {
      const result = await invoke<BuilderLiveLaunchResult>(
        'builder-live:launch',
      );
      if (!mounted.current) return;
      if (result.status) setStatus(result.status);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.status?.state !== 'connected') {
        setError(
          result.alreadyRunning
            ? 'Blender is running but the MCP add-on is not answering. Start its server from the Blender N-panel, then press Connect.'
            : 'Blender started, but the MCP add-on did not answer. Make sure it is installed and enabled, then press Connect.',
        );
        return;
      }
      await refresh();
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (mounted.current) setLaunching(false);
    }
  }, [refresh]);

  const disconnect = useCallback(async () => {
    try {
      const next = await invoke<BuilderLiveStatus>('builder-live:disconnect');
      if (mounted.current) {
        setStatus(next);
        setSnapshot(null);
        setViewport(null);
        snapshotKey.current = '';
      }
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    }
  }, []);

  const pick = useCallback(async (x: number, y: number) => {
    try {
      return await invoke<BuilderLivePickResult>('builder-live:pick', {
        x,
        y,
      });
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
      return null;
    }
  }, []);

  const select = useCallback(
    async (names: string[]) => {
      try {
        await invoke('builder-live:select', { names });
        await refreshSnapshot();
      } catch (cause) {
        if (mounted.current) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    },
    [refreshSnapshot],
  );

  const setFrame = useCallback(
    async (frame: number) => {
      try {
        await invoke('builder-live:frame', { frame });
        await Promise.allSettled([refreshSnapshot(), refreshViewport()]);
      } catch (cause) {
        if (mounted.current) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    },
    [refreshSnapshot, refreshViewport],
  );

  // Try once when the panel opens. A failure is shown in the connection card;
  // the user can retry explicitly.
  useEffect(() => {
    if (!enabled) {
      autoConnectTried.current = false;
      return;
    }
    if (autoConnectTried.current) return;
    autoConnectTried.current = true;
    void connect();
  }, [enabled, connect]);

  // Viewport loop. The next tick is scheduled after the capture finishes, so a
  // slow Blender frame naturally stretches the interval instead of piling up.
  useEffect(() => {
    if (!enabled || paused || !documentVisible) return;
    if (status.state !== 'connected') return;
    let cancelled = false;
    let timer: number | undefined;
    // Unfocused means the user is probably inside Blender; a streaming turn
    // means the agent is using the same addon queue. Keep the preview moving,
    // but at a quarter of the focused rate.
    const live = windowFocused && !agentRunning;
    const baseInterval = live ? intervalMs : Math.max(intervalMs * 4, 6_000);
    const tick = async () => {
      const startedAt = Date.now();
      await refreshViewport({ background: true });
      if (cancelled) return;
      const elapsed = Date.now() - startedAt;
      // If Blender needed longer than the interval to serve the capture, give
      // it at least as much idle time again before asking for the next one.
      const delay = Math.max(baseInterval, elapsed * 2);
      timer = window.setTimeout(tick, delay);
    };
    // Refresh immediately when the app regains focus. When it loses focus (or
    // the agent starts working) do not steal a capture from Blender.
    if (live) void tick();
    else timer = window.setTimeout(tick, baseInterval);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [
    enabled,
    paused,
    documentVisible,
    windowFocused,
    agentRunning,
    status.state,
    intervalMs,
    refreshViewport,
  ]);

  // Scene tree loop — much slower than the viewport, because the snapshot
  // walks every object in the scene on Blender's main thread.
  useEffect(() => {
    if (!enabled || paused || !documentVisible) return;
    if (status.state !== 'connected') return;
    let cancelled = false;
    let timer: number | undefined;
    const live = windowFocused && !agentRunning;
    const baseInterval = live ? snapshotIntervalMs : snapshotIntervalMs * 2;
    const tick = async () => {
      await refreshSnapshot({ background: true });
      if (cancelled) return;
      timer = window.setTimeout(tick, baseInterval);
    };
    if (live) void tick();
    else timer = window.setTimeout(tick, baseInterval);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [
    enabled,
    paused,
    documentVisible,
    windowFocused,
    agentRunning,
    status.state,
    snapshotIntervalMs,
    refreshSnapshot,
  ]);

  return {
    status,
    snapshot,
    viewport,
    busy,
    launching,
    error,
    connect,
    launch,
    disconnect,
    refresh,
    pick,
    select,
    setFrame,
  };
}
