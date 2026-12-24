/**
 * ai/settings.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Persistent, encrypted settings storage using Electron's safeStorage API.
 *
 * All sensitive values (API keys) are encrypted on-disk via the OS keychain
 * before being written to a plain JSON file. Plain-text keys never touch disk.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pickDefaultProvider } from './registry';
import {
  DEFAULT_BUILDER_MAX_STEPS,
  DEFAULT_E2B_SANDBOX_TEMPLATE,
  type BuilderEngine,
  type McpServerSettings,
} from '../../lib/builder/engine';
import type { TtsSettings } from '../../lib/tts/types';
import {
  DEFAULT_TERMINAL_SETTINGS,
  normalizeTerminalSettings,
  type TerminalSettings,
} from '../../lib/terminal-settings';
import {
  DEFAULT_APPROVAL_MODE,
  type ApprovalMode,
} from '../tools/approval-mode';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface NamedProviderSettings {
  /** Base64-encoded safeStorage cipher. */
  apiKey?: string;
  /** Explicit credential source. Missing preserves the legacy saved-key-first behavior. */
  apiKeySource?: 'settings' | 'environment';
  baseURL?: string;
}

export interface CustomProviderSettings {
  id: string;
  name: string;
  baseURL: string;
  /** Base64-encoded safeStorage cipher. */
  apiKey?: string;
}

export interface ProvidersMap {
  [providerId: string]: NamedProviderSettings;
  // custom is stored separately to avoid polluting the index signature
}

export interface ChatGPTAccountSettings {
  /** Issued dynamic OAuth client id, scoped to this ChatGPT account registration. */
  clientId: string;
  /** Stable label that distinguishes this registration from other profiles. */
  label?: string;
  /** Stable id for this installation, shared across its ChatGPT accounts. */
  hostId?: string;
  subject?: string;
  email?: string;
  emailVerified?: boolean;
  scopes?: string;
  accessToken?: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt?: number;
  earliestRefreshAt?: number;
}

