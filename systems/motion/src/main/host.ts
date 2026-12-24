/**
 * systems/motion/src/main/host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Injected Electron / DB / settings / AI adapters.
 *
 * `systems/motion` must not import Electron, native addons, `src/`, or other
 * systems. The desktop app binds a concrete host before registering IPC.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { LanguageModel, Tool } from 'ai';
import type { ToolPolicyMap } from '@qeda/agent-core';

export type ModelTarget = { providerId: string; modelId: string };

export interface MotionSqlStatement {
  get: (...params: any[]) => any;
  all: (...params: any[]) => any[];
  run: (...params: any[]) => { changes: number };
}

export interface MotionSqlDatabase {
  prepare: (sql: string) => MotionSqlStatement;
}

export interface MotionWindowLike {
  isDestroyed: () => boolean;
  once?: (event: 'closed', listener: () => void) => void;
  on?: (event: string, listener: () => void) => void;
  destroy?: () => void;
  loadURL?: (url: string) => Promise<void>;
  webContents: {
    id?: number;
    isDestroyed?: () => boolean;
    send: (channel: string, payload?: unknown) => void;
    on?: (event: string, listener: (...args: any[]) => void) => void;
  };
}

export interface MotionIpcMain {
  handle: (
    channel: string,
    listener: (event: any, ...args: any[]) => unknown,
  ) => void;
}

export interface MotionNativeImage {
  isEmpty: () => boolean;
  getSize: () => { width: number; height: number };
  resize: (opts: { width?: number; height?: number; quality?: string }) => MotionNativeImage;
  toPNG: () => Buffer;
  toDataURL: () => string;
}

export interface MotionHost {
  ipcMain: MotionIpcMain;
  getPath: (name: string) => string;
  getAppPath: () => string;
  isPackaged: () => boolean;
  resourcesPath: string;
  showOpenDialog: (
    window: unknown,
    options: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog: (
    window: unknown,
    options: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePath?: string }>;
  showItemInFolder: (target: string) => void;
  showMessageBox: (
    window: unknown,
    options: Record<string, unknown>,
  ) => Promise<{ response: number }>;
  trashItem: (target: string) => Promise<void>;
  openPath: (target: string) => Promise<string>;
  createNativeImageFromPath: (target: string) => MotionNativeImage;
  createRenderWindow: (options: Record<string, unknown>) => MotionWindowLike;
  getPreloadPath: () => string;
  resolveHtmlPath: (htmlFileName: string) => string;
  getDb: () => MotionSqlDatabase;
  getSettings: () => {
    activeProvider: string;
    activeModel: string;
    blender?: {
      enabled?: boolean;
      path?: string;
      timeoutMs?: number;
      maxTriangles?: number;
      authoredGeneration?: string;
      visionModel?: string;
      live?: { host?: string; port?: number };
    };
  };
  resolveModel: (providerId: string, modelId: string) => LanguageModel;
  resolveModelChain: () => Promise<Array<{ providerId: string; modelId: string }>>;
  prepareModelMessages: (...args: any[]) => Promise<any>;
  captureUsage: (db: unknown, input: Record<string, unknown>) => any;
  renderProjectContext: (...args: any[]) => any;
  resolveActiveProjectId: (scoped?: string | null) => string | null;
  isRetryableProviderError: (error: unknown) => boolean;
  describeFallbackReason: (error: unknown) => string;
  isOutputChunk: (type: unknown) => boolean;
  createLoadSkillTool: (copilot: string) => Tool;
  skillPrompt: (copilot: string) => string;
  resolveVisionModel: (providerId: string, modelId: string) => LanguageModel | null;
  selectVisionModel: (
    task: string,
  ) => Promise<{ providerId: string; modelId: string } | null>;
  createStallGuard: (...args: any[]) => any;
  withBoundedToolOutput: <T>(tools: T) => T;
  coreAgentTools: Record<string, Tool>;
  CORE_AGENT_GUIDE: string;
  VECTOR_GRAPHIC_GUIDE: string;
  PROJECT_BRIEF_GUIDE: string;
  coreToolPolicies: ToolPolicyMap;
  mcpManager: {
    loadToolsForEnabledServers: () => Promise<{
      tools: Record<string, Tool>;
      summaries: Array<{ serverId: string; serverName: string; tools: Array<{ name: string }> }>;
      activeCount?: number;
    }>;
    executeTool: (server: string, tool: string, args: unknown) => Promise<unknown>;
  };
}

let boundHost: MotionHost | null = null;

export function bindMotionHost(host: MotionHost): void {
  boundHost = host;
}

export function getMotionHost(): MotionHost {
  if (!boundHost) {
    throw new Error(
      'Motion host is not bound. Call bindMotionHost() from the Electron main process.',
    );
  }
  return boundHost;
}

export function isMotionHostBound(): boolean {
  return boundHost !== null;
}

export function getDb(): MotionSqlDatabase {
  return getMotionHost().getDb();
}
export function getSettings(): ReturnType<MotionHost['getSettings']> {
  return getMotionHost().getSettings();
}
export function resolveModel(providerId: string, modelId: string): LanguageModel {
  return getMotionHost().resolveModel(providerId, modelId);
}
export function resolveModelChain(): Promise<Array<{ providerId: string; modelId: string }>> {
  return getMotionHost().resolveModelChain();
}
export function prepareModelMessages(...args: any[]): Promise<any> {
  return getMotionHost().prepareModelMessages(...args);
}
export function captureUsage(db: unknown, input: Record<string, unknown>): any {
  return getMotionHost().captureUsage(db, input);
}
export function renderProjectContext(...args: any[]): any {
  return getMotionHost().renderProjectContext(...args);
}
export function resolveActiveProjectId(scoped?: string | null): string | null {
  return getMotionHost().resolveActiveProjectId(scoped);
}
export function isRetryableProviderError(error: unknown): boolean {
  return getMotionHost().isRetryableProviderError(error);
}
export function describeFallbackReason(error: unknown): string {
  return getMotionHost().describeFallbackReason(error);
}
export function isOutputChunk(type: unknown): boolean {
  return getMotionHost().isOutputChunk(type);
}
export function createLoadSkillTool(copilot: string): Tool {
  return getMotionHost().createLoadSkillTool(copilot);
}
export function skillPrompt(copilot: string): string {
  return getMotionHost().skillPrompt(copilot);
}
export function resolveVisionModel(providerId: string, modelId: string): LanguageModel | null {
  return getMotionHost().resolveVisionModel(providerId, modelId);
}
export function selectVisionModel(task: string) {
  return getMotionHost().selectVisionModel(task);
}
export function createStallGuard(...args: any[]) {
  return getMotionHost().createStallGuard(...args);
}
export function withBoundedToolOutput<T>(tools: T): T {
  return getMotionHost().withBoundedToolOutput(tools);
}
export function resolveHtmlPath(htmlFileName: string): string {
  return getMotionHost().resolveHtmlPath(htmlFileName);
}

export const mcpManager = {
  loadToolsForEnabledServers: () => getMotionHost().mcpManager.loadToolsForEnabledServers(),
  executeTool: (server: string, tool: string, args: unknown) =>
    getMotionHost().mcpManager.executeTool(server, tool, args),
};

export const coreAgentTools: Record<string, Tool> = new Proxy(
  {},
  {
    get: (_target, prop, receiver) =>
      Reflect.get(getMotionHost().coreAgentTools, prop, receiver),
    ownKeys: () => Reflect.ownKeys(getMotionHost().coreAgentTools),
    getOwnPropertyDescriptor: (_target, prop) =>
      Reflect.getOwnPropertyDescriptor(getMotionHost().coreAgentTools, prop),
  },
);

export const coreToolPolicies: ToolPolicyMap = new Proxy(
  {},
  {
    get: (_target, prop, receiver) =>
      Reflect.get(getMotionHost().coreToolPolicies, prop, receiver),
    ownKeys: () => Reflect.ownKeys(getMotionHost().coreToolPolicies),
    getOwnPropertyDescriptor: (_target, prop) =>
      Reflect.getOwnPropertyDescriptor(getMotionHost().coreToolPolicies, prop),
  },
);

export function CORE_AGENT_GUIDE(): string {
  return getMotionHost().CORE_AGENT_GUIDE;
}
export function VECTOR_GRAPHIC_GUIDE(): string {
  return getMotionHost().VECTOR_GRAPHIC_GUIDE;
}
export function PROJECT_BRIEF_GUIDE(): string {
  return getMotionHost().PROJECT_BRIEF_GUIDE;
}
