/**
 * Shared IPC contract types re-exported for renderer and main.
 * Domain channel maps live in ./domains.
 */

/**
 * @qeda/ipc-contracts shared types
 * ─────────────────────────────────────────────────────────────────────────────
 * Single source of truth for all IPC channel names and their payload types.
 *
 * Shared between main and renderer processes (renderer imports from preload.d.ts).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { UIMessage } from 'ai';
import type { ContextDiagnosticsData } from '../../../src/types/token-usage.js';
import type { Session } from '../../../src/main/db/sessions.js';
import type { AppSettings } from '../../../src/main/ai/settings.js';
import type { ChatGPTSignInOptions, ChatGPTStatus } from '../../../src/main/ai/chatgpt-account.js';
import type { MotionDocument } from '../../../src/lib/motion/types.js';
import type { SkillCopilot, SkillPackage, SkillSummary } from '../../../src/main/ai/skills.js';
import type { BuilderModeId } from '../../../src/lib/builder/modes.js';
import type { AcpAgentAvailability } from '../../../src/lib/acp/types.js';
import type { BuilderReference } from '../../../src/lib/builder/references.js';
import type {
  BuilderLivePickResult,
  BuilderLiveSnapshot,
  BuilderLiveStatus,
  BuilderLiveViewport,
} from '../../../src/lib/builder/live.js';
import type { TraceProject } from '../../../src/lib/trace/types.js';
import type {
  InstalledPrimitivePack,
  PrimitivePackInstallOutcome,
  PrimitivePackSummary,
} from '../../../src/lib/studio/primitives/packs.js';
import type {
  MusicMood,
  SfxKind,
} from '../../../src/lib/studio/audio/procedural/synth.js';
import type {
  SvgAnimationRequest,
  TraceAnimationPlan,
} from '../../../src/lib/trace/animation-plan.js';
import type {
  SurfaceGenerationProposal,
  SurfaceGenerationRequest,
} from '../../../src/lib/trace/addons/surfaces/generation.js';
import type { TraceSurfaceSummary } from '../../../src/main/trace/trace-surface-store.js';
import type { TraceExportSettings } from '../../../src/lib/trace/export/presets.js';
import type {
  TraceRenderJobPayload,
  TraceRenderProgress,
} from '../../../src/lib/trace/export/protocol.js';
import type {
  TraceOpenResult,
  TraceProjectSummary,
} from '../../../src/main/trace/trace-project-store.js';
export type { TraceSurfaceSummary } from '../../../src/main/trace/trace-surface-store.js';
export type { TraceOpenResult, TraceProjectSummary };
import type { MotionAsset } from '../../../src/lib/motion/types.js';
import type {
  MotionAssetCommit,
  MotionImportError,
  MotionStagedAsset,
} from '../../../src/main/motion/asset-store.js';
import type {
  MotionBackupSummary,
  MotionOpenResult,
  MotionProjectSummary,
} from '../../../src/main/motion/project-store.js';
import type {
  WorldbuilderBuildInput,
  WorldbuilderBuildOutput,
  WorldbuilderPreviewOutput,
} from '../../../src/main/motion/worldbuilder/service.js';
import type { GeoBBox } from '../../../src/lib/motion/worldbuilder/types.js';
import type { MotionLocalModelEntry } from '../../../src/main/motion/local-models.js';
import type {
  MotionRemoteAssetHit,
  MotionRemoteAssetKind,
  MotionRemoteImportResult,
  MotionRemoteProgress,
  MotionRemoteProvenance,
  MotionRemoteProviderId,
  MotionRemoteVariant,
} from '../../../src/main/motion/remote-assets.js';
import type {
  Notebook,
  Page,
  PageVersion,
  SearchHit,
  RecentPage,
} from '../../../src/main/db/workspace.js';
import type { Block } from '../../../src/lib/markdown-blocks.js';
import type {
  ResearchRun,
  ResearchSourceWithEvidence,
} from '../../../src/main/db/research.js';
import type { ServiceStatus } from '../../../src/main/services/keys.js';
import type { VisionModelSelection } from '../../../src/main/ai/vision-provider.js';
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
} from '../../../src/lib/tts/types.js';
import type { TerminalSession, TerminalBlock } from '../../../src/main/db/terminal.js';
import type { TerminalSettings } from '../../../src/lib/terminal-settings.js';
import type { Task } from '../../../src/main/db/tasks.js';
import type { TaskStep, StepProgress } from '../../../src/main/db/task-steps.js';
import type { TaskBlock, TaskBlockWithTask } from '../../../src/main/db/task-blocks.js';
import type { FocusSession, FocusStats } from '../../../src/main/db/focus-sessions.js';
import type {
  Project,
  ProjectStatus,
  ProjectRollup,
  ProjectOverview,
  ProjectFocusDay,
  ProjectLinkedCounts,
} from '../../../src/main/db/projects.js';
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
} from '../../../src/lib/project-files.js';
import type { CodeProject } from '../../../src/main/db/code-projects.js';
import type { GamificationState } from '../../../src/lib/gamification.js';
import type { PdfDocumentRecord, PdfDocumentSummary } from '../../../src/main/db/documents.js';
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
} from '../../../src/lib/studio-types.js';
import { DEFAULT_STUDIO_STYLING } from '../../../src/lib/studio-types.js';
import type {
  ShowcasePresetSummary,
  ApplyShowcasePresetInput,
  AppliedShowcasePreset,
} from '../../../src/lib/studio/showcase-presets.js';
import type {
  BuilderEngine,
  McpServerSettings,
  McpServerStatus,
  McpTestResult,
  McpToolSummary,
  McpTransportKind,
  McpServerPreset,
} from '../../../src/lib/builder/engine.js';
import type {
  Contact,
  ContactChannel,
  ContactWithChannels,
} from '../../../src/main/db/correspondence.js';
import type {
  PresenceActivity,
  PresenceBatch,
  PresenceBatchDetail,
  PresenceItem,
  PresenceItemPatch,
  PresencePost,
  PresenceProfile,
} from '../../../src/main/db/presence.js';
import type {
  PresenceBrowserBounds,
  PresencePlatform,
} from '../../../src/lib/presence.js';
import type {
  ChannelVerification,
  ContactChannelKind,
  ContactKind,
  ContactSource,
} from '../../../src/lib/correspondence.js';
import {
  CHANNEL_LABELS,
  CONTACT_CHANNEL_KINDS,
  VERIFICATION_LABELS,
} from '../../../src/lib/correspondence.js';

// Re-export the domain types so the renderer can import them from the channel
// contract module rather than reaching into the database layer.
export type { Notebook, Page, PageVersion, SearchHit, RecentPage };
export type { Block };
export type { ResearchRun, ResearchSourceWithEvidence };
export type { ServiceStatus };
export type { VisionModelSelection };
export type {
  BuilderEngine,
  McpServerSettings,
  McpServerStatus,
  McpTestResult,
  McpToolSummary,
  McpTransportKind,
  McpServerPreset,
};
export type { CodeProject };
export type { TerminalSession, TerminalBlock };
export type { Task };
export type { TaskStep, StepProgress };
export type { TaskBlock, TaskBlockWithTask };
export type { FocusSession, FocusStats };
export type {
  Project,
  ProjectStatus,
  ProjectRollup,
  ProjectOverview,
  ProjectFocusDay,
  ProjectLinkedCounts,
};
export type {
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
};
export type { GamificationState };
export type { PdfDocumentRecord, PdfDocumentSummary };
export type { Contact, ContactChannel, ContactWithChannels };
export type {
  PresenceActivity,
  PresenceBatch,
  PresenceBatchDetail,
  PresenceItem,
  PresenceItemPatch,
  PresencePost,
  PresenceProfile,
};
export type { PresenceBrowserBounds };
export type {
  ChannelVerification,
  ContactChannelKind,
  ContactKind,
  ContactSource,
};
export { CHANNEL_LABELS, CONTACT_CHANNEL_KINDS, VERIFICATION_LABELS };
export type {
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
  StudioMediaProbe,
  StudioRecordingSnapshot,
  StudioSignInRequest,
  StudioSignInDecision,
};
export type {
  StudioEffectType,
  StudioOverlayKind,
  StudioAspectRatio,
  StudioCameraEasing,
  StudioCaptionStyle,
  StudioClipPayload,
  TrackType,
  TimelineClip,
  TimelineTrack,
  StudioMediaAsset,
  StudioClip,
  StudioTrack,
  StudioTrackType,
  StudioScene,
  StudioSequence,
  ClipTransform,
  ClipAnimation,
  ClipDeviceFrame,
  ClipKeyframe,
  ClipAnimatableProperty,
  StudioAnimationEasing,
} from '../../../src/lib/studio-types.js';
export { DEFAULT_STUDIO_STYLING };

import type { SerperImage, ImageFormatFilter } from '../../../src/main/services/serper.js';
import type { DownloadResourceResult } from '../../../src/main/services/downloader.js';
export type { SerperImage, ImageFormatFilter, DownloadResourceResult };
import type {
  BuilderConnectionStatus,
  BuilderModelOption,
} from '../../../src/lib/builder/types.js';
import type {
  BuilderActiveSessionSummary,
  BuilderSessionEvent,
  BuilderSessionHistoryEntry,
  BuilderSessionStart,
  BuilderSessionState,
  BuilderWorktreeEntry,
} from '../../../src/lib/builder/session.js';
import type {
  BuilderWorkspace,
  BuilderFileNode,
  BuilderFileChange,
} from '../../../src/lib/builder/workspace.js';
import type { BuilderPreviewStatus } from '../../../src/lib/builder/preview.js';
export type {
  BuilderPreviewOwner,
  BuilderPreviewState,
  BuilderPreviewStatus,
} from '../../../src/lib/builder/preview.js';
export type {
  BuilderConnectionStatus,
  BuilderConnectionState,
  BuilderModelOption,
} from '../../../src/lib/builder/types.js';
export type {
  BuilderActiveSessionSummary,
  BuilderSessionEvent,
  BuilderSessionHistoryEntry,
  BuilderSessionStart,
  BuilderSessionState,
  BuilderSessionSummary,
  BuilderFormReply,
  BuilderWorktreeEntry,
} from '../../../src/lib/builder/session.js';
export type {
  BuilderWorkspace,
  BuilderFile,
  BuilderFileChange,
  BuilderFileNode,
  BuilderChangeKind,
} from '../../../src/lib/builder/workspace.js';
import type {
  AgentPlan,
  PlanItem,
  PlanItemStatus,
  AgentPlanEvent,
} from '../../../src/lib/agent-plan.js';
export type { AgentPlan, PlanItem, PlanItemStatus, AgentPlanEvent };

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
} from '../../../src/lib/music/types.js';
export type {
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
};

/** A tool as advertised to the renderer by `tools:list`. */
export interface ToolInfo {
  name: string;
  description: string;
  requiresApproval: boolean;
}

