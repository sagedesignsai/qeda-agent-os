/** Domain IPC channels: focus-copilot-agent-chat-streaming-via-ipc-events */
import type { UIMessage } from 'ai';
import type { ContextDiagnosticsData } from '../../../../src/types/token-usage.js';
import type { Session } from '../../../../src/main/db/sessions.js';
import type { AppSettings } from '../../../../src/main/ai/settings.js';
import type { ChatGPTSignInOptions, ChatGPTStatus } from '../../../../src/main/ai/chatgpt-account.js';
import type { MotionDocument } from '../../../../src/lib/motion/types.js';
import type { SkillCopilot, SkillPackage, SkillSummary } from '../../../../src/main/ai/skills.js';
import type { BuilderModeId } from '../../../../src/lib/builder/modes.js';
import type { AcpAgentAvailability } from '../../../../src/lib/acp/types.js';
import type { BuilderReference } from '../../../../src/lib/builder/references.js';
import type {
  BuilderLivePickResult,
  BuilderLiveSnapshot,
  BuilderLiveStatus,
  BuilderLiveViewport,
} from '../../../../src/lib/builder/live.js';
import type { TraceProject } from '../../../../src/lib/trace/types.js';
import type {
  InstalledPrimitivePack,
  PrimitivePackInstallOutcome,
  PrimitivePackSummary,
} from '../../../../src/lib/studio/primitives/packs.js';
import type {
  MusicMood,
  SfxKind,
} from '../../../../src/lib/studio/audio/procedural/synth.js';
import type {
  SvgAnimationRequest,
  TraceAnimationPlan,
} from '../../../../src/lib/trace/animation-plan.js';
import type {
  SurfaceGenerationProposal,
  SurfaceGenerationRequest,
} from '../../../../src/lib/trace/addons/surfaces/generation.js';
import type { TraceSurfaceSummary } from '../../../../src/main/trace/trace-surface-store.js';
import type { TraceExportSettings } from '../../../../src/lib/trace/export/presets.js';
import type {
  TraceRenderJobPayload,
  TraceRenderProgress,
} from '../../../../src/lib/trace/export/protocol.js';
import type {
  TraceOpenResult,
  TraceProjectSummary,
} from '../../../../src/main/trace/trace-project-store.js';
import type { MotionAsset } from '../../../../src/lib/motion/types.js';
import type {
  MotionAssetCommit,
  MotionImportError,
  MotionStagedAsset,
} from '../../../../src/main/motion/asset-store.js';
import type {
  MotionBackupSummary,
  MotionOpenResult,
  MotionProjectSummary,
} from '../../../../src/main/motion/project-store.js';
import type {
  WorldbuilderBuildInput,
  WorldbuilderBuildOutput,
  WorldbuilderPreviewOutput,
} from '../../../../src/main/motion/worldbuilder/service.js';
import type { GeoBBox } from '../../../../src/lib/motion/worldbuilder/types.js';
import type { MotionLocalModelEntry } from '../../../../src/main/motion/local-models.js';
import type {
  MotionRemoteAssetHit,
  MotionRemoteAssetKind,
  MotionRemoteImportResult,
  MotionRemoteProgress,
  MotionRemoteProvenance,
  MotionRemoteProviderId,
  MotionRemoteVariant,
} from '../../../../src/main/motion/remote-assets.js';
import type {
  Notebook,
  Page,
  PageVersion,
  SearchHit,
  RecentPage,
} from '../../../../src/main/db/workspace.js';
import type { Block } from '../../../../src/lib/markdown-blocks.js';
import type {
  ResearchRun,
  ResearchSourceWithEvidence,
} from '../../../../src/main/db/research.js';
import type { ServiceStatus } from '../../../../src/main/services/keys.js';
import type { VisionModelSelection } from '../../../../src/main/ai/vision-provider.js';
import type {
  TtsAsset,
  TtsAssetPage,
  TtsAssetQuery,
  TtsCapabilities,
  TtsEstimate,
  TtsExportRequest,
  TtsExportResult,
  TtsGenerateRequest,
  TtsProgress,
  TtsProviderId,
  TtsResult,
  TtsVoiceCatalog,
  TtsVoiceQuery,
} from '../../../../src/lib/tts/types.js';
import type { TerminalSession, TerminalBlock } from '../../../../src/main/db/terminal.js';
import type { TerminalSettings } from '../../../../src/lib/terminal-settings.js';
import type { Task } from '../../../../src/main/db/tasks.js';
import type { TaskStep, StepProgress } from '../../../../src/main/db/task-steps.js';
import type { TaskBlock, TaskBlockWithTask } from '../../../../src/main/db/task-blocks.js';
import type { FocusSession, FocusStats } from '../../../../src/main/db/focus-sessions.js';
import type {
  Project,
  ProjectStatus,
  ProjectRollup,
  ProjectOverview,
  ProjectFocusDay,
  ProjectLinkedCounts,
} from '../../../../src/main/db/projects.js';
import type {
  ProjectFileDataUrlResult,
  ProjectFileDirectory,
  ProjectFileEntry,
  ProjectFileKind,
  ProjectFileListResult,
  ProjectFileRoot,
  ProjectFileRootsInfo,
  ProjectFileSelection,
  ProjectFileSource,
  ProjectFileTextResult,
} from '../../../../src/lib/project-files.js';
import type { CodeProject } from '../../../../src/main/db/code-projects.js';
import type { GamificationState } from '../../../../src/lib/gamification.js';
import type { PdfDocumentRecord, PdfDocumentSummary } from '../../../../src/main/db/documents.js';
import type {
  StudioTake,
  StudioTakeSummary,
  StudioStyling,
  StudioCut,
  StudioZoom,
  StudioCaption,
  StudioCaptionWord,
  StudioSocialKit,
  StudioEffect,
  StudioOverlay,
  StudioVideoCrop,
  MouseTrackerEvent,
  StudioMediaAsset,
  StudioMediaProbe,
  StudioRecordingSnapshot,
  StudioSignInRequest,
  StudioSignInDecision,
  StudioClip,
  StudioTrack,
  StudioTrackType,
  StudioScene,
  StudioSequence,
  ClipTransform,
  ClipAnimation,
  ClipDeviceFrame,
  StudioComposition,
  StudioCompositionDocument,
  StudioCompositionImageAsset,
  StudioCompositionSceneId,
  StudioCompositionSummary,
  StudioCompositionTemplate,
  StudioCompositionTemplateSummary,
} from '../../../../src/lib/studio-types.js';
import { DEFAULT_STUDIO_STYLING } from '../../../../src/lib/studio-types.js';
import type {
  ShowcasePresetSummary,
  ApplyShowcasePresetInput,
  AppliedShowcasePreset,
} from '../../../../src/lib/studio/showcase-presets.js';
import type {
  BuilderEngine,
  McpServerSettings,
  McpServerStatus,
  McpTestResult,
  McpToolSummary,
  McpTransportKind,
  McpServerPreset,
} from '../../../../src/lib/builder/engine.js';
import type {
  Contact,
  ContactChannel,
  ContactWithChannels,
} from '../../../../src/main/db/correspondence.js';
import type {
  PresenceActivity,
  PresenceBatch,
  PresenceBatchDetail,
  PresenceItem,
  PresenceItemPatch,
  PresencePost,
  PresenceProfile,
} from '../../../../src/main/db/presence.js';
import type {
  PresenceBrowserBounds,
  PresencePlatform,
} from '../../../../src/lib/presence.js';
import type {
  ChannelVerification,
  ContactChannelKind,
  ContactKind,
  ContactSource,
} from '../../../../src/lib/correspondence.js';
import {
  CHANNEL_LABELS,
  CONTACT_CHANNEL_KINDS,
  VERIFICATION_LABELS,
} from '../../../../src/lib/correspondence.js';
import type { SerperImage, ImageFormatFilter } from '../../../../src/main/services/serper.js';
import type { DownloadResourceResult } from '../../../../src/main/services/downloader.js';
import type {
  BuilderConnectionStatus,
  BuilderModelOption,
} from '../../../../src/lib/builder/types.js';
import type {
  BuilderActiveSessionSummary,
  BuilderSessionEvent,
  BuilderSessionHistoryEntry,
  BuilderSessionStart,
  BuilderSessionState,
  BuilderWorktreeEntry,
} from '../../../../src/lib/builder/session.js';
import type {
  BuilderWorkspace,
  BuilderFileNode,
  BuilderFileChange,
} from '../../../../src/lib/builder/workspace.js';
import type { BuilderPreviewStatus } from '../../../../src/lib/builder/preview.js';
import type {
  AgentPlan,
  PlanItem,
  PlanItemStatus,
  AgentPlanEvent,
} from '../../../../src/lib/agent-plan.js';
import type {
  AudioSceneConfig,
  MusicCopilotCommand,
  MusicCopilotContext,
  MusicFacets,
  MusicFolder,
  MusicLibraryQuery,
  MusicPlaylist,
  MusicScene,
  MusicScanProgress,
  MusicStateRecord,
  MusicTrack,
  MusicTrackPage,
} from '../../../../src/lib/music/types.js';

