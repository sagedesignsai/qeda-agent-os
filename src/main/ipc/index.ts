/**
 * ipc/index.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The IPC composition root: the single place that knows every handler module
 * exists. `main.ts` calls `registerIpcHandlers` and nothing else.
 *
 * WHY THIS SHAPE
 * ──────────────
 * The channel contract itself stays whole in `ipc/channels.ts`. A contract
 * should be one readable file — and 36 renderer files already import it for
 * domain types, not just channel names, so splitting it would buy indirection
 * and cost churn everywhere. What gets split is the *implementation*, which is
 * what actually grew unwieldy.
 *
 * Each module owns one user-facing concern and exposes a single
 * `register<Domain>Handlers` function. A module that needs to broadcast to the
 * window takes it as a parameter; one that does not, takes nothing. That keeps
 * the dependency visible in the signature instead of hiding it in a module-level
 * global.
 *
 * The old file was one 1,300-line `registerIpcHandlers` with 18
 * comment-delimited sections. Those sections were split by *technical* axis, so
 * one feature was scattered across several (four "Focus system" sections, two
 * copilot sections). The modules below are grouped by *feature* instead — 18
 * sections became 10 modules.
 *
 * | Module          | Channels | Concern                                    |
 * | --------------- | -------- | ------------------------------------------ |
 * | sessions.ts     | 7        | Chat sessions and message persistence      |
 * | settings.ts     | 5 + 1 ev | Provider/model, fallback, encrypted keys   |
 * | tools.ts        | 2        | Tool listing + approval-gated execution    |
 * | workspace.ts    | 14       | Notebooks, pages, block editor             |
 * | research.ts     | 2        | Deep-research traces                       |
 * | agent-chat.ts   | 1 + 4 ev | The streaming chat turn                    |
 * | terminal.ts     | 17 + 7 ev| Agentic terminal: goals, blocks, approvals |
 * | projects.ts     | 7 + 1 ev | The productivity spine                     |
 * | tasks.ts        | 18       | Focus manager: tasks, steps, blocks, stats |
 * | copilot.ts      | 4 + 5 ev | Focus copilot, both of its forms           |
 * | document-drafter.ts | 1 + 4 ev | The document drafting agent           |
 *
 * The PTY handlers are NOT here: they live in `pty/manager.ts` next to the
 * `PtyManager` class they expose, and `main.ts` registers them separately. That
 * split predates this refactor and was left alone deliberately — folding them in
 * would mix a stateful process manager into a bag of request handlers.
 *
 * KNOWN GAP: `ipcMain.handle` is not typed against `IpcChannels`, so a
 * misspelled channel name still compiles and silently never fires. Wiring the
 * handlers through a typed `handle<C extends ChannelName>()` helper is the
 * intended follow-up; it is deliberately not bundled with this move so that any
 * type errors it surfaces can be triaged on their own.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { BrowserWindow } from 'electron';

import { registerSessionsHandlers } from './handlers/sessions';
import { registerSettingsHandlers } from './handlers/settings';
import { registerSkillsHandlers } from './handlers/skills';
import { registerToolsHandlers } from './handlers/tools';
import { registerWorkspaceHandlers } from './handlers/workspace';
import { registerResearchHandlers } from './handlers/research';
import { registerAgentChatHandlers } from './handlers/agent-chat';
import { registerTerminalHandlers } from './handlers/terminal';
import { registerTerminalAcpHandlers } from './handlers/terminal-acp';
import { registerProjectsHandlers } from './handlers/projects';
import { registerProjectFilesHandlers } from './handlers/project-files';
import { registerTasksHandlers } from './handlers/tasks';
import { registerCopilotHandlers } from './handlers/copilot';
import { registerGamificationHandlers } from './handlers/gamification';
import { registerNotificationsHandlers } from './handlers/notifications';
import { registerDocumentsHandlers } from './handlers/documents';
import { registerStudioHandlers } from './handlers/studio';
import { registerStudioCompositionHandlers } from './handlers/studio-compositions';
import { registerStudioPrimitivePackHandlers } from './handlers/studio-primitive-packs';
import { registerStudioProceduralScoreHandlers } from './handlers/studio-procedural-score';
import { registerComputerUseHandlers } from './handlers/computer-use';
import { registerStudioCopilotHandlers } from './handlers/studio-copilot';
import { registerStudioVoiceoverCopilotHandlers } from './handlers/studio-voiceover-copilot';
import { registerDocumentDrafterHandlers } from './handlers/document-drafter';
import { registerSerperHandlers } from './handlers/serper';
import { registerBuilderHandlers } from './handlers/builder';
import { registerOpencodeSetupHandlers } from './handlers/opencode-setup';
import { ensureBuilderHost } from '../builder-host';
import { ensureStudioHost } from '../studio-host';
import { ensureMotionHost } from '../motion-host';
import { registerPresenceHandlers } from './handlers/presence';
import { registerMotionProjectsHandlers } from './handlers/motion-projects';
import { registerMotionExportHandlers } from './handlers/motion-export';
import { registerMotionCopilotHandlers } from './handlers/motion-copilot';
import { registerMotionWorldbuilderHandlers } from './handlers/motion-worldbuilder';
import { registerTraceHandlers } from './handlers/trace';
import { registerTraceExportHandlers } from './handlers/trace-export';
import { registerSponsorCardHandlers } from './handlers/sponsor-card';
import { registerLowerThirdHandlers } from './handlers/lower-third';
import { registerModelBuilderHandlers } from './handlers/model-builder';
import { registerBuilderLiveHandlers } from './handlers/builder-live';
import { registerBuilderReferenceHandlers } from './handlers/builder-references';
import { registerMusicHandlers } from './handlers/music';
import { registerTtsHandlers } from './handlers/tts';
import { registerMusicCopilotHandlers } from './handlers/music-copilot';
import { registerTraceCopilotHandlers } from './handlers/trace-copilot';
import { registerTraceSvgAnimationHandlers } from './handlers/trace-svg-animation';
import { registerTraceSurfaceGenerationHandlers } from './handlers/trace-surface-generation';
import { registerThemeHandlers } from './handlers/theme';
import { registerAssetReferenceHandlers } from './handlers/asset-references';
import { registerOllamaHandlers } from './handlers/ollama';
import { registerAutonomousOperatorHandlers } from './handlers/autonomous-operator';
import { registerUsageDashboardHandlers } from './handlers/usage-dashboard';
import { registerContextDiagnosticsHandlers } from './handlers/context-diagnostics';

/**
 * Register every request/response handler.
 *
 * Order is irrelevant to correctness — Electron dispatches by channel name, not
 * by registration order — but it is kept in the same sequence the handlers
 * appeared in the original file so a future bisect reads sensibly.
 */
