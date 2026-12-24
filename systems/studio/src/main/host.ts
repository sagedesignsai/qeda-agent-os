/**
 * systems/studio/src/main/host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Injected Electron / DB / settings / AI / cross-system adapters.
 *
 * `systems/studio` must not import Electron, native addons, `src/`, or other
 * systems. The desktop app binds a concrete host before registering IPC.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { LanguageModel, Tool } from 'ai';

export type TraceProjectStore = any;
export type MotionProjectStore = any;
export type ModelTarget = { providerId: string; modelId: string };
export type PlanManager = any;
export type MotionToolContext = any;
export type MotionApplyResult = any;
export type CaptureDisplay = any;
export type ResolvedCapture = any;
export type Project = {
  id: string;
  name: string;
  description?: string | null;
  repo_path?: string | null;
};
export type CodeProject = {
  id: string;
  name: string;
  directory: string;
};

export interface StudioSqlStatement {
  get: (...params: any[]) => any;
  all: (...params: any[]) => any[];
  run: (...params: any[]) => { changes: number };
}

export interface StudioSqlDatabase {
  prepare: (sql: string) => StudioSqlStatement;
  transaction: <T>(fn: () => T) => () => T;
}

export interface StudioWindowLike {
  isDestroyed: () => boolean;
  once: (event: 'closed', listener: () => void) => void;
  setProgressBar: (progress: number) => void;
  webContents: {
    isDestroyed: () => boolean;
    send: (channel: string, payload?: unknown) => void;
  };
}

export interface StudioIpcMain {
  handle: (
    channel: string,
    listener: (event: unknown, ...args: any[]) => unknown,
  ) => void;
}

export interface StudioHost {
  ipcMain: StudioIpcMain;
  getUserDataPath: () => string;
  getDownloadsPath: () => string;
  getAppPath: () => string;
  getDesktopSources: (opts: {
    types: Array<'screen' | 'window'>;
    thumbnailSize?: { width: number; height: number };
    fetchWindowIcons?: boolean;
  }) => Promise<
    Array<{
      id: string;
      name: string;
      thumbnail: { toDataURL: () => string };
      display_id: string;
      appIcon: { toDataURL: () => string } | null;
    }>
  >;
  showSaveDialog: (
    window: unknown,
    options: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePath?: string }>;
  showOpenDialog: (
    window: unknown,
    options: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePaths: string[] }>;
  showItemInFolder: (target: string) => void;
  getCursorScreenPoint: () => { x: number; y: number };
  getPrimaryDisplay: () => {
    bounds: { x: number; y: number; width: number; height: number };
    scaleFactor: number;
    size: { width: number; height: number };
  };
  startPowerSaveBlocker: () => number;
  stopPowerSaveBlocker: (id: number) => void;
  isPowerSaveBlockerStarted: (id: number) => boolean;
  notifySignIn: () => void;
  getAllWindows: () => StudioWindowLike[];
  getDb: () => StudioSqlDatabase;
  getSettings: () => {
    activeProvider: string;
    activeModel: string;
  };
  getProject: (id: string) => {
    id: string;
    name: string;
    description?: string | null;
    repo_path?: string | null;
  } | null;
  resolveModel: (providerId: string, modelId: string) => LanguageModel;
  resolveModelChain: () => Promise<
    Array<{ providerId: string; modelId: string }>
  >;
  getTtsAsset: (id: string) => {
    id: string;
    label?: string;
    durationMs?: number;
    createdAt?: number;
  } | null;
  getTtsAssetPath: (id: string) => string | null;
  captureUsage: (
    db: unknown,
    input: Record<string, unknown>,
  ) =>
    | {
        createdAt: number;
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        cacheCreatedTokens: number;
        estimatedCost: number;
        provider: string;
        model: string;
        agentName: string;
      }
    | undefined;
  prepareModelMessages: (...args: any[]) => Promise<any>;
  renderProjectContext: (...args: any[]) => any;
  resolveActiveProjectId: (scoped?: string | null) => string | null;
  isRetryableProviderError: (error: unknown) => boolean;
  describeFallbackReason: (error: unknown) => string;
  isOutputChunk: (type: unknown) => boolean;
  createPlanTools: (planManager: unknown) => Record<string, Tool>;
  createPlanManager: () => {
    setEmit: (listener: (event: any) => void) => void;
    stopCondition: () => any;
    reset: () => void;
  };
  computerUseTools: Record<string, Tool>;
  browserUseTools: Record<string, Tool>;
  createVectorGraphicSubagentTool: (opts?: unknown) => Tool;
  VECTOR_GRAPHIC_GUIDE: string;
  createProjectBriefSubagentTool: (opts?: unknown) => Tool;
  PROJECT_BRIEF_GUIDE: string;
  createLoadSkillTool: (copilot: string) => Tool;
  skillPrompt: (copilot: string) => string;
  getStudioCapability: Tool;
  studioCopilotApprovalPolicy: any;
  filesystemTools: { readFile: Tool; listDir: Tool };
  isComputerUseEnabled: () => boolean;
  pinCaptureWindow: (...args: any[]) => any;
  resolveCaptureRequest: (...args: any[]) => any;
  resolveNativeWindowRect: (...args: any[]) => any;
  toCaptureGeometry: (...args: any[]) => any;
  listCodeProjects: (projectId: string) => Array<{
    id: string;
    name: string;
    directory: string;
  }>;
  createPreviewController: () => {
    start: (input: { directory: string; script?: string }) => Promise<any>;
    getStatus: () => any;
    subscribe: (listener: (status: any) => void) => () => void;
    stop: () => Promise<any>;
    dispose: () => void;
  };
  openBrowser: (
    url: string,
    options: { visible: true; partition?: string },
  ) => { id: string; bounds: { x: number; y: number; width: number; height: number } };
  focusBrowser: (browserId: string) => void;
  getTraceProjectStore: () => any;
  getMotionProjectStore: () => any;
  createTraceTools: (opts: { store: any }) => Record<string, any>;
  createMotionTools: (opts: any) => Record<string, any>;
  createBlankMotionDocument: (opts: { name: string }) => any;
  applyMotionCommand: (...args: any[]) => any;
  mintMotionApprovalToken: (...args: any[]) => any;
  diffMotionDocuments: (a: unknown, b: unknown) => unknown;
  bundleTraceProjectMedia: (project: unknown, path: string) => Promise<any>;
  packageMotionProjectForShowcase: (...args: any[]) => Promise<any>;
}

let boundHost: StudioHost | null = null;

export function bindStudioHost(host: StudioHost): void {
  boundHost = host;
}

export function getStudioHost(): StudioHost {
  if (!boundHost) {
    throw new Error(
      'Studio host is not bound. Call bindStudioHost() from the Electron main process.',
    );
  }
  return boundHost;
}

export function isStudioHostBound(): boolean {
  return boundHost !== null;
}
