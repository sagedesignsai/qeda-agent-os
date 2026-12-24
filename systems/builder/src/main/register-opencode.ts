/**
 * ipc/handlers/opencode-setup.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Main-process bridge for OpenCode installation detection and plugin
 * registration. Thin wrappers over main/opencode/*.
 *
 * Registration snapshots Qeda's step budget and enabled MCP servers next to the
 * per-session bridge config, so the plugin can configure its agent and mirror
 * Qeda's MCP servers when OpenCode loads it.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { getBuilderHost } from './host.js';
import path from 'node:path';
import { detectOpenCode } from './opencode/detection';
import {
  registerPlugin,
  unregisterPlugin,
  readRegisteredPlugins,
} from './opencode/registration';
import { buildOpenCodeRuntimeConfig } from './opencode/runtime-config';

export function registerOpencodeSetupHandlers(): void {
  getBuilderHost().ipcMain.handle('opencode:detect', async () => detectOpenCode());
  getBuilderHost().ipcMain.handle('opencode:open-install-page', async () => {
    await getBuilderHost().openExternal('https://opencode.ai/download');
  });

  getBuilderHost().ipcMain.handle('opencode:register-plugin', async (_event, req) => {
    const sourcePath = getBuilderHost().isPackaged()
      ? path.join(getBuilderHost().resourcesPath, 'opencode-plugins', 'qeda-builder')
      : path.join(getBuilderHost().getAppPath(), 'plugins', 'qeda-builder', 'dist');
    const configDirectory = path.join(getBuilderHost().getUserDataPath(), 'opencode');
    const bridgeConfigPath = path.join(configDirectory, 'bridge.json');
    const runtimeConfigPath = path.join(configDirectory, 'runtime.json');
    const settings = getBuilderHost().getSettings();
    const runtimeConfig = buildOpenCodeRuntimeConfig({
      maxSteps: settings.builderMaxSteps,
      mcpServers: settings.mcpServers,
    });

    return registerPlugin({
      mode: req.mode,
      resourcePath: sourcePath,
      bridgeConfigPath,
      runtimeConfigPath,
      runtimeConfig,
    });
  });

  getBuilderHost().ipcMain.handle('opencode:unregister-plugin', async (_event, req) => {
    return unregisterPlugin(req.entry);
  });

  getBuilderHost().ipcMain.handle('opencode:registered-plugins', async () =>
    readRegisteredPlugins(),
  );
}