export interface AppSettings {
  activeProvider: string;
  activeModel: string;
  /**
   * Retry a failed turn on the next configured provider when the active one is
   * rate limited or unavailable. On by default.
   */
  fallbackEnabled?: boolean;
  /** Optional override for RAG embedding model. */
  embeddingProvider?: string;
  embeddingModel?: string;
  /**
   * Which agent runtime powers Builder coding turns.
   * Defaults to 'local'.
   */
  builderEngine?: BuilderEngine;
  /**
   * Launch command for the `custom` ACP agent. Built-in agents are chosen per
   * session in the Builder composer; this only describes the custom profile.
   */
  builderAcpCommand?: string;
  /** Argument override for the ACP agent. Empty means "use the profile's". */
  builderAcpArgs?: string[];
  /**
   * Maximum model/tool steps in one Local Builder turn. The default is high
   * enough for install → test → fix loops; the Settings UI clamps it to a
   * supported range.
   */
  builderMaxSteps?: number;
  /**
   * Configured Model Context Protocol (MCP) servers available to the Local Builder agent.
   */
  mcpServers?: McpServerSettings[];
  /**
   * Blender asset generation for the Model Builder. Blender is a required
   * dependency (5.2 LTS recommended); when enabled, the Model Builder agent
   * gains a `generateBlenderAsset` tool backed by headless `bpy`.
   * When disabled or Blender is absent, the tool returns a structured error
   * and the agent falls back to procedural primitives.
   */
  blender?: {
    enabled?: boolean;
    /** Explicit path to the blender binary; auto-detected when unset. */
    path?: string;
    /** Per-job timeout (ms). Defaults to 90000. */
    timeoutMs?: number;
    /**
     * Global triangle budget for authored (LLM-written) geometry jobs.
     * Defaults to 50000. Enforced from the GLB JSON chunk post-export.
     */
    maxTriangles?: number;
    /**
     * Authored generation: 'auto' allows `blender.asset.generate` to run
     * LLM-authored PART code in the deterministic harness; 'off' restores
     * template-only behavior. Defaults to 'auto'.
     */
    authoredGeneration?: 'auto' | 'off';
    /**
     * Provider/model used for visual verification (T2) and vision tasks —
     * optional. Format: `"providerId/modelId"` (e.g.
     * `"openrouter/nvidia/nemotron-3.5-super-vl:free"`, `"gemini/gemini-3.8-flash"`,
     * `"ollama/llava:7b"`). When unset, the vision provider picks automatically
     * (OpenRouter free → Gemini → Ollama) and, for T2, the pipeline stays
     * T1-only (programmatic). Configured in Settings → AI & Models → Vision model.
     */
    visionModel?: string;
    /**
     * Live Blender session used by Model Builder's Architect mode.
     * The defaults match the MCP-for-Blender addon's local socket.
     */
    live?: {
      host?: string;
      port?: number;
      autoConnect?: boolean;
      /** Viewport captures per second while the panel is visible. */
      viewportFps?: number;
    };
  };
  /**
   * External-service API keys (Tavily, Firecrawl, Context7, Unsplash, speech…),
   * keyed by service id from services/registry.ts. Encrypted at rest; the
   * environment is used as a fallback at resolution time (see services/keys.ts).
   */
  serviceKeys?: Record<string, string>;
  /**
   * Text-to-speech preferences. Only the selected provider and its per-provider
   * defaults are stored; resolving a generation falls back to the hard defaults
   * in `lib/tts/types.ts` when a field is unset.
   */
  tts?: TtsSettings;
  /**
   * Encrypted GitHub personal access token used by the E2B sandbox engine to
   * clone private repositories. Stored encrypted at rest.
   */
  githubPat?: string;
  /**
   * Timeout (ms) for an E2B sandbox session. Defaults to 3600000.
   */
  e2bSandboxTimeoutMs?: number;
  /**
   * E2B template used for OpenCode sandbox sessions. Defaults to a pinned
   * OpenCode 2 runtime; override when the E2B account uses another alias.
   */
  e2bSandboxTemplate?: string;
  /** Shell, agent, display, and history preferences for the Terminal system. */
  terminal?: TerminalSettings;
  /**
   * Set once the first-launch onboarding has been finished or skipped, so the
   * welcome flow is shown exactly once. Absent on a fresh install.
   */
  onboardingCompleted?: boolean;
  /**
   * How much the agents may do without stopping for approval.
   *
   * `supervised` is the historical behaviour (destructive/cost ask), `agent`
   * keeps only the irreversible stop, and `autopilot` never asks. Read lazily
   * by the capability policy, so a change applies to the next tool call
   * without rebuilding any cached agent.
   */
  approvalMode?: ApprovalMode;
  /**
   * Set once the first-launch spotlight tour has been completed or skipped,
   * so the structural overview is shown exactly once. Absent on a fresh install.
   */
  spotlightTourCompleted?: boolean;
  /**
   * The project the user was last working in, restored on launch.
   *
   * This is a GLOBAL DEFAULT, not a per-surface scope. A surface that carries
   * an explicit `?project=<id>` still wins for that surface only; this is what
   * applies when nothing is scoped.
   *
   * It lives here rather than in the renderer because the main process needs it
   * independently: the chat and copilot agents are handed a project id, and when
   * the renderer sends none (a fresh launch is always unscoped) the repo tools
   * would otherwise have no project to resolve `repo_path` from. Keeping it in
   * settings.json means main can answer "what is the current project" on its own.
   *
   * Not a column on `projects`: "which project is selected" is a preference of
   * this install, not a property of the project. `activeProjectExplicitlyCleared`
   * distinguishes a deliberate global choice from a first-run unset preference.
   */
  activeProjectId?: string | null;
  /**
   * Computer-use capability settings: master switch and allowlisted window
   * titles (substring match against the foreground window).
   */
  computerUse?: {
    enabled?: boolean;
    allowedWindows?: string[];
  };
  /** True when the user explicitly chose global/no-default project context. */
  activeProjectExplicitlyCleared?: boolean;
  /**
   * Selected offline (Transformers.js) model id, e.g. "Xenova/distilgpt2".
   * Used when activeProvider is "offline".
   */
  offlineModel?: string;
  /**
   * Model ids that have been downloaded and cached by Transformers.js.
   * Populated by the renderer when a download completes.
   */
  downloadedOfflineModels?: string[];
  chatgptHostId?: string;
  chatgptAccounts?: ChatGPTAccountSettings[];
  chatgptActiveAccountId?: string;
  chatgptPlanWelcomeSeen?: boolean;
  /** Legacy single-account record, migrated on the next ChatGPT sign-in. */
  chatgptAuth?: {
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
    clientId?: string;
    hostId?: string;
    idToken?: string;
    scopes?: string;
    subject?: string;
    email?: string;
    emailVerified?: boolean;
    earliestRefreshAt?: number;
  };
  providers: ProvidersMap;
  customProviders?: CustomProviderSettings[];
}

// ─── Defaults ─────────────────────────────────────────────────────────────────

