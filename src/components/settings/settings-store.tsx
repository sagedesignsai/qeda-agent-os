/**
 * components/settings/settings-store.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared state for the multiview Settings dialog.
 *
 * Why this exists: the dialog loads `settings:get` exactly once per open and
 * hands the result to every section. Without it, each section would refetch on
 * mount — so tabbing away from a half-typed API key and back would silently
 * discard it.
 *
 * Sections save independently. `settings:save` merges the incoming patch over
 * the stored settings rather than replacing them (see ipc/handlers.ts), so a
 * section can send only the fields it edits without clobbering provider keys,
 * service keys, or the embedding setup.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import type {
  BuilderEngine,
  McpServerSettings,
  ServiceStatus,
} from '@/main/ipc/channels';
import type { ApprovalMode } from '@/main/tools/approval-mode';
import {
  DEFAULT_BUILDER_MAX_STEPS,
  DEFAULT_E2B_SANDBOX_TEMPLATE,
} from '@/lib/builder/engine';
import {
  DEFAULT_TERMINAL_SETTINGS,
  type TerminalSettings,
} from '@/lib/terminal-settings';

/** The subset of `settings:get` the sections actually read. */
export interface SettingsSnapshot {
  approvalMode: ApprovalMode;
  activeProvider: string;
  activeModel: string;
  fallbackEnabled: boolean;
  /**
   * Optional vision provider/model override in `providerId/modelId` form
   * (stored as `blender.visionModel`). Empty string means automatic vision
   * model selection (OpenRouter free → Gemini → Ollama).
   */
  visionModel: string;
  /** RAG embedding endpoint + model; empty means "fall back to the environment". */
  embeddingProvider: string;
  embeddingModel: string;
  /** Which agent runtime powers Builder coding turns. */
  builderEngine: BuilderEngine;
  /** Launch command for the `custom` ACP agent profile. */
  builderAcpCommand: string;
  /** Argument override for the ACP agent. */
  builderAcpArgs: string[];
  /** Maximum model/tool steps in one Local Builder turn. */
  builderMaxSteps: number;
  /**
   * Configured MCP server list (env/headers stripped of secret values;
   * use hasEnv/hasHeaders booleans as presence indicators).
   */
  mcpServers: Array<
    Omit<McpServerSettings, 'env' | 'headers'> & {
      hasEnv: boolean;
      hasHeaders: boolean;
    }
  >;
  /**
   * E2B sandbox session timeout in ms. Defaults to 3_600_000 (1 hour).
   * Only meaningful when the Builder engine is OpenCode and the user opts
   * into running a session inside a remote E2B sandbox.
   */
  e2bSandboxTimeoutMs: number;
  /** E2B template alias used for OpenCode sandbox sessions. */
  e2bSandboxTemplate: string;
  terminal: TerminalSettings;
  /**
   * Whether an encrypted GitHub PAT is stored for cloning private repos
   * into the E2B sandbox. The value itself never leaves the main process.
   */
  githubPatSet: boolean;
  computerUse: { enabled: boolean; allowedWindows: string[] };
  offlineModel: string;
  downloadedOfflineModels: string[];
}

const EMPTY: SettingsSnapshot = {
  approvalMode: 'supervised',
  activeProvider: '',
  activeModel: '',
  fallbackEnabled: true,
  visionModel: '',
  embeddingProvider: '',
  embeddingModel: '',
  builderEngine: 'local',
  builderAcpCommand: '',
  builderAcpArgs: [],
  builderMaxSteps: DEFAULT_BUILDER_MAX_STEPS,
  mcpServers: [],
  e2bSandboxTimeoutMs: 3_600_000,
  e2bSandboxTemplate: DEFAULT_E2B_SANDBOX_TEMPLATE,
  terminal: DEFAULT_TERMINAL_SETTINGS,
  githubPatSet: false,
  computerUse: { enabled: false, allowedWindows: [] },
  offlineModel: '',
  downloadedOfflineModels: [],
};

