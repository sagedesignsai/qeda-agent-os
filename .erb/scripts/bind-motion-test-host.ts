/**
 * Jest setup: bind Motion host adapters used by Motion/Model Builder tests.
 */

import { bindMotionHost } from '../../systems/motion/src/main/host';
import { bindMotionRendererHost } from '../../systems/motion/src/renderer/host';
import { MessageList } from '../../src/components/chat/MessageList';

function electronModule() {
  return require('electron');
}

if (typeof window !== 'undefined') {
  bindMotionRendererHost({ MessageList });
}

bindMotionHost({
  ipcMain: {
    handle: (channel, listener) => electronModule().ipcMain?.handle?.(channel, listener),
  },
  getPath: (name) => electronModule().app?.getPath?.(name) ?? `/tmp/docugent-test/${name}`,
  getAppPath: () => electronModule().app?.getAppPath?.() ?? process.cwd(),
  isPackaged: () => Boolean(electronModule().app?.isPackaged),
  resourcesPath: process.cwd(),
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showSaveDialog: async () => ({ canceled: true }),
  showItemInFolder: () => undefined,
  showMessageBox: async () => ({ response: 0 }),
  trashItem: async () => undefined,
  openPath: async () => '',
  createNativeImageFromPath: () => ({
    isEmpty: () => true,
    getSize: () => ({ width: 0, height: 0 }),
    resize: () => ({
      isEmpty: () => true,
      getSize: () => ({ width: 0, height: 0 }),
      resize: () => ({}) as any,
      toPNG: () => Buffer.alloc(0),
      toDataURL: () => '',
    }),
    toPNG: () => Buffer.alloc(0),
    toDataURL: () => '',
  }),
  createRenderWindow: () =>
    ({
      isDestroyed: () => false,
      webContents: { send: () => undefined },
    }) as any,
  getPreloadPath: () => '/tmp/preload.js',
  resolveHtmlPath: (name) => `file:///tmp/${name}`,
  getDb: () => {
    const { getDb } = require('../../src/main/db/client');
    return getDb();
  },
  getSettings: () => ({
    activeProvider: 'openai',
    activeModel: 'gpt-4o',
  }),
  resolveModel: () => ({}) as any,
  resolveModelChain: async () => [],
  prepareModelMessages: async (messages: unknown) => messages,
  captureUsage: () => undefined,
  renderProjectContext: () => '',
  resolveActiveProjectId: () => null,
  isRetryableProviderError: () => false,
  describeFallbackReason: () => '',
  isOutputChunk: () => false,
  createLoadSkillTool: () => ({}) as any,
  skillPrompt: () => '',
  resolveVisionModel: () => ({}) as any,
  selectVisionModel: async () => ({ providerId: 'openai', modelId: 'gpt-4o' }),
  createStallGuard: () => () => false,
  withBoundedToolOutput: (tools) => tools,
  coreAgentTools: require('../../src/main/tools/core').coreAgentTools,
  CORE_AGENT_GUIDE: require('../../src/main/tools/core').CORE_AGENT_GUIDE,
  VECTOR_GRAPHIC_GUIDE: require('../../src/main/ai/vector-graphic-agent').VECTOR_GRAPHIC_GUIDE,
  PROJECT_BRIEF_GUIDE: require('../../src/main/ai/project-brief-agent').PROJECT_BRIEF_GUIDE,
  coreToolPolicies: require('../../src/main/tools/policies/core').coreToolPolicies,
  mcpManager: {
    loadToolsForEnabledServers: async () => ({ tools: {}, summaries: [] }),
    executeTool: async () => ({}),
  },
});
