/**
 * @qeda/ipc-contracts
 *
 * Unified IPC channel map, domain types, allowlist, and channel helpers.
 */

export * from './shared.js';
export { IPC_CHANNEL_ALLOWLIST, isAllowedIpcChannel } from './allowlist.js';
export type { IpcInvokeChannel, IpcEventChannel } from './allowlist.js';

import type { MotionChannels } from './domains/motion.js';
import type { NovaTrace2dVectorMotionChannels } from './domains/nova-trace-2d-vector-motion.js';
import type { TraceVideoExportHiddenRenderWindowChannels } from './domains/trace-video-export-hidden-render-window.js';
import type { McpServerManagementChannels } from './domains/mcp-server-management.js';
import type { OllamaLocalModelsChannels } from './domains/ollama-local-models.js';
import type { SerperResourceSearchDownloadChannels } from './domains/serper-resource-search-download.js';
import type { WorkspaceChannels } from './domains/workspace.js';
import type { ResearchChannels } from './domains/research.js';
import type { AgentChatStreamingViaIpcEventEmitterChannels } from './domains/agent-chat-streaming-via-ipc-event-emitter.js';
import type { AgenticTerminalChannels } from './domains/agentic-terminal.js';
import type { ProjectsTheProductivitySpineChannels } from './domains/projects-the-productivity-spine.js';
import type { ProjectFileBrowserChannels } from './domains/project-file-browser.js';
import type { AdhdTaskManagerChannels } from './domains/adhd-task-manager.js';
import type { FocusSystemBreakdownStepsChannels } from './domains/focus-system-breakdown-steps.js';
import type { FocusSystemTimeBlockingChannels } from './domains/focus-system-time-blocking.js';
import type { FocusSystemSessionsStatsChannels } from './domains/focus-system-sessions-stats.js';
import type { GamificationDopamineSystemChannels } from './domains/gamification-dopamine-system.js';
import type { NativeRemindersOsNotificationsChannels } from './domains/native-reminders-os-notifications.js';
import type { AiFocusCopilotChannels } from './domains/ai-focus-copilot.js';
import type { FocusCopilotAgentChatStreamingViaIpcEventsChannels } from './domains/focus-copilot-agent-chat-streaming-via-ipc-events.js';
import type { RawPtyShellShellModeShellIntegrationChannels } from './domains/raw-pty-shell-shell-mode-shell-integration.js';
import type { DocumentStudioReactPdfDocumentComposerChannels } from './domains/document-studio-react-pdf-document-composer.js';
import type { StudioShowcaseVideoGeneratorRecorderChannels } from './domains/studio-showcase-video-generator-recorder.js';
import type { ComputerUseScreenCaptureInputChannels } from './domains/computer-use-screen-capture-input.js';
import type { StudioCopilotAutonomousVideoDirectorAgentChannels } from './domains/studio-copilot-autonomous-video-director-agent.js';
import type { TraceCopilotAiNovatraceCompositionAgentChannels } from './domains/trace-copilot-ai-novatrace-composition-agent.js';
import type { MotionCopilotAiMotionSceneDirectorAgentChannels } from './domains/motion-copilot-ai-motion-scene-director-agent.js';
import type { ModelBuilderAi3dModelBuilderAgentChannels } from './domains/model-builder-ai-3d-model-builder-agent.js';
import type { ModelBuilderLiveBlenderSessionArchitectModeChannels } from './domains/model-builder-live-blender-session-architect-mode.js';
import type { DocumentDrafterProfessionalDocumentDraftingAgentChannels } from './domains/document-drafter-professional-document-drafting-agent.js';
import type { PresenceChannels } from './domains/presence.js';
import type { EmbeddedPresenceBrowserWebcontentsviewTabsChannels } from './domains/embedded-presence-browser-webcontentsview-tabs.js';
import type { MusicChannels } from './domains/music.js';
import type { MusicCopilotDjAgentChannels } from './domains/music-copilot-dj-agent.js';
import type { TextToSpeechChannels } from './domains/text-to-speech.js';
import type { NativeShellIntegrationChannels } from './domains/native-shell-integration.js';
import type { AssetReferencesProjectFileImportsContextForAnySurfaceChannels } from './domains/asset-references-project-file-imports-context-for-any-surface.js';
import type { AutonomousOperatorChannels } from './domains/autonomous-operator.js';

export interface IpcChannels extends MotionChannels, NovaTrace2dVectorMotionChannels, TraceVideoExportHiddenRenderWindowChannels, McpServerManagementChannels, OllamaLocalModelsChannels, SerperResourceSearchDownloadChannels, WorkspaceChannels, ResearchChannels, AgentChatStreamingViaIpcEventEmitterChannels, AgenticTerminalChannels, ProjectsTheProductivitySpineChannels, ProjectFileBrowserChannels, AdhdTaskManagerChannels, FocusSystemBreakdownStepsChannels, FocusSystemTimeBlockingChannels, FocusSystemSessionsStatsChannels, GamificationDopamineSystemChannels, NativeRemindersOsNotificationsChannels, AiFocusCopilotChannels, FocusCopilotAgentChatStreamingViaIpcEventsChannels, RawPtyShellShellModeShellIntegrationChannels, DocumentStudioReactPdfDocumentComposerChannels, StudioShowcaseVideoGeneratorRecorderChannels, ComputerUseScreenCaptureInputChannels, StudioCopilotAutonomousVideoDirectorAgentChannels, TraceCopilotAiNovatraceCompositionAgentChannels, MotionCopilotAiMotionSceneDirectorAgentChannels, ModelBuilderAi3dModelBuilderAgentChannels, ModelBuilderLiveBlenderSessionArchitectModeChannels, DocumentDrafterProfessionalDocumentDraftingAgentChannels, PresenceChannels, EmbeddedPresenceBrowserWebcontentsviewTabsChannels, MusicChannels, MusicCopilotDjAgentChannels, TextToSpeechChannels, NativeShellIntegrationChannels, AssetReferencesProjectFileImportsContextForAnySurfaceChannels, AutonomousOperatorChannels {}

export type ChannelName = keyof IpcChannels;

export * from './agent-plan.js';
export * from './acp-types.js';
export * from './localhost-urls.js';
export * from './code-project.js';
export * from './opencode.js';
export * from './builder/activity.js';
export * from './builder/engine.js';
export * from './builder/interactions.js';
export * from './builder/preview.js';
export * from './builder/session.js';
export * from './builder/types.js';
export * from './builder/workspace.js';
export * from './builder/modes.js';
export * from './builder/live.js';
export * from './builder/references.js';

export * from './studio/types.js';
export * from './studio/styling.js';
export * from './studio/media.js';
export * from './studio/packs.js';
export * from './studio/procedural-audio.js';
export * from './studio/showcase-presets.js';
export * from './studio/manifest.js';
export * from './motion/types.js';
export * from './motion/transitions.js';
export * from './motion/sequence.js';
export * from './motion/showcase-program.js';
export * from './motion/worldbuilder-types.js';
export * from './motion/ipc-types.js';
export * from './trace/types.js';
export * from './trace/filters/types.js';
export * from './tts/types.js';
export * from './session.js';
