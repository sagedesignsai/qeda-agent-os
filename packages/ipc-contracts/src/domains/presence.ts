/** Domain IPC channels: presence */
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

export interface PresenceChannels {
  // ── Presence ───────────────────────────────────────────────────────────────
  //
  // A warm social presence coach that helps users reconnect with society.
  // Proposes post drafts, platform suggestions, connection prompts, and
  // engagement prompts. The user acts manually — copy to clipboard, open
  // the platform in the System Browser — and reports back. No autonomous
  // posting. Reads contacts from the existing contacts table (read-only).
  //
  /** Batches for one project scope, newest first. */
  'presence:batches-list': {
    req: { projectId?: string | null } | void;
    res: PresenceBatch[];
  };
  /** One batch with its items. */
  'presence:batch-get': {
    req: { id: string; projectId: string | null };
    res: PresenceBatchDetail | null;
  };
  'presence:batch-delete': {
    req: { id: string; projectId: string | null };
    res: boolean;
  };
  /**
   * Generate a new batch of suggestions. Runs one Presence Copilot turn to
   * completion and returns the batch the agent created.
   *
   * This path is deliberately silent: it does NOT write to
   * `presence-copilot:stream-*`. Those channels belong to the chat surface, and
   * a one-shot generate firing into them would splice its reasoning into
   * whatever conversation is open. The UI generates through `presence:chat`.
   */
  'presence:generate': {
    req: { projectId: string; focus?: string };
    res: PresenceBatchDetail;
  };
  /** Run one Presence Copilot chat turn. Streams over `presence-copilot:stream-*`. */
  'presence:chat': {
    req: { messages: UIMessage[]; context?: { projectId?: string } };
    res: void;
  };
  /** Abort the currently running Presence Copilot turn. */
  'presence:abort': {
    req: void;
    res: boolean;
  };
  'presence-copilot:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'presence-copilot:stream-done': { runId: string };
  'presence-copilot:stream-error': { error: string };
  'presence-copilot:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Pushed when the Presence Copilot creates or updates its plan. */
  'presence-copilot:plan-event': { data: AgentPlanEvent };
  /** Update an item status, feedback, or body. */
  'presence:item-update': {
    req: { id: string; projectId: string | null; patch: PresenceItemPatch };
    res: PresenceItem | null;
  };
  'presence:item-delete': {
    req: { id: string; projectId: string | null };
    res: boolean;
  };
  /** Log a post that was published. */
  'presence:post-log': {
    req: {
      projectId: string | null;
      platform: PresencePlatform;
      content: string;
      metrics?: string;
      itemId?: string | null;
    };
    res: PresencePost;
  };
  'presence:posts-list': {
    req: { projectId?: string | null } | void;
    res: PresencePost[];
  };
  'presence:counts': {
    req: { projectId?: string | null } | void;
    res: { batches: number; pending: number; done: number; skipped: number };
  };
  /** Profile: onboarding answers, streak, preferences. */
  'presence:profile-get': {
    req: { projectId: string };
    res: PresenceProfile | null;
  };
  'presence:profile-update': {
    req: {
      projectId: string;
      onboardingComplete?: boolean;
      platforms?: string[];
      goal?: string;
    };
    res: PresenceProfile;
  };
  /** Current streak count and last active date. */
  'presence:streak-get': {
    req: { projectId: string };
    res: { streak_count: number; last_active_date: string | null };
  };
  /** Activity ledger rows for a date range. */
  'presence:activity-days': {
    req: { projectId: string | null; startDate: string; endDate: string };
    res: PresenceActivity[];
  };

}