interface SettingsStoreValue {
  /** Null until the first `settings:get` resolves. */
  snapshot: SettingsSnapshot | null;
  saving: boolean;
  services: ServiceStatus[] | null;
  loadServices: () => Promise<ServiceStatus[]>;
  /** Merge `patch` into the stored settings. Throws so callers can toast. */
  save: (patch: Record<string, unknown>) => Promise<void>;
}

const SettingsStoreContext = createContext<SettingsStoreValue | null>(null);

export function SettingsStoreProvider({
  active,
  children,
}: {
  /** While true, (re)load the snapshot — pass the dialog's `open` flag. */
  active: boolean;
  children: React.ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [saving, setSaving] = useState(false);
  const [services, setServices] = useState<ServiceStatus[] | null>(null);
  const servicesPromise = useRef<Promise<ServiceStatus[]> | null>(null);
  const servicesSession = useRef(0);

  useEffect(() => {
    if (!active) {
      // Drop the previous open's state so a reopened dialog never shows a
      // half-stale snapshot while the new one is in flight.
      setSnapshot(null);
      setServices(null);
      servicesPromise.current = null;
      servicesSession.current += 1;
      return;
    }

    let cancelled = false;
    window.electron.ipc
      .invoke<
        Partial<SettingsSnapshot> & {
          blender?: { visionModel?: string };
        }
      >('settings:get')
      .then((s) => {
        if (cancelled) return undefined;
        setSnapshot({
          ...EMPTY,
          ...s,
          fallbackEnabled: s.fallbackEnabled !== false,
          // `settings:get` returns `blender.visionModel`; flatten it for the UI.
          visionModel: s.blender?.visionModel ?? s.visionModel ?? '',
        });
        return undefined;
      })
      .catch((err) => {
        console.error('settings:get failed', err);
      });

    return () => {
      cancelled = true;
    };
  }, [active]);

  const loadServices = useCallback(() => {
    if (servicesPromise.current) return servicesPromise.current;

    const session = servicesSession.current;
    let request: Promise<ServiceStatus[]>;
    request = window.electron.ipc
      .invoke<ServiceStatus[]>('services:list')
      .then((list) => {
        if (session === servicesSession.current) setServices(list);
        return list;
      })
      .catch((err) => {
        if (servicesPromise.current === request) servicesPromise.current = null;
        throw err;
      });
    servicesPromise.current = request;
    return request;
  }, []);

  const save = useCallback(async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      await window.electron.ipc.invoke('settings:save', patch);
      // Sections save nested shapes (`blender.visionModel`), while the snapshot
      // exposes the flattened `visionModel`. Mirror the nested value so a
      // consumer added later does not read a stale override after save.
      const nextSnapshot: Record<string, unknown> = { ...patch };
      const blenderPatch = nextSnapshot.blender;
      if (
        blenderPatch &&
        typeof blenderPatch === 'object' &&
        !Array.isArray(blenderPatch)
      ) {
        const visionModel = (blenderPatch as { visionModel?: unknown })
          .visionModel;
        if (typeof visionModel === 'string') {
          nextSnapshot.visionModel = visionModel;
        }
      }
      delete nextSnapshot.blender;
      setSnapshot((prev) =>
        prev
          ? { ...prev, ...(nextSnapshot as Partial<SettingsSnapshot>) }
          : prev,
      );
    } finally {
      setSaving(false);
    }
  }, []);

  return (
    <SettingsStoreContext.Provider
      value={{ snapshot, saving, services, loadServices, save }}
    >
      {children}
    </SettingsStoreContext.Provider>
  );
}

export function useSettingsStore(): SettingsStoreValue {
  const ctx = useContext(SettingsStoreContext);
  if (!ctx) {
    throw new Error(
      'useSettingsStore must be used within a SettingsStoreProvider.',
    );
  }
  return ctx;
}