import type {
  ToolInfo,
  ProviderInfo,
  PageDetail,
  ResearchTrace,
  ChatContext,
  AgentIntent,
} from '../shared.js';

export interface FocusCopilotAgentChatStreamingViaIpcEventsChannels {
  // ── Focus copilot (agent chat, streaming via IPC events) ─────────────────
  /** Run one copilot turn. Streams back over `copilot:stream-*`. */
  'copilot:chat': {
    req: { messages: UIMessage[]; context?: { projectId?: string } };
    res: void;
  };
  'copilot:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'copilot:stream-done': { runId: string };
  'copilot:stream-error': { error: string };
  'copilot:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Pushed when the focus copilot creates or updates its plan. */
  'copilot:plan-event': { data: AgentPlanEvent };
  /** The copilot may have changed tasks, blocks, or sessions — refresh. */
  'copilot:changed': void;

  /** Get current directory and Git context for the terminal composer. */
  'terminal:get-context-info': {
    req: { cwd?: string; projectId?: string | null } | void;
    res: {
      cwd: string;
      gitBranch: string | null;
      gitRoot: string | null;
      changedFiles: number;
      additions: number;
      deletions: number;
    };
  };
  'terminal:list-directories': {
    req: { cwd: string };
    res: { parentDir: string | null; directories: string[] };
  };
  'terminal:set-session-cwd': {
    req: { sessionId: string; cwd: string };
    res: void;
  };
  'terminal:acp-discover': {
    req: void;
    res: import('../../../../src/lib/terminal-acp.js').CodingCliAvailability;
  };
  'terminal:acp-state': {
    req: { sessionId: string };
    res: import('../../../../src/lib/terminal-acp.js').AcpSessionSnapshot | null;
  };
  'terminal:acp-start': {
    req: {
      sessionId: string;
      provider: import('../../../../src/lib/terminal-acp.js').CodingCliProvider;
      cwd: string;
      prompt: string;
    };
    res: void;
  };
  'terminal:acp-cancel': {
    req: { sessionId: string };
    res: void;
  };
  'terminal:acp-stop': {
    req: { sessionId: string };
    res: void;
  };
  'terminal:acp-permission-response': {
    req: { sessionId: string; requestId: string; optionId?: string };
    res: void;
  };
  'terminal:acp-event': {
    sessionId: string;
    event: import('../../../../src/lib/terminal-acp.js').AcpTerminalEvent;
  };

}