/**
 * First-run defaults. Chosen from the environment so a checkout with only
 * `GROQ_API_KEY` (or OpenRouter, Gemini, …) starts on a free provider instead
 * of an unconfigured paid one.
 */
function defaultSettings(): AppSettings {
  const { provider, model } = pickDefaultProvider();
  return {
    activeProvider: provider,
    activeModel: model,
    fallbackEnabled: true,
    approvalMode: DEFAULT_APPROVAL_MODE,
    builderEngine: 'local',
    builderAcpCommand: '',
    builderAcpArgs: [],
    builderMaxSteps: DEFAULT_BUILDER_MAX_STEPS,
    e2bSandboxTemplate: DEFAULT_E2B_SANDBOX_TEMPLATE,
    terminal: DEFAULT_TERMINAL_SETTINGS,
    mcpServers: [],
    blender: {
      enabled: true,
      timeoutMs: 90_000,
      maxTriangles: 50_000,
      authoredGeneration: 'auto',
      live: {
        host: '127.0.0.1',
        port: 9876,
        autoConnect: true,
        viewportFps: 2,
      },
    },
    providers: {},
    customProviders: [],
  };
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

let _cache: AppSettings | null = null;

function readRaw(): AppSettings {
  const defaults = defaultSettings();
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    const settings = { ...defaults, ...JSON.parse(raw) };
    if (settings.activeProvider === 'offline') {
      return {
        ...settings,
        activeProvider: defaults.activeProvider,
        activeModel: defaults.activeModel,
        offlineModel: settings.offlineModel || settings.activeModel,
      };
    }
    return settings;
  } catch {
    return { ...defaults };
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Read settings (cached). API keys are still encrypted at this point. */
export function getRawSettings(): AppSettings {
  if (!_cache) _cache = readRaw();
  return _cache;
}

/** Drop the in-process cache so the next read reloads from disk. */
export function resetSettingsCache(): void {
  _cache = null;
}

/** Whether the OS-backed store can protect credentials before persistence. */
export function isCredentialStorageAvailable(): boolean {
  return safeStorage.isEncryptionAvailable();
}

/**
 * Read settings with all API keys decrypted.
 * Safe to call only in the main process.
 */
export function getSettings(): AppSettings {
  const raw = getRawSettings();
  const terminal = normalizeTerminalSettings(raw.terminal);
  if (!safeStorage.isEncryptionAvailable()) {
    return {
      ...raw,
      terminal,
      providers: Object.fromEntries(
        Object.entries(raw.providers ?? {}).map(([id, provider]) => [
          id,
          { ...provider, apiKey: undefined },
        ]),
      ),
      customProviders: raw.customProviders?.map((provider) => ({
        ...provider,
        apiKey: undefined,
      })),
      serviceKeys: undefined,
      githubPat: undefined,
      chatgptAuth: undefined,
      chatgptAccounts: raw.chatgptAccounts?.map((account) => ({
        ...account,
        accessToken: undefined,
        refreshToken: undefined,
        idToken: undefined,
      })),
      mcpServers: raw.mcpServers?.map((server) => ({
        ...server,
        env: undefined,
        headers: undefined,
      })),
    };
  }

  const decrypted: AppSettings = JSON.parse(JSON.stringify(raw));
  decrypted.terminal = terminal;

  // Decrypt external-service keys.
  if (decrypted.serviceKeys) {
    for (const [id, value] of Object.entries(decrypted.serviceKeys)) {
      if (typeof value !== 'string' || !value) continue;
      try {
        decrypted.serviceKeys[id] = safeStorage.decryptString(
          Buffer.from(value, 'base64'),
        );
      } catch {
        delete decrypted.serviceKeys[id];
      }
    }
  }

  // Decrypt GitHub PAT.
  if (typeof decrypted.githubPat === 'string' && decrypted.githubPat) {
    try {
      decrypted.githubPat = safeStorage.decryptString(
        Buffer.from(decrypted.githubPat, 'base64'),
      );
    } catch {
      decrypted.githubPat = undefined;
    }
  }
  const decryptChatGPTTokens = (account: ChatGPTAccountSettings) => {
    for (const key of ['accessToken', 'refreshToken', 'idToken'] as const) {
      const value = account[key];
      if (!value?.startsWith('enc:')) continue;
      try {
        account[key] = safeStorage.decryptString(
          Buffer.from(value.slice(4), 'base64'),
        );
      } catch {
        account[key] = undefined;
      }
    }
  };
  if (decrypted.chatgptAuth) {
    decryptChatGPTTokens(decrypted.chatgptAuth as ChatGPTAccountSettings);
  }
  for (const account of decrypted.chatgptAccounts ?? []) {
    decryptChatGPTTokens(account);
  }
  for (const val of Object.values(decrypted.providers)) {
    if (
      val &&
      typeof val === 'object' &&
      'apiKey' in val &&
      typeof val.apiKey === 'string'
    ) {
      try {
        val.apiKey = safeStorage.decryptString(
          Buffer.from(val.apiKey, 'base64'),
        );
      } catch {
        val.apiKey = undefined;
      }
    }
  }

  // Decrypt custom provider keys.
  if (Array.isArray(decrypted.customProviders)) {
    decrypted.customProviders = decrypted.customProviders.map((c) => {
      if (!c.apiKey) return c;
      try {
        return {
          ...c,
          apiKey: safeStorage.decryptString(Buffer.from(c.apiKey, 'base64')),
        };
      } catch {
        return { ...c, apiKey: undefined };
      }
    });
  }

  // Decrypt MCP server env and headers.
  if (Array.isArray(decrypted.mcpServers)) {
    decrypted.mcpServers = decrypted.mcpServers.map((server) => {
      const serverCopy = { ...server };
      if (serverCopy.env) {
        const decryptedEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(serverCopy.env)) {
          if (v && v.startsWith('enc:')) {
            try {
              decryptedEnv[k] = safeStorage.decryptString(
                Buffer.from(v.slice(4), 'base64'),
              );
            } catch {
              decryptedEnv[k] = '';
            }
          } else {
            decryptedEnv[k] = v;
          }
        }
        serverCopy.env = decryptedEnv;
      }
      if (serverCopy.headers) {
        const decryptedHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(serverCopy.headers)) {
          if (v && v.startsWith('enc:')) {
            try {
              decryptedHeaders[k] = safeStorage.decryptString(
                Buffer.from(v.slice(4), 'base64'),
              );
            } catch {
              decryptedHeaders[k] = '';
            }
          } else {
            decryptedHeaders[k] = v;
          }
        }
        serverCopy.headers = decryptedHeaders;
      }
      return serverCopy;
    });
  }

  return decrypted;
}