export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  ensureBuilderHost();
  ensureStudioHost();
  ensureMotionHost();
  registerSessionsHandlers({ mainWindow });
  registerSettingsHandlers({ mainWindow });
  registerSkillsHandlers();
  registerToolsHandlers({ mainWindow });
  registerWorkspaceHandlers({ mainWindow });
  registerResearchHandlers({ mainWindow });
  registerAgentChatHandlers({ mainWindow });
  registerTerminalHandlers({ mainWindow });
  registerTerminalAcpHandlers({ mainWindow });
  registerProjectsHandlers({ mainWindow });
  registerProjectFilesHandlers({ mainWindow });
  registerTasksHandlers({ mainWindow });
  registerCopilotHandlers({ mainWindow });
  registerGamificationHandlers({ mainWindow });
  registerNotificationsHandlers({ mainWindow });
  registerDocumentsHandlers({ mainWindow });
  registerStudioHandlers({ mainWindow });
  registerStudioCompositionHandlers({ mainWindow });
  registerStudioPrimitivePackHandlers({ mainWindow });
  registerStudioProceduralScoreHandlers({ mainWindow });
  registerComputerUseHandlers({ mainWindow });
  registerStudioCopilotHandlers({ mainWindow });
  registerStudioVoiceoverCopilotHandlers({ mainWindow });
  registerDocumentDrafterHandlers({ mainWindow });
  registerSerperHandlers({ mainWindow });
  registerBuilderHandlers({ mainWindow });
  registerOpencodeSetupHandlers();
  registerPresenceHandlers({ mainWindow });
  registerMotionProjectsHandlers({ mainWindow });
  registerMotionExportHandlers({ mainWindow });
  registerMotionCopilotHandlers({ mainWindow });
  registerMotionWorldbuilderHandlers({ mainWindow });
  registerTraceHandlers({ mainWindow });
  registerTraceExportHandlers({ mainWindow });
  registerSponsorCardHandlers();
  registerLowerThirdHandlers();
  registerModelBuilderHandlers({ mainWindow });
  registerBuilderLiveHandlers();
  registerBuilderReferenceHandlers();
  registerMusicHandlers({ mainWindow });
  registerTtsHandlers({ mainWindow });
  registerMusicCopilotHandlers({ mainWindow });
  registerTraceCopilotHandlers({ mainWindow });
  registerTraceSvgAnimationHandlers({ mainWindow });
  registerTraceSurfaceGenerationHandlers({ mainWindow });
  registerThemeHandlers();
  registerAssetReferenceHandlers({ mainWindow });
  registerOllamaHandlers();
  registerAutonomousOperatorHandlers({ mainWindow });
  registerUsageDashboardHandlers();
  registerContextDiagnosticsHandlers();
}
