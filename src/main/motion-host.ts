/**
 * main/motion-host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Binds Electron, SQLite, settings, model resolution, MCP, Blender process
 * helpers, and shared agent tools into `@qeda/system-motion`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  shell,
} from 'electron';
import {
  bindMotionHost,
  isMotionHostBound,
  type MotionHost,
} from '@qeda/system-motion/host';
import { getDb } from './db/client.js';
import { getSettings } from './ai/settings.js';
import { resolveModel, resolveModelChain } from './ai/provider.js';
import { prepareModelMessages } from './ai/messages.js';
import { captureUsage } from './ai/usage-capture.js';
import {
  describeFallbackReason,
  isOutputChunk,
  isRetryableProviderError,
} from './ai/fallback.js';
import { renderProjectContext, resolveActiveProjectId } from './ai/project-context.js';
import { createLoadSkillTool, skillPrompt } from './ai/skills.js';
import { resolveVisionModel, selectVisionModel } from './ai/vision-provider.js';
import { createStallGuard } from './ai/loop-guards.js';
import { withBoundedToolOutput } from './ai/tool-output-guard.js';
import { CORE_AGENT_GUIDE, coreAgentTools } from './tools/core.js';
import { coreToolPolicies } from './tools/policies/core.js';
import { VECTOR_GRAPHIC_GUIDE } from './ai/vector-graphic-agent.js';
import { PROJECT_BRIEF_GUIDE } from './ai/project-brief-agent.js';
import { mcpManager } from './ai/mcp/manager.js';
import { resolveHtmlPath } from './util.js';

export function createDesktopMotionHost(): MotionHost {
  return {
    ipcMain,
    getPath: (name) => app.getPath(name as Parameters<typeof app.getPath>[0]),
    getAppPath: () => app.getAppPath(),
    isPackaged: () => app.isPackaged,
    resourcesPath: process.resourcesPath,
    showOpenDialog: (window, options) =>
      window
        ? dialog.showOpenDialog(window as BrowserWindow, options as any)
        : dialog.showOpenDialog(options as any),
    showSaveDialog: (window, options) =>
      window
        ? dialog.showSaveDialog(window as BrowserWindow, options as any)
        : dialog.showSaveDialog(options as any),
    showItemInFolder: (target) => shell.showItemInFolder(target),
    showMessageBox: (window, options) =>
      dialog.showMessageBox(window as BrowserWindow, options as any),
    trashItem: (target) => shell.trashItem(target),
    openPath: (target) => shell.openPath(target),
    createNativeImageFromPath: (target) =>
      nativeImage.createFromPath(target) as ReturnType<
        MotionHost['createNativeImageFromPath']
      >,
    createRenderWindow: (options) => new BrowserWindow(options as any) as any,
    getPreloadPath: () => path.join(__dirname, '../preload/preload.js'),
    resolveHtmlPath,
    getDb: () => getDb() as unknown as ReturnType<MotionHost['getDb']>,
    getSettings: () => getSettings() as ReturnType<MotionHost['getSettings']>,
    resolveModel: (providerId, modelId) =>
      resolveModel(providerId, modelId) as ReturnType<MotionHost['resolveModel']>,
    resolveModelChain: () =>
      resolveModelChain() as ReturnType<MotionHost['resolveModelChain']>,
    prepareModelMessages,
    captureUsage: (db, input) => captureUsage(db as any, input as any),
    renderProjectContext,
    resolveActiveProjectId,
    isRetryableProviderError,
    describeFallbackReason,
    isOutputChunk,
    createLoadSkillTool: (copilot) => createLoadSkillTool(copilot as any),
    skillPrompt: (copilot) => skillPrompt(copilot as any),
    resolveVisionModel: (providerId, modelId) =>
      resolveVisionModel(providerId, modelId) as ReturnType<
        MotionHost['resolveVisionModel']
      >,
    selectVisionModel: (task) => selectVisionModel(task as any) as any,
    createStallGuard,
    withBoundedToolOutput: ((tools: unknown) =>
      withBoundedToolOutput(tools as any)) as MotionHost['withBoundedToolOutput'],
    coreAgentTools: coreAgentTools as MotionHost['coreAgentTools'],
    CORE_AGENT_GUIDE,
    VECTOR_GRAPHIC_GUIDE,
    PROJECT_BRIEF_GUIDE,
    coreToolPolicies,
    mcpManager: {
      loadToolsForEnabledServers: async () => {
        const loaded = await mcpManager.loadToolsForEnabledServers();
        return {
          tools: loaded.tools,
          summaries: loaded.summaries ?? [],
          activeCount: loaded.activeCount,
        };
      },
      executeTool: (server, tool, args) =>
        mcpManager.executeTool(server, tool, args as Record<string, unknown>),
    },
  };
}

export function ensureMotionHost(): void {
  if (isMotionHostBound()) return;
  bindMotionHost(createDesktopMotionHost());
}
