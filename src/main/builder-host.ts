/**
 * main/builder-host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Binds Electron, SQLite, settings, projects, RAG, MCP, and model resolution
 * into `@qeda/system-builder`. The system package never imports those modules.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { app, ipcMain, shell } from 'electron';
import {
  bindBuilderHost,
  isBuilderHostBound,
  type BuilderHost,
} from '@qeda/system-builder/host';
import { getDb } from './db/client.js';
import { getSettings } from './ai/settings.js';
import { listProjects, getProject } from './db/projects.js';
import { indexCodeProjectFiles } from './tools/rag.js';
import { resolveModel } from './ai/provider.js';
import { mcpManager } from './ai/mcp/manager.js';
import { resolveServiceKey } from './services/keys.js';

export function createDesktopBuilderHost(): BuilderHost {
  return {
    ipcMain,
    getUserDataPath: () => app.getPath('userData'),
    getAppPath: () => app.getAppPath(),
    isPackaged: () => app.isPackaged,
    resourcesPath: process.resourcesPath,
    openExternal: (url) => shell.openExternal(url),
    showItemInFolder: (target) => shell.showItemInFolder(target),
    getDb: () => getDb() as unknown as ReturnType<BuilderHost['getDb']>,
    getSettings: () => getSettings(),
    listProjects: () => listProjects(),
    getProject: (id) => getProject(id),
    indexCodeProjectFiles,
    resolveModel,
    loadMcpTools: async () => {
      const loaded = await mcpManager.loadToolsForEnabledServers();
      return { tools: loaded.tools, activeCount: loaded.activeCount };
    },
    resolveServiceKey: (id) => resolveServiceKey(id) || undefined,
  };
}

/** Idempotent bind used by IPC registration and DB shims/tests. */
export function ensureBuilderHost(): void {
  if (isBuilderHostBound()) return;
  bindBuilderHost(createDesktopBuilderHost());
}
