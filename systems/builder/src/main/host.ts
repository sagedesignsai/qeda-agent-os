/**
 * systems/builder/src/main/host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Injected Electron / DB / settings / AI adapters.
 *
 * `systems/builder` must not import Electron, native addons, or `src/main`.
 * The desktop app binds a concrete host before registering IPC or opening the
 * database-backed stores.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { LanguageModel, Tool } from 'ai';
import type { McpServerSettings } from '@qeda/ipc-contracts';

export interface BuilderSqlStatement {
  get: (...params: any[]) => any;
  all: (...params: any[]) => any[];
  run: (...params: any[]) => { changes: number };
}

export interface BuilderSqlDatabase {
  prepare: (sql: string) => BuilderSqlStatement;
  transaction: <T>(fn: () => T) => () => T;
}

export interface BuilderWindowLike {
  isDestroyed: () => boolean;
  once: (event: 'closed', listener: () => void) => void;
  webContents: {
    isDestroyed: () => boolean;
    send: (channel: string, payload?: unknown) => void;
  };
}

export interface BuilderIpcMain {
  handle: (
    channel: string,
    listener: (event: unknown, ...args: any[]) => unknown,
  ) => void;
}

export interface BuilderSettingsSlice {
  activeProvider: string;
  activeModel: string;
  builderEngine?: 'local' | 'opencode' | 'acp';
  builderAcpCommand?: string;
  builderAcpArgs?: string[];
  builderMaxSteps?: number;
  mcpServers?: McpServerSettings[];
  e2bSandboxTimeoutMs?: number;
  e2bSandboxTemplate?: string;
  githubPat?: string;
  providers?: Record<string, { apiKey?: string }>;
  customProviders?: Array<{ id: string; apiKey?: string }>;
}

export interface BuilderProjectRef {
  id: string;
  name: string;
  description?: string | null;
  repo_path?: string | null;
}

export interface BuilderHost {
  ipcMain: BuilderIpcMain;
  getUserDataPath: () => string;
  getAppPath: () => string;
  isPackaged: () => boolean;
  resourcesPath: string;
  openExternal: (url: string) => Promise<void>;
  showItemInFolder: (target: string) => void;
  getDb: () => BuilderSqlDatabase;
  getSettings: () => BuilderSettingsSlice;
  listProjects: () => BuilderProjectRef[];
  getProject: (id: string) => BuilderProjectRef | null;
  indexCodeProjectFiles: (input: {
    codeProjectId: string;
    projectId: string;
    directory: string;
  }) => Promise<{
    indexedFiles: number;
    indexedChunks: number;
    skippedFiles: number;
  }>;
  resolveModel: (providerId: string, modelId: string) => LanguageModel;
  loadMcpTools: () => Promise<{
    tools: Record<string, Tool>;
    activeCount: number;
  }>;
  resolveServiceKey: (serviceId: string) => string | undefined;
}

let boundHost: BuilderHost | null = null;

export function bindBuilderHost(host: BuilderHost): void {
  boundHost = host;
}

export function getBuilderHost(): BuilderHost {
  if (!boundHost) {
    throw new Error(
      'Builder host is not bound. Call bindBuilderHost() from the Electron main process.',
    );
  }
  return boundHost;
}

export function isBuilderHostBound(): boolean {
  return boundHost !== null;
}
