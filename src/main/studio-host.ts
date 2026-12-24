/**
 * main/studio-host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Binds Electron, SQLite, settings, projects, TTS, Motion/Trace, Builder
 * preview, and shared agent tools into `@qeda/system-studio`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Notification,
  powerSaveBlocker,
  screen,
  shell,
} from 'electron';
import {
  bindStudioHost,
  isStudioHostBound,
  type StudioHost,
} from '@qeda/system-studio/host';
import { createApprovalPolicy } from '@qeda/agent-core';
import { PlanManager } from '@qeda/agent-core';
import { createPlanTools } from '@qeda/agent-core';
import { getDb } from './db/client.js';
import { getSettings } from './ai/settings.js';
import { resolveModel, resolveModelChain } from './ai/provider.js';
import { getTtsAsset } from './tts/store.js';
import { getTtsAssetPath } from './tts/engine.js';
import { captureUsage } from './ai/usage-capture.js';
import { prepareModelMessages } from './ai/messages.js';
import {
  describeFallbackReason,
  isOutputChunk,
  isRetryableProviderError,
} from './ai/fallback.js';
import { studioToolPolicies } from '../../systems/studio/src/main/tools/policies/studio.js';

function lazy<T>(loader: () => T): T {
  return loader();
}

export function createDesktopStudioHost(): StudioHost {
  return {
    ipcMain,
    getUserDataPath: () => app.getPath('userData'),
    getDownloadsPath: () => app.getPath('downloads'),
    getAppPath: () => app.getAppPath(),
    getDesktopSources: async (opts) => desktopCapturer.getSources(opts),
    showSaveDialog: (window, options) =>
      dialog.showSaveDialog(window as BrowserWindow, options as any),
    showOpenDialog: (window, options) =>
      dialog.showOpenDialog(window as BrowserWindow, options as any),
    showItemInFolder: (target) => shell.showItemInFolder(target),
    getCursorScreenPoint: () => screen.getCursorScreenPoint(),
    getPrimaryDisplay: () => screen.getPrimaryDisplay(),
    startPowerSaveBlocker: () =>
      powerSaveBlocker.start('prevent-app-suspension'),
    stopPowerSaveBlocker: (id) => powerSaveBlocker.stop(id),
    isPowerSaveBlockerStarted: (id) => powerSaveBlocker.isStarted(id),
    notifySignIn: () => {
      if (!Notification.isSupported()) return;
      const notification = new Notification({
        title: 'Sign in to continue',
        body: 'Finish signing in in the browser, then return to Studio to confirm.',
      });
      notification.show();
    },
    getAllWindows: () => BrowserWindow.getAllWindows(),
    getDb: () => getDb() as unknown as ReturnType<StudioHost['getDb']>,
    getSettings: () => getSettings() as ReturnType<StudioHost['getSettings']>,
    getProject: (id) => {
      const { getProject } = require('./db/projects.js') as typeof import('./db/projects.js');
      return getProject(id);
    },
    resolveModel,
    resolveModelChain: () =>
      resolveModelChain() as ReturnType<StudioHost['resolveModelChain']>,
    getTtsAsset: (id) =>
      getTtsAsset(id) as ReturnType<StudioHost['getTtsAsset']>,
    getTtsAssetPath: (id) => getTtsAssetPath(id),
    captureUsage: (db, input) =>
      captureUsage(db as any, input as any) as ReturnType<
        StudioHost['captureUsage']
      >,
    prepareModelMessages,
    renderProjectContext: (...args) =>
      lazy(() => require('./ai/project-context.js')).renderProjectContext(...args),
    resolveActiveProjectId: (scoped) =>
      lazy(() => require('./ai/project-context.js')).resolveActiveProjectId(scoped),
    isRetryableProviderError,
    describeFallbackReason,
    isOutputChunk,
    createPlanTools: (planManager) => createPlanTools(planManager as PlanManager),
    createPlanManager: () =>
      new PlanManager() as ReturnType<StudioHost['createPlanManager']>,
    get computerUseTools() {
      return lazy(() => require('./tools/computer-use.js')).computerUseTools;
    },
    get browserUseTools() {
      return lazy(() => require('./tools/browser-use.js')).browserUseTools;
    },
    createVectorGraphicSubagentTool: (opts) =>
      lazy(() => require('./ai/vector-graphic-agent.js')).createVectorGraphicSubagentTool(opts as any),
    get VECTOR_GRAPHIC_GUIDE() {
      return lazy(() => require('./ai/vector-graphic-agent.js')).VECTOR_GRAPHIC_GUIDE;
    },
    createProjectBriefSubagentTool: (opts) =>
      lazy(() => require('./ai/project-brief-agent.js')).createProjectBriefSubagentTool(opts as any),
    get PROJECT_BRIEF_GUIDE() {
      return lazy(() => require('./ai/project-brief-agent.js')).PROJECT_BRIEF_GUIDE;
    },
    createLoadSkillTool: (copilot) =>
      lazy(() => require('./ai/skills.js')).createLoadSkillTool(copilot as any),
    skillPrompt: (copilot) =>
      lazy(() => require('./ai/skills.js')).skillPrompt(copilot as any),
    get getStudioCapability() {
      return lazy(() => require('./tools/capability-simple-tools.js')).getStudioCapability;
    },
    studioCopilotApprovalPolicy: createApprovalPolicy(studioToolPolicies),
    get filesystemTools() {
      return lazy(() => require('./tools/filesystem.js')).filesystemTools;
    },
    isComputerUseEnabled: () =>
      lazy(() => require('./computer-use.js')).isComputerUseEnabled(),
    pinCaptureWindow: (...args) =>
      lazy(() => require('./capture-targets.js')).pinCaptureWindow(...args),
    resolveCaptureRequest: (...args) =>
      lazy(() => require('./capture-targets.js')).resolveCaptureRequest(...args),
    resolveNativeWindowRect: (...args) =>
      lazy(() => require('./capture-targets.js')).resolveNativeWindowRect(...args),
    toCaptureGeometry: (...args) =>
      lazy(() => require('./capture-targets.js')).toCaptureGeometry(...args),
    listCodeProjects: (projectId) => {
      const { listCodeProjects } =
        require('./db/code-projects.js') as typeof import('./db/code-projects.js');
      return listCodeProjects(projectId).map((project) => ({
        id: project.id,
        name: project.name,
        directory: (project as any).directory ?? (project as any).path ?? '',
      }));
    },
    createPreviewController: () => {
      const { ensureBuilderHost } =
        require('./builder-host.js') as typeof import('./builder-host.js');
      ensureBuilderHost();
      const { BuilderPreview } =
        require('./builder/preview.js') as typeof import('./builder/preview.js');
      return new BuilderPreview();
    },
    openBrowser: (url, options) =>
      lazy(() => require('./browser-use.js')).openBrowser(url, options) as any,
    focusBrowser: (browserId) =>
      lazy(() => require('./browser-use.js')).focusBrowser(browserId),
    getTraceProjectStore: () =>
      lazy(() => require('./trace/service.js')).getTraceProjectStore(),
    getMotionProjectStore: () =>
      lazy(() => require('./motion/service.js')).getMotionProjectStore(),
    createTraceTools: (opts) =>
      lazy(() => require('./tools/trace.js')).createTraceTools(opts),
    createMotionTools: (opts) =>
      lazy(() => require('./tools/motion.js')).createMotionTools(opts),
    createBlankMotionDocument: (opts) =>
      lazy(() => require('../lib/motion/defaults.js')).createBlankMotionDocument(opts),
    applyMotionCommand: (...args) =>
      lazy(() => require('../lib/motion/plan.js')).applyMotionCommand(...args),
    mintMotionApprovalToken: (...args) =>
      lazy(() => require('../lib/motion/plan.js')).mintMotionApprovalToken(...args),
    diffMotionDocuments: ((a: unknown, b: unknown) =>
      lazy(() => require('../lib/motion/diff.js')).diffMotionDocuments(a as any, b as any)) as StudioHost['diffMotionDocuments'],
    bundleTraceProjectMedia: ((project: unknown, path: string) =>
      lazy(() => require('./trace/showcase-package.js')).bundleTraceProjectMedia(project as any, path)) as StudioHost['bundleTraceProjectMedia'],
    packageMotionProjectForShowcase: (...args) =>
      lazy(() => require('./motion/showcase-package.js')).packageMotionProjectForShowcase(...args),
  };
}

export function ensureStudioHost(): void {
  if (isStudioHostBound()) return;
  bindStudioHost(createDesktopStudioHost());
}