/**
 * Persist settings. Plain-text API keys are encrypted before writing to disk.
 */
export function saveSettings(settings: AppSettings): void {
  const toWrite: AppSettings = JSON.parse(JSON.stringify(settings));

  // Normalize the vision model override: trim whitespace; an empty value means
  // "automatic selection", so drop the key rather than persisting "".
  if (toWrite.blender) {
    const visionModel = toWrite.blender.visionModel?.trim();
    if (visionModel) toWrite.blender.visionModel = visionModel;
    else delete toWrite.blender.visionModel;
  }

  const encryptionAvailable = safeStorage.isEncryptionAvailable();
  const isPlaintextChatGPTToken = (value: string | undefined) =>
    Boolean(value?.trim() && !value.startsWith('enc:'));
  const hasSensitiveValues =
    Object.values(toWrite.providers ?? {}).some((provider) =>
      Boolean(provider?.apiKey?.trim()),
    ) ||
    (toWrite.customProviders ?? []).some((provider) =>
      Boolean(provider.apiKey?.trim()),
    ) ||
    Object.values(toWrite.serviceKeys ?? {}).some((value) =>
      Boolean(value?.trim()),
    ) ||
    Boolean(toWrite.githubPat?.trim()) ||
    Boolean(
      isPlaintextChatGPTToken(toWrite.chatgptAuth?.accessToken) ||
        isPlaintextChatGPTToken(toWrite.chatgptAuth?.refreshToken) ||
        isPlaintextChatGPTToken(toWrite.chatgptAuth?.idToken),
    ) ||
    (toWrite.chatgptAccounts ?? []).some(
      (account) =>
        Boolean(
          isPlaintextChatGPTToken(account.accessToken) ||
            isPlaintextChatGPTToken(account.refreshToken) ||
            isPlaintextChatGPTToken(account.idToken),
        ),
    ) ||
    (toWrite.mcpServers ?? []).some(
      (server) =>
        Object.values(server.env ?? {}).some(Boolean) ||
        Object.values(server.headers ?? {}).some(Boolean),
    );

  if (!encryptionAvailable && hasSensitiveValues) {
    throw new Error(
      'Credentials cannot be saved because OS secure storage is unavailable. Use environment variables or enable a system keychain.',
    );
  }

  if (encryptionAvailable) {
    const encryptChatGPTToken = (value: string | undefined) => {
      if (!value || value.startsWith('enc:')) return value;
      return `enc:${safeStorage.encryptString(value).toString('base64')}`;
    };
    const encryptChatGPTTokens = (account: ChatGPTAccountSettings) => {
      account.accessToken = encryptChatGPTToken(account.accessToken);
      account.refreshToken = encryptChatGPTToken(account.refreshToken);
      account.idToken = encryptChatGPTToken(account.idToken);
    };
    if (toWrite.chatgptAuth) {
      encryptChatGPTTokens(toWrite.chatgptAuth as ChatGPTAccountSettings);
    }
    for (const account of toWrite.chatgptAccounts ?? []) {
      encryptChatGPTTokens(account);
    }

    if (toWrite.serviceKeys) {
      for (const [id, value] of Object.entries(toWrite.serviceKeys)) {
        if (typeof value === 'string' && value) {
          toWrite.serviceKeys[id] = safeStorage
            .encryptString(value)
            .toString('base64');
        }
      }
    }

    if (typeof toWrite.githubPat === 'string' && toWrite.githubPat) {
      toWrite.githubPat = safeStorage
        .encryptString(toWrite.githubPat)
        .toString('base64');
    }

    for (const val of Object.values(toWrite.providers)) {
      if (
        val &&
        'apiKey' in val &&
        typeof val.apiKey === 'string' &&
        val.apiKey
      ) {
        val.apiKey = safeStorage.encryptString(val.apiKey).toString('base64');
      }
    }

    if (Array.isArray(toWrite.customProviders)) {
      toWrite.customProviders = toWrite.customProviders.map((c) => {
        if (!c.apiKey) return c;
        return {
          ...c,
          apiKey: safeStorage.encryptString(c.apiKey).toString('base64'),
        };
      });
    }

    if (Array.isArray(toWrite.mcpServers)) {
      toWrite.mcpServers = toWrite.mcpServers.map((server) => {
        const serverCopy = { ...server };
        if (serverCopy.env) {
          const encryptedEnv: Record<string, string> = {};
          for (const [k, v] of Object.entries(serverCopy.env)) {
            if (v && !v.startsWith('enc:')) {
              encryptedEnv[k] = `enc:${safeStorage
                .encryptString(v)
                .toString('base64')}`;
            } else {
              encryptedEnv[k] = v;
            }
          }
          serverCopy.env = encryptedEnv;
        }
        if (serverCopy.headers) {
          const encryptedHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(serverCopy.headers)) {
            if (v && !v.startsWith('enc:')) {
              encryptedHeaders[k] = `enc:${safeStorage
                .encryptString(v)
                .toString('base64')}`;
            } else {
              encryptedHeaders[k] = v;
            }
          }
          serverCopy.headers = encryptedHeaders;
        }
        return serverCopy;
      });
    }
  }

  fs.writeFileSync(settingsPath(), JSON.stringify(toWrite, null, 2), 'utf8');
  _cache = null;
}