/** A provider as advertised to the renderer by `providers:list`. */
export interface ProviderInfo {
  id: string;
  name: string;
  baseURL?: string;
  /** Curated free/free-tier coding models, best first. */
  freeModels: string[];
  /** Free-tier caveat shown in the Settings dialog. */
  note?: string;
  /** Environment variable names accepted for this provider. */
  apiKeyEnvs: string[];
  /** True when the provider exposes an embeddings endpoint. */
  supportsEmbeddings?: boolean;
  /** True for a user-defined OpenAI-compatible provider. */
  custom?: boolean;
  /** Whether a usable key is available. */
  apiKeySet: boolean;
  /** Where that key comes from – an env var name, the encrypted store, or none. */
  apiKeySource: 'settings' | 'environment' | null;
  /** The user-selected source, even when that source currently has no key. */
  apiKeyPreference: 'settings' | 'environment';
}

/** Page payload with derived metadata for the UI. */
export interface PageDetail {
  page: Page;
  blocks: Block[];
  markdown: string;
  tags: string[];
  backlinks: { id: string; title: string }[];
  outgoing: { id: string; title: string }[];
  related: { id: string; title: string }[];
  versions: PageVersion[];
}

export interface ResearchTrace {
  run: ResearchRun;
  sources: ResearchSourceWithEvidence[];
}

