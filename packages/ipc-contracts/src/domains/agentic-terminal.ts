/** Domain IPC channels: agentic-terminal */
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

export interface AgenticTerminalChannels {
  // ── Agentic terminal ────────────────────────────────────────────────────────
  'terminal:sessions-list': {
    req: { projectId?: string | null } | void;
    res: TerminalSession[];
  };
  'terminal:session-get': { req: { id: string }; res: TerminalSession | null };
  'terminal:session-create': {
    req: {
      title?: string;
      goal?: string;
      cwd?: string;
      project_id?: string | null;
    };
    res: TerminalSession;
  };
  'terminal:session-delete': { req: { id: string }; res: void };
  'terminal:session-rename': { req: { id: string; title: string }; res: void };
  'terminal:blocks-get': {
    req: { sessionId: string };
    res: TerminalBlock[];
  };
  'terminal:block-update': {
    req: {
      id: string;
      patch: Partial<
        Pick<
          TerminalBlock,
          | 'status'
          | 'output'
          | 'exit_code'
          | 'explanation'
          | 'command'
          | 'duration_ms'
        >
      >;
    };
    res: void;
  };

  /**
   * Run an agentic goal. The agent emits:
   *   terminal:block-proposed   – new command ready for approval
   *   terminal:block-running    – command is executing
   *   terminal:block-done       – output + exit code arrived
   *   terminal:agent-done       – full goal complete
   *   terminal:agent-error      – unrecoverable failure
   */
  'terminal:run-goal': {
    req: {
      sessionId: string;
      goal: string;
      /**
       * Optional task to mark `done` when the terminal agent successfully
       * completes the goal. The handler will call `tasks:changed` so the
       * Tasks page reflects the update without a manual refresh.
       */
      taskId?: string;
    };
    res: void;
  };
  /**
   * The terminal agent completed a goal that was linked to a task.
   * Carries the now-completed task id so the Tasks page can highlight it.
   */
  'terminal:goal-done': { sessionId: string; taskId: string };
  /** Pushed when the terminal agent creates or updates its plan. */
  'terminal:plan-event': { data: AgentPlanEvent };
  /** Approve a pending command block (runs the command). */
  'terminal:approve': {
    req: { sessionId: string; blockId: string };
    res: void;
  };
  /** Reject a pending command block (marks it skipped). */
  'terminal:reject': { req: { sessionId: string; blockId: string }; res: void };
  /** Ask the agent to explain the output of a finished block. */
  'terminal:explain': {
    req: { blockId: string };
    res: { explanation: string };
  };
  /**
   * Run a command the user typed (or a re-run) directly, bypassing the agent
   * planner. Consent is implicit because the user authored the command, so no
   * approval gate is involved. Emits terminal:block-proposed + block-update-event
   * exactly like an agent command so the UI path is identical.
   */
  'terminal:execute-command': {
    req: { sessionId: string; command: string; cwd?: string };
    res: void;
  };
  /** Re-run a previously completed block as a new block. */
  'terminal:rerun-block': {
    req: { sessionId: string; blockId: string };
    res: void;
  };
  /**
   * Ask the model to diagnose a failed block and propose a replacement command.
   * The command is returned for review — it is never executed by this handler.
   */
  'terminal:suggest-fix': {
    req: { blockId: string };
    res: { diagnosis: string; command: string };
  };
  /** Stop / cancel an active running command block (SIGINT/Ctrl+C). */
  'terminal:stop-command': {
    req: { blockId: string };
    res: { stopped: boolean };
  };
  /** Open an external URL in the user's default browser. */
  'terminal:open-url': {
    req: { url: string };
    res: void;
  };

  // Streamed events pushed from main → renderer during a terminal agent run
  /** A new command block has been proposed and is waiting for approval. */
  'terminal:block-proposed': TerminalBlock;
  /** A command block status changed (running / done / error / skipped). */
  'terminal:block-update-event': Partial<TerminalBlock> & { id: string };
  /** The terminal agent finished the goal. */
  'terminal:agent-done': { sessionId: string; summary: string };
  /** The terminal agent hit an unrecoverable error. */
  'terminal:agent-error': { sessionId: string; error: string };
  /** Terminal session status changed (idle / running / done / error). */
  'terminal:session-status': {
    sessionId: string;
    status: TerminalSession['status'];
  };
  /** Terminal session title changed. */
  'terminal:session-renamed': { sessionId: string; title: string };
  /** Terminal sessions list changed (created, deleted, etc). */
  'terminal:sessions-changed': void;

}