export function setActiveModel(providerId: string, modelId: string): void {
  const s = getSettings();
  saveSettings({ ...s, activeProvider: providerId, activeModel: modelId });
}

/**
 * Persist a chosen active project. Deliberately the only main-process write path
 * for `activeProjectId`, so the manual sidebar picker and the automatic triggers
 * (project open, first-project creation, launch-time default) all go through one
 * place and one `settings:changed` broadcast.
 *
 * A repeated write of the same id is a no-op.
 *
 * `explicitlyCleared` records the user's deliberate All Projects choice, which
 * suppresses any "remembered" fallback. Null otherwise simply means no project
 * has been chosen yet.
 * Returns whether a write actually happened: `false` on the no-op early return,
 * `true` after a real `saveSettings`. The write itself is SILENT — callers are
 * responsible for broadcasting `settings:changed` when this returns `true`, so
 * an already-mounted `useProjectScope` does not keep a stale
 * `defaultProjectId = ''` until reload.
 */
export function setActiveProjectId(
  id: string | null,
  explicitlyCleared = false,
): boolean {
  const current = getSettings();
  const nextId: string | null = id ?? null;
  const nextExplicitlyCleared = nextId === null && explicitlyCleared;
  if (
    current.activeProjectId === nextId &&
    Boolean(current.activeProjectExplicitlyCleared) === nextExplicitlyCleared
  ) {
    return false;
  }
  saveSettings({
    ...current,
    activeProjectId: nextId,
    activeProjectExplicitlyCleared: nextExplicitlyCleared,
  });
  return true;
}