export type ChatContext = {
  pageId?: string;
  notebookId?: string;
  /** The project this turn is scoped to, when the surface carries `?project=`. */
  projectId?: string;
  /**
   * The task the user is currently focused on, when a surface passes one.
   * Injected into the agent system prompt so the agent knows what concrete
   * work is in play without having to call listTasks.
   */
  taskId?: string;
  /**
   * An in-progress research run, so the agent can continue it rather than
   * starting a new one.
   */
  researchRunId?: string;
  /**
   * Per-message attached project files, artifacts, web assets, or generated
   * graphics/illustrations.
   */
  attachments?: Array<{
    id: string;
    kind: 'file' | 'artifact' | 'web-asset' | 'graphic' | 'page' | 'notebook';
    label: string;
    path?: string;
    mimeType?: string;
  }>;
};

/**
 * The turn's operating mode, declared by the caller.
 *
 * WHY THIS IS A PAYLOAD FIELD AND NOT A GUESS: the mode used to come from
 * `detectMode()`, a regex over the latest user message. That made a single
 * wording decision a point of failure — rephrase the generated prompt and the
 * notebook protocol silently never fires, and a follow-up turn ("now do the
 * same for Redis") carries no mode keyword at all, so it degrades to a plain
 * chat. A surface that *knows* it is generating a notebook now says so.
 *
 * Omit it for free-form chat and the heuristic still applies as a fallback.
 */
export type AgentIntent = 'chat' | 'research' | 'notebook';

export type {
  MotionBackupSummary,
  MotionDocument,
  MotionOpenResult,
  MotionProjectSummary,
};
export type { MotionAssetCommit, MotionImportError, MotionStagedAsset };
export type { MotionLocalModelEntry };
export type {
  MotionRemoteAssetHit,
  MotionRemoteAssetKind,
  MotionRemoteImportResult,
  MotionRemoteProgress,
  MotionRemoteProvenance,
  MotionRemoteProviderId,
  MotionRemoteVariant,
};

// OpenCode setup types (renderer-facing). Re-exported so the renderer never
// reaches into the main-process modules directly.
export type { OpenCodeDetection } from '../../../src/main/opencode/detection.js';
export type { RegistrationResult } from '../../../src/main/opencode/registration.js';
