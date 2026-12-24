/**
 * ipc/channels.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Single source of truth for all IPC channel names and their payload types.
 *
 * Shared between main and renderer processes (renderer imports from preload.d.ts).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { UIMessage } from 'ai';
import type { ContextDiagnosticsData } from '../../types/token-usage';
import type { Session } from '../db/sessions.js';
import type { AppSettings } from '../ai/settings.js';
import type { ChatGPTSignInOptions, ChatGPTStatus } from '../ai/chatgpt-account';
import type { MotionDocument } from '../../lib/motion/types';
import type { SkillCopilot, SkillPackage, SkillSummary } from '../ai/skills';
import type { BuilderModeId } from '../../lib/builder/modes';
import type { AcpAgentAvailability } from '../../lib/acp/types.js';
import type { BuilderReference } from '../../lib/builder/references';
import type {
  BuilderLivePickResult,
  BuilderLiveSnapshot,
  BuilderLiveStatus,
  BuilderLiveViewport,
} from '../../lib/builder/live';
import type { TraceProject } from '../../lib/trace/types';
import type {
  InstalledPrimitivePack,
  PrimitivePackInstallOutcome,
  PrimitivePackSummary,
} from '../../lib/studio/primitives/packs';
import type {
  MusicMood,
  SfxKind,
} from '../../lib/studio/audio/procedural/synth';
import type {
  SvgAnimationRequest,
  TraceAnimationPlan,
} from '../../lib/trace/animation-plan';
import type {
  SurfaceGenerationProposal,
  SurfaceGenerationRequest,
} from '../../lib/trace/addons/surfaces/generation';
import type { TraceSurfaceSummary } from '../trace/trace-surface-store.js';
import type { TraceExportSettings } from '../../lib/trace/export/presets';
import type {
  TraceRenderJobPayload,
  TraceRenderProgress,
} from '../../lib/trace/export/protocol';
import type {
  TraceOpenResult,
  TraceProjectSummary,
} from '../trace/trace-project-store.js';
export type { TraceSurfaceSummary } from '../trace/trace-surface-store.js';
export type { TraceOpenResult, TraceProjectSummary };
import type { MotionAsset } from '../../lib/motion/types';
import type {
  MotionAssetCommit,
  MotionImportError,
  MotionStagedAsset,
} from '../motion/asset-store.js';
import type {
  MotionBackupSummary,
  MotionOpenResult,
  MotionProjectSummary,
} from '../motion/project-store.js';
import type {
  WorldbuilderBuildInput,
  WorldbuilderBuildOutput,
  WorldbuilderPreviewOutput,
} from '../motion/worldbuilder/service.js';
import type { GeoBBox } from '../../lib/motion/worldbuilder/types.js';
import type { MotionLocalModelEntry } from '../motion/local-models.js';
import type {
  MotionRemoteAssetHit,
  MotionRemoteAssetKind,
  MotionRemoteImportResult,
  MotionRemoteProgress,
  MotionRemoteProvenance,
  MotionRemoteProviderId,
  MotionRemoteVariant,
} from '../motion/remote-assets.js';
import type {
  Notebook,
  Page,
  PageVersion,
  SearchHit,
  RecentPage,
} from '../db/workspace.js';
import type { Block } from '../../lib/markdown-blocks.js';
import type {
  ResearchRun,
  ResearchSourceWithEvidence,
} from '../db/research.js';
import type { ServiceStatus } from '../services/keys.js';
import type { VisionModelSelection } from '../ai/vision-provider.js';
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
} from '../../lib/tts/types';
import type { TerminalSession, TerminalBlock } from '../db/terminal.js';
import type { TerminalSettings } from '../../lib/terminal-settings';
import type { Task } from '../db/tasks.js';
import type { TaskStep, StepProgress } from '../db/task-steps.js';
import type { TaskBlock, TaskBlockWithTask } from '../db/task-blocks.js';
import type { FocusSession, FocusStats } from '../db/focus-sessions.js';
import type {
  Project,
  ProjectStatus,
  ProjectRollup,
  ProjectOverview,
  ProjectFocusDay,
  ProjectLinkedCounts,
} from '../db/projects.js';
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
} from '../../lib/project-files.js';
import type { CodeProject } from '../db/code-projects.js';
import type { GamificationState } from '../../lib/gamification.js';
import type { PdfDocumentRecord, PdfDocumentSummary } from '../db/documents.js';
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
} from '../../lib/studio-types.js';
import { DEFAULT_STUDIO_STYLING } from '../../lib/studio-types.js';
import type {
  ShowcasePresetSummary,
  ApplyShowcasePresetInput,
  AppliedShowcasePreset,
} from '../../lib/studio/showcase-presets.js';
import type {
  BuilderEngine,
  McpServerSettings,
  McpServerStatus,
  McpTestResult,
  McpToolSummary,
  McpTransportKind,
  McpServerPreset,
} from '../../lib/builder/engine.js';
import type {
  Contact,
  ContactChannel,
  ContactWithChannels,
} from '../db/correspondence.js';
import type {
  PresenceActivity,
  PresenceBatch,
  PresenceBatchDetail,
  PresenceItem,
  PresenceItemPatch,
  PresencePost,
  PresenceProfile,
} from '../db/presence.js';
import type {
  PresenceBrowserBounds,
  PresencePlatform,
} from '../../lib/presence.js';
import type {
  ChannelVerification,
  ContactChannelKind,
  ContactKind,
  ContactSource,
} from '../../lib/correspondence.js';
import {
  CHANNEL_LABELS,
  CONTACT_CHANNEL_KINDS,
  VERIFICATION_LABELS,
} from '../../lib/correspondence.js';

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
} from '../../lib/studio-types.js';
export { DEFAULT_STUDIO_STYLING };

import type { SerperImage, ImageFormatFilter } from '../services/serper.js';
import type { DownloadResourceResult } from '../services/downloader.js';
export type { SerperImage, ImageFormatFilter, DownloadResourceResult };
import type {
  BuilderConnectionStatus,
  BuilderModelOption,
} from '../../lib/builder/types.js';
import type {
  BuilderActiveSessionSummary,
  BuilderSessionEvent,
  BuilderSessionHistoryEntry,
  BuilderSessionStart,
  BuilderSessionState,
  BuilderWorktreeEntry,
} from '../../lib/builder/session.js';
import type {
  BuilderWorkspace,
  BuilderFileNode,
  BuilderFileChange,
} from '../../lib/builder/workspace.js';
import type { BuilderPreviewStatus } from '../../lib/builder/preview.js';
export type {
  BuilderPreviewOwner,
  BuilderPreviewState,
  BuilderPreviewStatus,
} from '../../lib/builder/preview.js';
export type {
  BuilderConnectionStatus,
  BuilderConnectionState,
  BuilderModelOption,
} from '../../lib/builder/types.js';
export type {
  BuilderActiveSessionSummary,
  BuilderSessionEvent,
  BuilderSessionHistoryEntry,
  BuilderSessionStart,
  BuilderSessionState,
  BuilderSessionSummary,
  BuilderFormReply,
  BuilderWorktreeEntry,
} from '../../lib/builder/session.js';
export type {
  BuilderWorkspace,
  BuilderFile,
  BuilderFileChange,
  BuilderFileNode,
  BuilderChangeKind,
} from '../../lib/builder/workspace.js';
import type {
  AgentPlan,
  PlanItem,
  PlanItemStatus,
  AgentPlanEvent,
} from '../../lib/agent-plan.js';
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
} from '../../lib/music/types.js';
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

export interface IpcChannels {
  // Motion project bundles and recovery
  'motion:list-projects': {
    req: { includeMissing?: boolean } | void;
    res: { projects: MotionProjectSummary[] };
  };
  'motion:create-project': {
    req: {
      name: string;
      templateId?: string;
      blank?: boolean;
      output?: { width: number; height: number; fps: number };
      duration?: number;
      background?: unknown;
    };
    res: { projectId: string; path: string };
  };
  'motion:save-copy': {
    req: { document: MotionDocument; name?: string };
    res: { projectId: string; path: string };
  };
  'motion:open-project': { req: { projectId: string }; res: MotionOpenResult };
  /** Copy a Motion project revision + assets into a Showcase-owned package. */
  'motion:package-for-showcase': {
    req: { projectId: string };
    res: {
      document: MotionDocument;
      revision: number;
      storageId: string;
      bundledAssetCount: number;
      unresolvedAssets: string[];
    };
  };
  /** Copy a pinned Motion program into a new editable Motion project. */
  'motion:fork-showcase-program': {
    req: { document: MotionDocument; name: string };
    res: {
      projectId: string;
      path: string;
      document: MotionDocument;
      revision: number;
      storageId: string;
      unresolvedAssets: string[];
    };
  };
  'motion:save-project': {
    req: {
      projectId: string;
      document: MotionDocument;
      expectedRevision: number;
      destructive?: boolean;
      forceBackup?: boolean;
    };
    res: { revision: number; savedAt: string; bytes: number };
  };
  'motion:rename-project': {
    req: { projectId: string; name: string };
    res: { name: string };
  };
  'motion:duplicate-project': {
    req: { projectId: string; name?: string };
    res: { projectId: string };
  };
  'motion:delete-project': {
    req: { projectId: string };
    res: { trashed: boolean };
  };
  'motion:locate-project': {
    req: { projectId: string };
    res: { path: string } | null;
  };
  'motion:recover-project': {
    req: { projectId: string; action: 'recover' | 'discard' };
    res: { document: MotionDocument; path: string };
  };
  'motion:list-backups': {
    req: { projectId: string };
    res: { backups: MotionBackupSummary[] };
  };
  'motion:restore-backup': {
    req: { projectId: string; revision: number };
    res: { document: MotionDocument; path: string };
  };
  'motion:duplicate-for-repair': {
    req: { projectId: string };
    res: { projectId: string };
  };
  'motion:preserve-recovery-copy': {
    req: { projectId: string };
    res: { path: string };
  };
  'motion:rescan-projects': {
    req: void;
    res: { projects: MotionProjectSummary[] };
  };
  'motion:reveal-project': { req: { projectId: string }; res: void };
  'motion:read-editor-state': {
    req: { projectId: string };
    res: { state: unknown | null };
  };
  'motion:write-editor-state': {
    req: { projectId: string; state: unknown };
    res: void;
  };
  'motion:stage-assets': {
    req: { projectId: string; paths: string[] };
    res: { items: MotionStagedAsset[]; errors: MotionImportError[] };
  };
  'motion:pick-assets': {
    req: { projectId: string };
    res: { items: MotionStagedAsset[]; errors: MotionImportError[] };
  };
  'motion:commit-assets': {
    req: { projectId: string; items: MotionAssetCommit[] };
    res: { assets: MotionAsset[]; errors: MotionImportError[] };
  };
  'motion:cancel-import': {
    req: { projectId: string; importIds: string[] };
    res: void;
  };
  'motion:inspect-assets': {
    req: { projectId: string };
    res: Array<{ assetId: string; missing: boolean; hashMatches: boolean }>;
  };
  'motion:relink-asset': {
    req: { projectId: string; assetId: string };
    res: {
      assetId: string;
      path: string;
      hash: string;
      byteSize: number;
      mimeType: string;
      matches: boolean;
    } | null;
  };
  'motion:reveal-asset': {
    req: { projectId: string; assetId: string };
    res: void;
  };
  'motion:clean-unused-assets': {
    req: { projectId: string };
    res: { directories: number; bytes: number };
  };
  // Remote catalog: bytes are downloaded once, then staged and committed like a local import.
  'motion:search-remote-assets': {
    req: {
      provider: MotionRemoteProviderId;
      query: string;
      kind: MotionRemoteAssetKind;
      limit?: number;
    };
    res: {
      hits: MotionRemoteAssetHit[];
      total: number;
      providerCredit: string;
    };
  };
  'motion:remote-asset-variants': {
    req: {
      provider: MotionRemoteProviderId;
      assetId: string;
      kind: MotionRemoteAssetKind;
    };
    res: {
      variants: MotionRemoteVariant[];
      license: string;
      attribution?: string;
      pageUrl: string;
      providerCredit: string;
    };
  };
  'motion:import-remote-assets': {
    req: {
      projectId: string;
      provider: MotionRemoteProviderId;
      assetId: string;
      kind: MotionRemoteAssetKind;
      variantId: string;
      requestId?: string;
    };
    res: MotionRemoteImportResult;
  };
  'motion:cancel-remote-import': { req: { requestId: string }; res: void };
  'motion:remote-import-progress': { data: MotionRemoteProgress };
  // Local model library: pre-installed GLB models shipped with the app.
  'motion:list-local-models': { req: void; res: MotionLocalModelEntry[] };
  'motion:import-local-model': {
    req: { projectId: string; modelId: string };
    res: { items: MotionStagedAsset[]; errors: MotionImportError[] };
  };
  'motion:worldbuilder-build': {
    req: WorldbuilderBuildInput;
    res: WorldbuilderBuildOutput;
  };
  'motion:worldbuilder-preview': {
    req: Omit<WorldbuilderBuildInput, 'projectId'>;
    res: WorldbuilderPreviewOutput;
  };
  'motion:worldbuilder-create-project': {
    req: Omit<WorldbuilderBuildInput, 'projectId'> & { name: string };
    res: {
      projectId: string;
      path: string;
      stats: WorldbuilderBuildOutput['stats'];
      dataSource: WorldbuilderBuildOutput['dataSource'];
      fallbackMessage?: string;
    };
  };
  'motion:worldbuilder-pick-file': {
    req: { kind: 'geo' | 'dem' };
    res: { path: string } | null;
  };
  'motion:worldbuilder-tile': {
    req: { z: number; x: number; y: number };
    res: string | null;
  };
  'motion:worldbuilder-geocode': {
    req: { query: string };
    res: Array<{ label: string; lat: number; lon: number; bbox?: GeoBBox }>;
  };
  'motion:changed': void;
  'motion:document-changed': {
    data: {
      projectId?: string;
      document: MotionDocument;
      baseRevision: number;
      persisted: boolean;
    };
  };

  // ── Nova Trace (2D vector motion) ──────────────────────────────────────────
  'trace:list-projects': {
    req: { includeMissing?: boolean } | void;
    res: { projects: TraceProjectSummary[] };
  };
  'trace:create-project': {
    req: { name: string; templateId?: string; width?: number; height?: number };
    res: { projectId: string; path: string };
  };
  'trace:open-project': { req: { projectId: string }; res: TraceOpenResult };
  'trace:package-for-showcase': {
    req: { projectId: string };
    res: {
      project: TraceProject;
      revision: number;
      bundledMediaCount: number;
      unresolvedMedia: string[];
    };
  };
  'trace:save-project': {
    req: { projectId: string; project: TraceProject; expectedRevision: number };
    res: { revision: number; savedAt: string };
  };
  'trace:rename-project': {
    req: { projectId: string; name: string };
    res: { name: string };
  };
  'trace:delete-project': {
    req: { projectId: string };
    res: { deleted: boolean };
  };
  'trace:reveal-project': { req: { projectId: string }; res: void };
  'trace:generate-template-thumbnail': {
    req: { templateId: string };
    res: { thumbnailSvg: string | null; error?: string };
  };
  'trace-svg-animation:chat': {
    req: {
      sessionId: string;
      messages: UIMessage[];
      context: SvgAnimationRequest;
    };
    res: void;
  };
  'trace-svg-animation:abort': {
    req: { sessionId?: string } | void;
    res: void;
  };
  'trace-svg-animation:stream-chunk': { data: string };
  'trace-svg-animation:stream-done': { data: { sessionId: string } };
  'trace-svg-animation:stream-error': {
    data: { sessionId: string; error: string };
  };
  'trace-svg-animation:stream-fallback': { data: { sessionId: string } };
  'trace-svg-animation:proposal': {
    data: { sessionId: string; plan: TraceAnimationPlan };
  };
  'trace-surface-generation:chat': {
    req: {
      sessionId: string;
      messages: UIMessage[];
      context: SurfaceGenerationRequest;
    };
    res: void;
  };
  'trace-surface-generation:abort': {
    req: { sessionId?: string } | void;
    res: void;
  };
  'trace-surface-generation:stream-chunk': { data: string };
  'trace-surface-generation:stream-done': { data: { sessionId: string } };
  'trace-surface-generation:stream-error': {
    data: { sessionId: string; error: string };
  };
  'trace-surface-generation:stream-fallback': { data: { sessionId: string } };
  'trace-surface-generation:proposal': {
    data: { sessionId: string; proposal: SurfaceGenerationProposal };
  };
  /** Emitted the moment proposeSurface stages a valid proposal. */
  'trace-surface-generation:staged': {
    data: { sessionId: string; proposal: SurfaceGenerationProposal };
  };
  /** Emitted after a completed proposal has been persisted. */
  'trace-surface-generation:saved': {
    data: { sessionId: string; surface: TraceSurfaceSummary };
  };
  'trace-surface-generation:list': {
    req: { limit?: number };
    res: { surfaces: TraceSurfaceSummary[] };
  };
  'trace-surface-generation:load': {
    req: { id: string };
    res: { proposal: SurfaceGenerationProposal | null };
  };
  'trace-surface-generation:delete': {
    req: { id: string };
    res: { ok: boolean };
  };
  'trace:changed': void;
  'trace:playback-loop': { data: { projectId: string; looping: boolean } };
  /**
   * Synthesize voiceover for narration lines. One TTS asset per line, returned
   * with the measured duration that drives the timeline.
   */
  'trace:narration-generate': {
    req: {
      lines: Array<{ id?: string; text: string }>;
      provider?: TtsProviderId;
      voiceId?: string;
      projectId?: string;
    };
    res:
      | {
          lines: Array<{
            id?: string;
            text: string;
            ttsAssetId: string;
            durationMs: number;
          }>;
          warnings: string[];
          provider: TtsProviderId;
        }
      | { error: string };
  };
  /** Per-line synthesis progress for the narration dialog. */
  'trace:narration-progress': {
    data: { completed: number; total: number; lineId?: string };
  };

  // ── Trace video export (hidden render window) ─────────────────────────────
  /** Run a video export job. Chunks and progress come from the render window. */
  'trace:export-start': {
    req: {
      projectId: string;
      project: TraceProject;
      presetId: string;
      outputPath: string;
    };
    res: {
      jobId: string;
      outputPath: string;
      frameCount: number;
      settings: TraceExportSettings;
    };
  };
  'trace:pick-export-path': {
    req: { projectName: string; presetId?: string };
    res: { path: string } | null;
  };
  'trace:reveal-export': { req: { path: string }; res: void };
  'trace:export-cancel': { req: { jobId: string }; res: void };
  'trace:export-progress': { data: TraceRenderProgress };
  'trace:export-cancel-requested': { data: { jobId: string } };
  'trace:export-job': { req: { jobId: string }; res: TraceRenderJobPayload };
  'trace:export-chunk': {
    req: { jobId: string; data: Uint8Array; position: number };
    res: void;
  };
  'trace:export-report': {
    req: {
      jobId: string;
      phase: 'prepare' | 'render' | 'finalize';
      frame?: number;
    };
    res: TraceRenderProgress;
  };
  'trace:export-complete': {
    req: { jobId: string };
    res: { outputPath: string };
  };
  'trace:export-failed': { req: { jobId: string; message: string }; res: void };
  // Export: the editor starts/cancels; the hidden render window reports chunks.
  'motion:export-start': {
    req: {
      projectId: string;
      document: MotionDocument;
      presetId: string;
      range: { start: number; end: number; sequence?: boolean };
      outputPath: string;
      pathToken: string;
    };
    res: {
      jobId: string;
      outputPath: string;
      frameCount: number;
      settings: import('../../lib/motion/export/presets').MotionExportSettings;
    };
  };
  'motion:pick-export-path': {
    req: { projectName: string; presetId: string };
    res: { path: string; token: string } | null;
  };
  'motion:reveal-export': { req: { path: string }; res: void };
  'motion:export-cancel': { req: { jobId: string }; res: void };
  'motion:export-progress': {
    data: import('../motion/render-jobs').MotionRenderProgress;
  };
  'motion:export-cancel-requested': { data: { jobId: string } };
  'motion:export-job': {
    req: { jobId: string };
    res: import('../../lib/motion/export/protocol').MotionRenderJobPayload;
  };
  'motion:export-chunk': {
    req: { jobId: string; data: Uint8Array; position: number };
    res: void;
  };
  'motion:export-report': {
    req: {
      jobId: string;
      phase: 'preflight' | 'prepare' | 'render' | 'finalize';
      frame?: number;
    };
    res: import('../motion/render-jobs').MotionRenderProgress;
  };
  'motion:export-complete': {
    req: { jobId: string };
    res: { outputPath: string };
  };
  'motion:export-failed': {
    req: { jobId: string; message: string };
    res: void;
  };
  'motion:preview-frame': {
    req: { jobId: string; data: Uint8Array; width: number; height: number };
    res: void;
  };

  // OpenCode-powered coding Builder
  /** Inspect the registered local OpenCode service without starting/stopping it. */
  'builder:connection-status': {
    req: void;
    res: BuilderConnectionStatus;
  };
  // OpenCode installation + plugin management
  'opencode:detect': {
    req: void;
    res: import('../../main/opencode/detection').OpenCodeDetection;
  };
  'opencode:open-install-page': {
    req: void;
    res: void;
  };
  'opencode:register-plugin': {
    req: { mode: 'bundled' | 'published'; resourcePath?: string };
    res: import('../../main/opencode/registration').RegistrationResult;
  };
  'opencode:unregister-plugin': {
    req: { entry: string };
    res: import('../../main/opencode/registration').RegistrationResult;
  };
  'opencode:registered-plugins': {
    req: void;
    res: string[];
  };
  /**
   * Resolve a chosen folder to a canonical git repository and describe it.
   * Throws (rejects) with a user-facing message when it is not usable.
   */
  'builder:workspace-validate': {
    req: { directory: string };
    res: BuilderWorkspace;
  };
  /** Project-scoped codebases, separate from the legacy single repo_path. */
  'builder:code-projects:list': {
    req: { projectId: string };
    res: CodeProject[];
  };
  'builder:code-projects:register': {
    req: { projectId: string; directory: string };
    res: CodeProject;
  };
  'builder:code-projects:provision': {
    req: {
      projectId: string;
      parentDirectory: string;
      name: string;
      source: 'created' | 'clone';
      remoteUrl?: string;
    };
    res: CodeProject;
  };
  'builder:code-projects:index': {
    req: { codeProjectId: string };
    res: { indexedFiles: number; indexedChunks: number; skippedFiles: number };
  };
  'builder:code-projects:delete': {
    req: { codeProjectId: string };
    res: boolean;
  };
  /**
   * Create an OpenCode session bound to an explicit workspace directory.
   * The directory is re-validated here; a session is never created against
   * OpenCode's ambient default location.
   */
  'builder:session-create': {
    req: {
      directory: string;
      runInSandbox?: boolean;
      remoteUrl?: string;
      /** ACP agent id to use for this session; defaults to the saved choice. */
      agentId?: string;
    };
    res: BuilderSessionStart;
  };
  /** Discover the ACP agents installed on this machine. */
  'builder:acp-agents': {
    req: void;
    res: AcpAgentAvailability[];
  };
  /** Re-attach state for the active session (identity, workspace, event buffer). */
  'builder:session-state': { req: void; res: BuilderSessionState };
  /** Submit one coding prompt to the active session. Streams over `builder:session-event`. */
  'builder:prompt': { req: { text: string }; res: void };
  /** Available models and the active session's model, from its OpenCode project. */
  'builder:models': {
    req: void;
    res: { models: BuilderModelOption[]; selected: BuilderModelOption | null };
  };
  /** Change the active session's model for subsequent turns. */
  'builder:model-select': {
    req: { providerID: string; modelID: string };
    res: void;
  };
  /** Abort the in-flight coding turn (the kill switch). */
  'builder:abort': { req: void; res: void };
  /** Submit a response to a Builder-owned permission request. */
  'builder:permission-reply': {
    req: { requestId: string; decision: 'once' | 'always' | 'reject' };
    res: void;
  };
  /** Submit or cancel a Builder-owned OpenCode form. */
  'builder:form-reply': {
    req: {
      formId: string;
      answer?: Record<string, string | number | boolean | string[]>;
      cancel?: boolean;
    };
    res: void;
  };
  /** Normalized live events for the active Builder-owned session. */
  'builder:session-event': BuilderSessionEvent;
  /**
   * Disconnect: release the active session without deleting its worktree or
   * persisted context, so `builder:session-state` can re-attach later.
   */
  'builder:session-detach': { req: void; res: void };
  /** Discard: stop the active session and delete its isolated worktree. */
  'builder:session-stop': { req: void; res: void };
  /**
   * Start a preview process Qeda owns, in the *active session's* workspace.
   * The directory is not a parameter: it is always the workspace main already
   * validated, so the renderer cannot point a spawn at an arbitrary repo.
   */
  'builder:preview-start': {
    req: { script?: string; command?: string } | void;
    res: BuilderPreviewStatus;
  };
  /** Stop the Qeda-owned preview process (never a detected one). */
  'builder:preview-stop': { req: void; res: BuilderPreviewStatus };
  /** Current preview state — the re-attach snapshot after a route change. */
  'builder:preview-status': { req: void; res: BuilderPreviewStatus };
  /** Open a preview URL in the user's own browser. */
  'builder:preview-open': { req: { url: string }; res: void };
  /** Fired on every preview state change (log lines included). */
  'builder:preview-changed': BuilderPreviewStatus;
  /**
   * A sandbox session ended but its captured patch could not be applied to the
   * local repository. `savedPath` points at the preserved patch file so the
   * user can apply it manually.
   */
  'builder:sandbox-patch-failed': { error: string; savedPath?: string };
  /**
   * Walk the active session's workspace directory and return a tree of files
   * that are tracked or untracked by git (i.e., not in .gitignore).
   * Returns an empty array when no session is bound.
   */
  'builder:workspace-files': { req: void; res: BuilderFileNode[] };
  /**
   * Return git diff --numstat + unified diff for every changed file in the
   * active session's workspace. Returns an empty array when there are no
   * changes or no session is bound.
   */
  'builder:workspace-changes': { req: void; res: BuilderFileChange[] };
  /**
   * Read a single file from the active workspace.
   * `filePath` is relative to the workspace root. Throws when the path
   * traverses outside the workspace or the file is binary.
   */
  'builder:workspace-file-read': {
    req: { filePath: string };
    res: { content: string; language?: string; truncated: boolean };
  };
  /**
   * Write an edited document back to the active workspace. Existing regular
   * files only; the write is atomic and refuses paths outside the workspace,
   * symlinks, binary content, and files too large to have been read in full.
   */
  'builder:workspace-file-write': {
    req: { filePath: string; content: string };
    res: { bytes: number };
  };
  /** Show a workspace file in the OS file manager (Finder/Explorer/portal). */
  'builder:workspace-file-reveal': {
    req: { filePath: string };
    res: void;
  };
  /**
   * Apply all agent changes from the worktree to the source repository's
   * working tree. The user still commits manually. Returns the list of
   * affected paths.
   */
  'builder:changes-keep': { req: void; res: { paths: string[] } };
  /**
   * Reset the worktree to HEAD, discarding all agent changes. Does not
   * remove the worktree — the session can continue.
   */
  'builder:changes-discard': { req: void; res: void };

  // Builder session management
  'builder:sessions:list': {
    req: void;
    res: BuilderSessionHistoryEntry[];
  };
  'builder:sessions:restore': {
    req: { id: string };
    res: BuilderSessionState;
  };
  'builder:sessions:delete': {
    req: { id: string; deleteWorktree?: boolean };
    res: boolean;
  };
  'builder:sessions:focus': {
    req: { id: string };
    res: void;
  };
  'builder:worktrees:list': { req: void; res: BuilderWorktreeEntry[] };
  'builder:worktrees:cleanup': { req: { path: string }; res: boolean };
  'builder:sessions:active-list': {
    req: void;
    res: BuilderActiveSessionSummary[];
  };
  'builder:sessions:changed': { data: void };

  // Session management
  'sessions:list': {
    req: { projectId?: string | null } | void;
    res: Session[];
  };
  'sessions:create': {
    req: { title?: string; projectId?: string | null };
    res: Session;
  };
  'sessions:delete': { req: { id: string }; res: boolean };
  'sessions:rename': { req: { id: string; title: string }; res: void };
  'sessions:set-project': {
    req: { id: string; projectId: string | null };
    res: void;
  };
  /** Create a session row with a caller-chosen id (idempotent). */
  'sessions:ensure': {
    req: { id: string; title?: string; projectId?: string | null };
    res: void;
  };
  'sessions:messages': { req: { id: string }; res: UIMessage[] };
  /** Load a single session row, including its persisted workspace context. */
  'sessions:get': { req: { id: string }; res: Session | null };
  /**
   * Persist (or clear) the workspace binding of a session: the page or notebook
   * the conversation is about. Stored as opaque JSON so the `ChatContext` shape
   * can evolve without a migration.
   */
  'sessions:set-context': {
    req: { id: string; contextJson: string | null };
    res: void;
  };
  /** Persist the renderer's reconstructed conversation (upsert by message id). */
  'sessions:save-messages': {
    req: { sessionId: string; messages: UIMessage[] };
    res: void;
  };
  /**
   * A session was created, renamed, deleted, or moved between projects.
   *
   * Needed because the rail reads sessions in two places — the main menu's
   * recents list and the ChatMenu conversation list — and both show the same
   * rows; without this a deleted conversation stays on screen until something
   * forces a remount. Same broadcast shape as `projects:changed`.
   */
  'sessions:changed': void;

  // Settings
  'settings:get': {
    req: void;
    res: Omit<AppSettings, 'providers' | 'serviceKeys'> & {
      terminal: TerminalSettings;
      providers: Record<
        string,
        {
          apiKey?: boolean;
          apiKeySource?: 'settings' | 'environment';
          baseURL?: string;
        }
      >;
      /** Which external services have a key set (never the value itself). */
      serviceKeysSet: Record<string, boolean>;
      /** True once first-launch onboarding has been finished or skipped. */
      onboardingCompleted: boolean;
      /** True once the first-launch spotlight tour has been completed or skipped. */
      spotlightTourCompleted: boolean;
      /** Which agent runtime powers Builder coding turns. */
      builderEngine: BuilderEngine;
      /**
       * Configured MCP server list. Secret values in env/headers are stripped
       * (the renderer only needs names and enabled flags for display; keys are
       * never sent over IPC).
       */
      mcpServers: Array<
        Omit<McpServerSettings, 'env' | 'headers'> & {
          /** True when any env value is set (never the values themselves). */
          hasEnv: boolean;
          /** True when any header value is set (never the values themselves). */
          hasHeaders: boolean;
        }
      >;
    };
  };

  'settings:save': { req: Partial<AppSettings>; res: void };
  'skills:list': { req: void; res: SkillSummary[] };
  'skills:get': { req: { id: string }; res: SkillPackage };
  'skills:save': {
    req: { id: string; markdown: string; enabled?: boolean; copilots?: SkillCopilot[] };
    res: SkillSummary;
  };
  'skills:delete': { req: { id: string }; res: void };
  'skills:resource:save': { req: { id: string; path: string; content: string }; res: string[] };
  'skills:resource:delete': { req: { id: string; path: string }; res: string[] };
  'skills:resource:get': { req: { id: string; path: string }; res: string };
  /**
   * Settings were written — re-read them.
   *
   * Needed because the readouts that display the active provider/model live in
   * components that mounted long before the Settings dialog opened (the sidebar
   * footer, the composer indicator), so a local state update inside the dialog
   * cannot reach them. Same broadcast shape as `projects:changed`.
   */
  'settings:changed': void;
  /**
   * Record the project the user is working in, so a fresh launch restores it.
   *
   * Separate from `settings:save` on purpose: that channel is the Settings
   * dialog's, and it saves per-section with a merge that would drag unrelated
   * provider state along. The active project is set by a sidebar click, not by
   * the dialog, and should not require opening Settings.
   *
   * Pass `null` with `explicitlyAllProjects` to persist a deliberate global
   * choice. A plain null clears a stale/automatic default and permits relaunch
   * default selection.
   */
  'settings:set-active-project': {
    req: { projectId: string | null; explicitlyAllProjects?: boolean };
    res: void;
  };
  /**
   * Return the Hugging Face access token from the main process environment.
   * The renderer (browser environment) cannot read process.env, so Transformers.js
   * never gets the Authorization header. This channel bridges the gap.
   */
  'settings:get-hf-token': { req: void; res: string | null };
  /**
   * Return the list of downloaded offline model ids (Transformers.js).
   * Used by the offline provider to populate the model dropdown in Settings.
   */
  'offline-models:list': { req: void; res: string[] };

  /**
   * Fetch aggregated usage and cost data for the AI & Usage Settings dashboard.
   * Returns spend by time range (session/today/week/month), by provider/model,
   * and free-tier quota tracking.
   */
  'usage:dashboard-data': {
    req: { sessionId: string };
    res: {
      currentSession: {
        totalTokens: number;
        totalCost: number;
        turnCount: number;
        agentDistribution: Record<string, number>;
      };
      today: {
        totalTokens: number;
        totalCost: number;
        turnCount: number;
      };
      week: {
        totalTokens: number;
        totalCost: number;
        turnCount: number;
      };
      month: {
        totalTokens: number;
        totalCost: number;
        turnCount: number;
      };
      byProvider: Array<{
        provider: string;
        model: string;
        tokens: number;
        cost: number;
        percentage: number;
      }>;
      pricingReference: Array<{
        provider: string;
        model: string;
        inputPrice: number;
        outputPrice: number;
      }>;
      quotaTracking: {
        groq: { used: number; limit: number; type: 'requests'; period: 'day' };
        openrouter: {
          used: number;
          limit: number;
          type: 'requests';
          period: 'day';
        };
      };
    };
  };

  /**
   * Fetch context-window diagnostics for `/tools/diagnostics`.
   * `sessionId` is optional: when omitted, the most recently updated chat
   * session is used, or a clean empty snapshot is returned if none exist.
   */
  'diagnostics:context-state': {
    req: { sessionId?: string } | void;
    res: ContextDiagnosticsData;
  };

  /**
   * Start a ChatGPT OAuth sign-in flow: opens the browser, waits for the
   * local callback, exchanges the code for tokens, and persists them.
   */
  'chatgpt:signin': {
    req: ChatGPTSignInOptions;
    res: ChatGPTStatus;
  };
  /** Safe account labels and sign-in state; no OAuth credentials cross IPC. */
  'chatgpt:status': {
    req: void;
    res: ChatGPTStatus;
  };
  /** Revoke and sign out one ChatGPT registration. */
  'chatgpt:signout': {
    req: { accountId?: string };
    res: { revocationConfirmed: boolean };
  };
  /** Set the ChatGPT registration used for models and inference. */
  'chatgpt:select-account': { req: { accountId: string }; res: ChatGPTStatus };
  /** Open the official ChatGPT usage and app-management page. */
  'chatgpt:open-usage': { req: void; res: void };
  /** Persist dismissal of the first-time plan-use confirmation. */
  'chatgpt:mark-plan-welcome-seen': { req: void; res: ChatGPTStatus };

  // ── MCP server management ─────────────────────────────────────────────────
  /**
   * Return live connection status (connected/connecting/error/disabled) and
   * discovered tool counts for all configured MCP servers.
   * The Local Builder agent must be active for statuses to be live; otherwise
   * the manager performs a lightweight on-demand probe.
   */
  'mcp:statuses': { req: void; res: McpServerStatus[] };
  /**
   * One-off probe: connects to a specific server config, retrieves tools, and
   * immediately tears the connection down. Used by the Settings dialog's
   * "Test connection" action. Resolves with success=false (not rejects) on
   * connectivity errors.
   */
  'mcp:test-server': { req: McpServerSettings; res: McpTestResult };
  /**
   * Close all active MCP connections and reconnect enabled servers using the
   * latest settings. Called after saving a changed MCP server list.
   */
  'mcp:reload': { req: void; res: { activeCount: number } };

  // Providers
  'providers:list': { req: void; res: ProviderInfo[] };
  /** Live `/models` lookup, with account-specific labels when available. */
  'providers:models': {
    req: { providerId: string };
    res: {
      models: string[];
      modelLabels?: Record<string, string>;
      error?: string;
    };
  };
  /**
   * Vision-capable models currently available (keyed providers + installed
   * Ollama vision models), best first. What automatic vision selection picks
   * when `blender.visionModel` is unset.
   */
  'vision-models:list': { req: void; res: VisionModelSelection[] };

  // ── Ollama Local Models ─────────────────────────────────────────────────────
  /** Check if Ollama server is running and reachable. */
  'ollama:check-connection': {
    req: { baseURL?: string };
    res: { isRunning: boolean; error?: string };
  };
  /** List all locally installed Ollama models. */
  'ollama:list-models': {
    req: { baseURL?: string };
    res: { models: string[]; error?: string };
  };
  /** Get setup instructions for Ollama. */
  'ollama:get-setup-instructions': {
    req: void;
    res: string;
  };
  /** Check if Ollama is installed on the system. */
  'ollama:is-installed': {
    req: void;
    res: boolean;
  };
  /** Get the installed Ollama version. */
  'ollama:get-version': {
    req: void;
    res: string | null;
  };
  /** Start the Ollama server. */
  'ollama:start-server': {
    req: void;
    res: { success: boolean; pid?: number; error?: string; message?: string };
  };
  /** Pull (download) a model from Ollama registry. */
  'ollama:pull-model': {
    req: { modelId: string };
    res: {
      success: boolean;
      modelId?: string;
      progress?: string;
      error?: string;
    };
  };
  /** Get currently running Ollama models. */
  'ollama:get-running': {
    req: void;
    res: string[];
  };
  /** Stop a running Ollama model. */
  'ollama:stop-model': {
    req: { modelId: string };
    res: boolean;
  };

  // External services (search, scrape, docs, images, speech)
  /** Status of each registered external service, including whether a key is set. */
  'services:list': { req: void; res: ServiceStatus[] };

  // ── Serper Resource Search & Download ───────────────────────────────────────
  'serper:search-images': {
    req: {
      query: string;
      count?: number;
      formatFilter?: ImageFormatFilter;
      country?: string;
    };
    res: {
      success: boolean;
      total: number;
      images: SerperImage[];
      error?: string;
    };
  };
  'serper:download-asset': {
    req: {
      url: string;
      projectId?: string;
      studioTakeId?: string;
      filename?: string;
      targetFolder?: string;
      overwrite?: boolean;
    };
    res: DownloadResourceResult;
  };

  // Tools
  'tools:list': { req: void; res: ToolInfo[] };
  /**
   * Execute a tool directly from the renderer.
   * Tools listed in `toolApprovalPolicy` prompt the user for confirmation in
   * the main process before running.
   */
  'tools:execute': {
    req: { toolName: string; params: Record<string, unknown> };
    res: unknown;
  };

  // ── Workspace ─────────────────────────────────────────────────────────────
  'notebooks:list': { req: void; res: Notebook[] };
  'notebooks:create': {
    req: {
      title: string;
      description?: string;
      icon?: string;
      projectId?: string | null;
    };
    res: Notebook;
  };
  'notebooks:update': {
    req: {
      id: string;
      title?: string;
      description?: string;
      icon?: string;
      project_id?: string | null;
    };
    res: void;
  };
  'notebooks:delete': { req: { id: string }; res: void };

  'pages:list': { req: { notebookId?: string }; res: Page[] };
  'pages:recent': { req: { limit?: number }; res: RecentPage[] };
  'pages:get': { req: { id: string }; res: PageDetail | null };
  'pages:create': {
    req: { notebookId: string; title: string; parentPageId?: string | null };
    res: Page;
  };
  'pages:rename': { req: { id: string; title: string }; res: void };
  'pages:move': {
    req: { id: string; parentPageId: string | null; notebookId?: string };
    res: void;
  };
  'pages:delete': { req: { id: string }; res: void };
  /** Save the block list produced by the editor (single write choke point). */
  'pages:save-blocks': {
    req: { id: string; blocks: Block[]; title?: string };
    res: void;
  };
  'pages:search': { req: { query: string; limit?: number }; res: SearchHit[] };
  'pages:restore-version': { req: { versionId: string }; res: boolean };
  'workspace:tags': { req: void; res: { name: string; count: number }[] };
  /**
   * A notebook or page was created, renamed, moved, re-scoped or deleted.
   *
   * Broadcast so every surface showing a knowledge tree — the rail, the page
   * breadcrumb, the project dialog's notebook picker — refetches. Same shape as
   * `projects:changed`. Deliberately NOT emitted for `pages:save-blocks`:
   * typing autosaves every 800 ms and the tree does not depend on page bodies.
   */
  'workspace:changed': void;

  // ── Research ──────────────────────────────────────────────────────────────
  'research:trace': { req: { runId: string }; res: ResearchTrace | null };
  'research:list': {
    req: { pageId?: string; notebookId?: string };
    res: ResearchRun[];
  };
  /** File a completed run's report as a page in (or near) its target notebook. */
  'research:to-page': {
    req: {
      runId: string;
      notebookId?: string;
      parentPageId?: string | null;
      title?: string;
    };
    res: Page | null;
  };

  // ── Agent chat (streaming via IPC event emitter) ──────────────────────────
  'agent:chat': {
    req: {
      sessionId: string;
      messages: UIMessage[];
      context?: ChatContext;
      /**
       * Declared operating mode. Omitted for free-form chat, where the
       * main-side heuristic still infers one from the message text.
       */
      intent?: AgentIntent;
    };
    res: void;
  };

  // Streamed events pushed from main → renderer during a chat turn
  'agent:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'agent:stream-done': { sessionId: string };
  'agent:stream-error': {
    error: string;
    code?: string;
    action?: 'manage-chatgpt-usage';
  };
  /**
   * The user stopped the turn. Separate from `agent:stream-error` so the UI can
   * return to a ready composer instead of showing a red failure card.
   */
  'agent:stream-cancelled': { sessionId: string };
  /** The active provider could not serve the turn; another one took over. */
  'agent:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Abort the in-flight chat turn (the kill switch), scoped to one session. */
  'agent:abort': { req: { sessionId?: string } | void; res: void };
  /** Pushed when the agent creates or updates its plan. */
  'agent:plan-event': { data: AgentPlanEvent };

  /**
   * Context window is at warning level (80–95% full).
   * Proceeding, but suggest pruning or model switch.
   */
  'agent:context-warning': {
    sessionId: string;
    estimatedTokens: number;
    contextWindow: number | null;
    fillPercentage: number;
    recommendation?: string;
  };

  /**
   * Context window exceeds safe limit (>95% full).
   * Request has been blocked.
   */
  'agent:context-critical': {
    sessionId: string;
    estimatedTokens: number;
    contextWindow: number | null;
    fillPercentage: number;
    recommendation?: string;
  };

  /**
   * Prune old messages from a conversation to bring context window below threshold.
   * Returns the pruned message count and token savings.
   */
  'agent:prune-context': {
    req: {
      sessionId: string;
      targetFillPercentage: number; // Target fill % (e.g., 60%)
      strategy?: 'trim' | 'summarize'; // Defaults to 'trim' (zero-cost FIFO)
    };
    res: {
      messagesBefore: number;
      messagesAfter: number;
      tokensSaved: number;
      strategy: 'trim' | 'summarize' | 'none';
    };
  };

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

  // ── Projects (the productivity spine) ────────────────────────────────────────
  'projects:list': {
    req: { status?: ProjectStatus; includeArchived?: boolean } | void;
    res: Project[];
  };
  'projects:rollups': {
    req: { status?: ProjectStatus; includeArchived?: boolean } | void;
    res: ProjectRollup[];
  };
  'projects:get': { req: { id: string }; res: Project | null };
  /**
   * The project detail page in one read: rollup, trailing focus trend, recent
   * tasks, and adjacent-work counts. `days` defaults to 14 in main.
   */
  'projects:overview': {
    req: { id: string; days?: number };
    res: ProjectOverview | null;
  };
  'projects:create': {
    req: {
      name: string;
      description?: string;
      status?: ProjectStatus;
      color?: string;
      icon?: string;
      deadline?: number | null;
      repo_path?: string | null;
      notebook_id?: string | null;
    };
    res: Project;
  };
  'projects:update': {
    req: { id: string } & Partial<
      Pick<
        Project,
        | 'name'
        | 'description'
        | 'status'
        | 'color'
        | 'icon'
        | 'deadline'
        | 'repo_path'
        | 'notebook_id'
        | 'sort_order'
      >
    >;
    res: void;
  };
  /** Delete a project; its tasks are re-homed to the Inbox. */
  'projects:delete': { req: { id: string }; res: boolean };
  /**
   * Delete a project with per-category disposal instructions.
   * Each option value is a disposal action:
   * - `'inbox'` → re-home to the Inbox
   * - `'detach'` → set `project_id = NULL`
   * - `'delete'` → permanently remove rows
   * - `{ migrate: string }` → re-home to another project by id
   */
  'projects:delete-with-options': {
    req: {
      id: string;
      options: {
        tasks?: string | { migrate: string };
        documents?: string | { migrate: string };
        studioTakes?: string | { migrate: string };
        terminalSessions?: string | { migrate: string };
        chatSessions?: string | { migrate: string };
        researchRuns?: string | { migrate: string };
        soundLabSessions?: string | { migrate: string };
        codeProjects?: string | { migrate: string };
        knowledgePages?: string | { migrate: string };
      };
    };
    res: boolean;
  };
  /** Persist a manual project order, e.g. after a drag. `sort_order` = index. */
  'projects:reorder': { req: { orderedIds: string[] }; res: void };
  /** A project was created/updated/deleted — re-fetch.
   *  Declared as an event (no req/res). */
  'projects:changed': void;

  // ── Project file browser ────────────────────────────────────────────────────
  /**
   * The project's scan roots and per-source counts. Returns immediately so the
   * rail paints while the first catalog scan is still running.
   */
  'project-files:roots': {
    req: { projectId: string };
    res: ProjectFileRootsInfo;
  };
  /**
   * One page of the catalog. Triggers a scan when the catalog is stale; pass
   * `refresh` to force one.
   */
  'project-files:list': {
    req: {
      projectId: string;
      source?: ProjectFileSource;
      /** Restrict to one scan root (`repo`, `code:<id>`, `assets`). */
      rootKey?: string;
      /** Relative folder to browse; omit for a flat, searchable list. */
      directory?: string | null;
      kind?: ProjectFileKind;
      /** Restrict to these filename extensions, without the leading dot. */
      extensions?: string[];
      query?: string;
      includeMissing?: boolean;
      limit?: number;
      offset?: number;
      refresh?: boolean;
    };
    res: ProjectFileListResult;
  };
  /** UTF-8 preview of one catalogued text or SVG file, capped in size. */
  'project-files:read-text': {
    req: { projectId: string; fileId: string };
    res: ProjectFileTextResult;
  };
  /**
   * Inline one catalogued image as a `data:` URI so it can be embedded in a
   * document (e.g. a Trace `<image href>`) and survive export unchanged.
   */
  'project-files:read-data-url': {
    req: { projectId: string; fileId: string };
    res: ProjectFileDataUrlResult;
  };
  'project-files:reveal': {
    req: { projectId: string; fileId: string };
    res: boolean;
  };
  'project-files:open': {
    req: { projectId: string; fileId: string };
    res: boolean;
  };
  /** A catalog scan finished — refresh the open browser. */
  'project-files:changed': {
    data: { projectId: string; scannedAt: number; fileCount: number };
  };

  /** Prompt the user to select a directory on the local machine via native OS dialog. */
  'dialog:open-directory': {
    req: { defaultPath?: string; title?: string } | void;
    res: string | null;
  };

  // ── ADHD task manager ───────────────────────────────────────────────────────
  'tasks:list': {
    req: { status?: Task['status']; projectId?: string | null };
    res: Task[];
  };
  'tasks:get': { req: { id: string }; res: Task | null };
  'tasks:create': {
    req: Pick<Task, 'title'> &
      Partial<
        Pick<
          Task,
          | 'description'
          | 'priority'
          | 'due_at'
          | 'estimate_mins'
          | 'status'
          | 'project_id'
        >
      >;
    res: Task;
  };
  'tasks:update': {
    req: { id: string } & Partial<
      Pick<
        Task,
        | 'title'
        | 'description'
        | 'status'
        | 'priority'
        | 'due_at'
        | 'estimate_mins'
        | 'position'
        | 'project_id'
      >
    >;
    res: void;
  };
  'tasks:reorder': {
    req: {
      updates: Array<{
        id: string;
        status: Task['status'];
        position: number;
      }>;
    };
    res: void;
  };
  'tasks:delete': { req: { id: string }; res: void };
  /**
   * A task was created, updated, or deleted — re-fetch.
   * Mirrors `projects:changed` and `copilot:changed` so any surface
   * subscribed to this event stays consistent without polling.
   */
  'tasks:changed': void;
  'tasks:increment-pomodoro': { req: { id: string }; res: void };
  /** Ask the agent to suggest a prioritized task order. */
  'tasks:prioritize': {
    req: { projectId?: string | null } | void;
    res: { orderedIds: string[]; reasoning: string };
  };

  // ── Focus system · breakdown steps ──────────────────────────────────────────
  'tasks:steps-list': { req: { taskId: string }; res: TaskStep[] };
  'tasks:step-add': { req: { taskId: string; title: string }; res: TaskStep };
  'tasks:step-toggle': { req: { id: string; done: boolean }; res: void };
  'tasks:step-delete': { req: { id: string }; res: void };
  /** Step progress keyed by task id, for board badges. */
  'tasks:steps-progress': { req: void; res: Record<string, StepProgress> };

  // ── Focus system · time blocking ────────────────────────────────────────────
  'tasks:blocks-list': {
    req: { from?: number; to?: number; projectId?: string | null } | void;
    res: TaskBlockWithTask[];
  };
  'tasks:block-create': {
    req: {
      task_id?: string | null;
      project_id?: string | null;
      title?: string;
      start_at: number;
      end_at: number;
    };
    res: TaskBlock;
  };
  'tasks:block-update': {
    req: { id: string } & Partial<
      Pick<TaskBlock, 'title' | 'start_at' | 'end_at' | 'status' | 'project_id'>
    >;
    res: void;
  };
  'tasks:block-delete': { req: { id: string }; res: void };

  // ── Focus system · sessions & stats ─────────────────────────────────────────
  'focus:session-create': {
    req: {
      task_id?: string | null;
      kind?: FocusSession['kind'];
      planned_sec?: number;
      actual_sec?: number;
      completed?: boolean;
      started_at?: number;
      ended_at?: number | null;
      /** Distinct track ids heard during the phase, in first-play order. */
      track_ids?: string[];
    };
    res: FocusSession;
  };
  'focus:sessions-list': {
    req: { from?: number; to?: number } | void;
    res: FocusSession[];
  };
  'focus:stats': { req: void; res: FocusStats };
  // ── Gamification & Dopamine System ──────────────────────────────────────────
  'gamification:get-state': { req: void; res: GamificationState };
  'gamification:award-xp': {
    req: {
      amount: number;
      source: string;
      entityId?: string;
      /** One-shot award key; repeating it is a no-op. Omit for repeatable XP. */
      idempotencyKey?: string;
    };
    res: { state: GamificationState; leveledUp: boolean; awarded: boolean };
  };
  'gamification:use-shield': { req: void; res: GamificationState };
  'gamification:updated': { state: GamificationState; leveledUp: boolean };

  // ── Native Reminders & OS Notifications ─────────────────────────────────────
  'notifications:notify': {
    req: {
      title: string;
      body: string;
      silent?: boolean;
      /** Renderer path to open when the notification is clicked (just shows the window if absent). */
      navigateTo?: string;
    };
    res: boolean;
  };

  // ── AI focus copilot ────────────────────────────────────────────────────────
  /** Break a task into a checklist, persisting the steps. */
  'tasks:breakdown': {
    req: { taskId: string };
    res: { steps: TaskStep[]; note: string };
  };
  /** Turn a brain dump into real tasks, creating them. */
  'tasks:brain-dump': {
    req: { text: string; projectId?: string | null };
    res: { tasks: Task[]; note: string };
  };
  /** Propose (and persist) a realistic day of time blocks. */
  'tasks:plan-day': {
    req: {
      day?: number;
      workStartMin?: number;
      workEndMin?: number;
      projectId?: string | null;
    } | void;
    res: { blocks: TaskBlock[]; note: string };
  };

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
    res: import('../../lib/terminal-acp').CodingCliAvailability;
  };
  'terminal:acp-state': {
    req: { sessionId: string };
    res: import('../../lib/terminal-acp').AcpSessionSnapshot | null;
  };
  'terminal:acp-start': {
    req: {
      sessionId: string;
      provider: import('../../lib/terminal-acp').CodingCliProvider;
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
    event: import('../../lib/terminal-acp').AcpTerminalEvent;
  };

  // ── Raw PTY shell (Shell Mode & Shell Integration) ─────────────────────────
  /**
   * Spawn a new PTY shell. Returns the ptyId used for all subsequent calls.
   * The shell defaults to $SHELL or /bin/bash.
   */
  'pty:create': {
    req: {
      cols: number;
      rows: number;
      cwd?: string;
      shell?: string;
      sessionId?: string;
      enableShellIntegration?: boolean;
    };
    res: { ptyId: string };
  };
  /** Send input text/bytes to a running PTY. */
  'pty:write': {
    req: { ptyId: string; data: string };
    res: void;
  };
  /** Return the foreground command for a session's live PTY, if any. */
  'pty:session-command': {
    req: { sessionId: string };
    res: { command: string | null };
  };
  /** Notify the PTY of a terminal resize (columns × rows). */
  'pty:resize': {
    req: { ptyId: string; cols: number; rows: number };
    res: void;
  };
  /** Kill a PTY and clean up. */
  'pty:kill': {
    req: { ptyId: string };
    res: void;
  };

  // Streamed events pushed from PTY → renderer
  /** Output data chunk from the PTY process (raw bytes as UTF-8 string). */
  'pty:data': { ptyId: string; data: string };
  /** PTY process exited. */
  'pty:exit': { ptyId: string; exitCode: number };
  /** OSC 133 semantic command started in shell. */
  'pty:block-started': { ptyId: string; command: string; cwd?: string };
  /** OSC 133 semantic command completed with metadata. */
  'pty:block-completed': {
    ptyId: string;
    blockId: string;
    command: string;
    output: string;
    exitCode: number;
    durationMs: number;
    cwd?: string;
  };
  /** OSC 7 working directory change. */
  'pty:cwd-changed': { ptyId: string; cwd: string };
  /** PTY was automatically assigned to a newly created session on first command. */
  'pty:session-assigned': { ptyId: string; sessionId: string; title: string };

  // ── Document Studio (React-PDF document composer) ─────────────────────────
  /** List composed documents, optionally scoped by project. */
  'documents:list': {
    req: { projectId?: string | null } | void;
    res: PdfDocumentSummary[];
  };
  /** Retrieve a full composed document record by ID. */
  'documents:get': {
    req: { id: string };
    res: PdfDocumentRecord | null;
  };
  /** Create a new document directly from a template. */
  'documents:create': {
    req: {
      id: string;
      title: string;
      description: string;
      projectId?: string | null;
      templateId?: string;
      blocks: unknown[];
      settings: unknown;
      createdAt: number;
      updatedAt: number;
    };
    res: PdfDocumentRecord;
  };
  /** Save or update a document record. */
  'documents:save': {
    req: {
      id: string;
      projectId?: string | null;
      title: string;
      description?: string;
      templateId?: string;
      dataJson: string;
    };
    res: PdfDocumentRecord;
  };
  /** Delete a document by ID. */
  'documents:delete': {
    req: { id: string };
    res: boolean;
  };
  /** Export a document to a native PDF file on disk via save dialog. */
  'documents:export-file': {
    req: {
      id: string;
      format: 'pdf' | 'json';
      filename?: string;
      pdfBase64?: string;
      dataJson?: string;
    };
    res: { ok: boolean; filePath?: string; error?: string };
  };
  /** Use AI Copilot to generate a structured content block for a document. */
  'documents:ai-generate-block': {
    req: { prompt: string; blockType?: string; context?: string };
    res: { block: unknown; note?: string };
  };
  /** Broadcast when any document changes, created or deleted. */
  'documents:changed': void;

  // ── Studio (Showcase Video Generator & Recorder) ─────────────────────────
  /** List capture sources (screens and windows) via desktopCapturer. */
  'studio:list-sources': {
    req: { types?: ('screen' | 'window')[] } | void;
    res: Array<{
      id: string;
      name: string;
      thumbnailDataUrl: string;
      displayId?: string;
      appIcon?: string;
    }>;
  };
  /** List saved showcase takes, optionally scoped by project. */
  'studio:list-takes': {
    req: { projectId?: string | null; limit?: number; offset?: number } | void;
    res: StudioTakeSummary[];
  };
  /** Retrieve a full take record by ID. */
  'studio:get-take': {
    req: { id: string };
    res: StudioTake | null;
  };
  /** Save or update a showcase take record. */
  'studio:save-take': {
    req: {
      id: string;
      projectId?: string | null;
      title?: string;
      description?: string | null;
      sourceType?: 'screen' | 'window';
      sourceName?: string | null;
      durationMs?: number;
      videoPath?: string;
      audioPath?: string | null;
      mouseEventsPath?: string | null;
      cuts?: StudioCut[];
      zooms?: StudioZoom[];
      captions?: StudioCaption[];
      effects?: StudioEffect[];
      overlays?: StudioOverlay[];
      videoCrop?: StudioVideoCrop;
      styling?: StudioStyling;
      socialKit?: StudioSocialKit | null;
      mediaAssets?: StudioMediaAsset[];
      tracks?: StudioTrack[];
      scenes?: StudioScene[];
      activeSceneId?: string;
      sequence?: StudioSequence;
      tracePrograms?: StudioTake['tracePrograms'];
      motionPrograms?: StudioTake['motionPrograms'];
    };
    res: StudioTake;
  };
  /** Delete a showcase take by ID. */
  'studio:delete-take': {
    req: { id: string };
    res: boolean;
  };
  /** Start global mouse telemetry tracker. */
  'studio:start-mouse-tracker': {
    req: { takeId: string } | void;
    res: { ok: boolean };
  };
  /** Stop global mouse telemetry tracker and write event log. */
  'studio:stop-mouse-tracker': {
    req: { takeId: string };
    res: { ok: boolean; count: number; filePath: string };
  };
  /** Save recorded media blob chunks to a local video file. */
  'studio:save-recording-chunk': {
    req: {
      takeId: string;
      chunkBase64: string;
      /** Keep auxiliary camera footage in its own synchronized source file. */
      stream?: 'screen' | 'camera';
      isFirst?: boolean;
      isLast: boolean;
      mimeType?: string;
      durationMs?: number;
    };
    res: {
      ok: boolean;
      videoPath: string;
      /** Project-relative destination, or absolute for legacy takes. */
      relativePath?: string;
      projectId?: string;
      durationMs: number;
    };
  };
  /** Add a showcase project (or an external asset) to the project media pool. */
  'studio:archive-media': {
    req: {
      projectId?: string | null;
      sourcePath: string;
      fileName?: string;
      kind?: 'video' | 'audio' | 'image';
    };
    res: {
      path: string;
      absolutePath: string;
      projectId?: string;
      webPath?: string;
      copied: boolean;
      sizeBytes: number;
    };
  };
  /** Copy a generated TTS asset into a Showcase project's media pool. */
  'studio:import-tts-asset': {
    req: { assetId: string; projectId?: string | null };
    res: StudioMediaAsset;
  };
  /** Retrieve mouse telemetry events for a take. */
  'studio:get-mouse-events': {
    req: { takeId: string };
    res: MouseTrackerEvent[];
  };
  /** Run autonomous Magic Draft processing (silence trimming, kinetic zoom curves, captions). */
  'studio:process-draft': {
    req: { takeId: string; force?: boolean };
    res: StudioTake;
  };
  /** Generate AI Social Release Kit (changelog, tweet thread, release notes). */
  'studio:generate-social-kit': {
    req: { takeId: string };
    res: StudioSocialKit;
  };
  /** Prompt OS save dialog for showcase export. */
  'studio:prompt-save-dialog': {
    req: {
      takeId: string;
      format: 'mp4' | 'gif' | 'webm';
      defaultTitle?: string;
    };
    res: { canceled: boolean; filePath?: string };
  };
  /** Save a chunk of rendered showcase composition video for export. */
  'studio:save-rendered-chunk': {
    req: {
      takeId: string;
      chunkBase64?: string;
      chunk?: ArrayBuffer | Uint8Array;
      isFirst?: boolean;
      isLast: boolean;
    };
    res: { ok: boolean; filePath: string };
  };
  /** Prepares native media: probe, dense-GOP intermediate, filmstrip sprite, and audio peaks. */
  'studio:prep-media': {
    req: { takeId: string; force?: boolean };
    res: {
      ok: boolean;
      probe?: StudioMediaProbe | null;
      optimizedPath?: string | null;
      filmstripPath?: string | null;
      waveformPath?: string | null;
      error?: string;
    };
  };
  /** Stream media prep progress updates. Declared as an event. */
  'studio:media-progress': {
    takeId: string;
    stage:
      'probing' | 'optimizing' | 'filmstrip' | 'waveform' | 'ready' | 'error';
    progress: number;
    error?: string;
  };
  /** Fetches prepared media sidecars (audio peaks & filmstrip metadata). */
  'studio:get-media-sidecars': {
    req: { takeId: string };
    res: {
      probe?: StudioMediaProbe | null;
      peaks?: number[] | null;
      filmstripUrl?: string | null;
      filmstripMeta?: {
        tileW: number;
        tileH: number;
        cols: number;
        rows: number;
        intervalMs: number;
        totalTiles: number;
      } | null;
    };
  };
  /** Export video to MP4 or GIF via main process. */
  'studio:export-video': {
    req: {
      takeId: string;
      format: 'mp4' | 'gif' | 'webm';
      quality?: 'high' | 'medium';
      targetPath?: string;
      renderedVideoPath?: string;
    };
    res: { ok: boolean; filePath?: string; error?: string };
  };
  /** Open a file or folder in OS default file explorer. */
  'studio:open-path': {
    req: { path: string };
    res: boolean;
  };
  /** Get a streaming URL for a saved Studio take; media bytes never cross IPC. */
  'studio:read-video-data': {
    req: { takeId?: string };
    res: string | null;
  };
  /** Create a fresh blank studio showcase project with canvas styling and empty tracks. */
  'studio:create-blank-take': {
    req: { projectId?: string | null; title?: string } | void;
    res: StudioTake;
  };
  /** Open native OS file picker and copy the selection into the project. */
  'studio:import-media': {
    req?: {
      projectId?: string | null;
      types?: ('video' | 'audio' | 'image')[];
    };
    res: {
      canceled: boolean;
      files: Array<{
        name: string;
        /** Project-relative when the project owns the copy, else absolute. */
        path: string;
        /** Absolute location, for callers that still need a file path. */
        absolutePath: string;
        sizeBytes: number;
        type: 'video' | 'audio' | 'image';
        projectId?: string;
        /** Web-safe derivative queued by the main process. */
        webPath?: string;
      }>;
    };
  };
  /** List all built-in showcase presets with metadata. */
  'studio:list-showcase-presets': {
    req: void;
    res: { success: boolean; presets: ShowcasePresetSummary[] };
  };
  /** Apply a showcase preset to a take, replacing its timeline with the preset layout. */
  'studio:apply-showcase-preset': {
    req: { takeId: string; input: ApplyShowcasePresetInput };
    res: {
      success: boolean;
      takeId?: string;
      applied?: AppliedShowcasePreset;
      error?: string;
    };
  };
  /** Broadcast when any take changes, created, updated or deleted. */
  'studio:changed': { takeId?: string } | undefined;
  /** Live state of an agent-driven capture; `active: null` means it ended. */
  'studio:recording-state': {
    active: StudioRecordingSnapshot | null;
  };
  /** Read the running agent capture, so the pill survives a renderer reload. */
  'studio:get-active-recording': {
    req: void;
    res: { active: StudioRecordingSnapshot | null };
  };
  /** Stop an in-flight agent capture at the user's request. */
  'studio:stop-agent-recording': {
    req: { sessionId?: string } | void;
    res: {
      stopped: boolean;
      sessionId?: string;
      takeId?: string;
      durationMs?: number;
      highlightCount?: number;
      captionCount?: number;
      zoomCount?: number;
      error?: string;
    };
  };
  /** List built-in and installed content primitive packs with their status. */
  'studio:primitive-pack-list': {
    req: void;
    res: PrimitivePackSummary[];
  };
  /** Validated, enabled installed packs; the renderer applies these to its registry. */
  'studio:primitive-pack-installed': {
    req: void;
    res: InstalledPrimitivePack[];
  };
  /** Pick a pack folder, validate it through the QA gate, and install it. */
  'studio:primitive-pack-install': {
    req: void;
    res: PrimitivePackInstallOutcome;
  };
  'studio:primitive-pack-set-enabled': {
    req: { packId: string; version: string; enabled: boolean };
    res: PrimitivePackSummary[];
  };
  'studio:primitive-pack-uninstall': {
    req: { packId: string; version: string };
    res: PrimitivePackSummary[];
  };
  /** Render a procedural score and place it on the open take's audio lane. */
  'studio:procedural-score-add': {
    req: {
      takeId: string;
      mood: MusicMood;
      durationMs: number;
      cues: { sfx: SfxKind; atMs: number; gain?: number }[];
      startMs?: number;
    };
    res:
      | {
          success: true;
          assetId: string;
          clipId?: string;
          measuredLufs: number;
          targetReached: boolean;
        }
      | { success: false; error: string };
  };
  /** List saved layer-based compositions. */
  'studio:composition-list': {
    req: { projectId?: string | null } | void;
    res: StudioCompositionSummary[];
  };
  /** Retrieve a composition and its validated document. */
  'studio:composition-get': {
    req: { id: string };
    res: StudioComposition | null;
  };
  /** Create a composition from a scene; takes are optional for a blank start. */
  'studio:composition-create': {
    req: {
      projectId?: string | null;
      title: string;
      sceneId: StudioCompositionSceneId;
      sourceTakeIds?: string[];
    };
    res: StudioComposition;
  };
  /** Create a composition using a saved reusable template. */
  'studio:composition-create-from-template': {
    req: {
      projectId?: string | null;
      title: string;
      templateId: string;
      sourceTakeIds: string[];
    };
    res: StudioComposition;
  };
  /** List reusable composition templates. */
  'studio:composition-template-list': {
    req: void;
    res: StudioCompositionTemplateSummary[];
  };
  /** Save a composition's layout and motion as a reusable template. */
  'studio:composition-template-save': {
    req: { compositionId: string; title: string };
    res: StudioCompositionTemplate;
  };
  /** Delete a reusable template without affecting existing compositions. */
  'studio:composition-template-delete': {
    req: { id: string };
    res: boolean;
  };
  /** Save a full validated composition document. */
  'studio:composition-save': {
    req: {
      id: string;
      title: string;
      document: StudioCompositionDocument;
    };
    res: StudioComposition;
  };
  /** Add a native-picker-selected image to a composition. */
  'studio:composition-import-image': {
    req: { id: string };
    res: StudioCompositionImageAsset | null;
  };
  /** Persist a streamed frame-by-frame WebM composition render. */
  'studio:composition-save-rendered-chunk': {
    req: {
      compositionId: string;
      chunkBase64?: string;
      chunk?: ArrayBuffer | Uint8Array;
      isFirst?: boolean;
      isLast: boolean;
    };
    res: { ok: boolean; filePath: string };
  };
  /** Prompt for an output location and transcode the latest composition render. */
  'studio:composition-export': {
    req: { id: string; format: 'mp4' | 'gif' | 'webm' };
    res: { ok: boolean; filePath?: string; error?: string; canceled?: boolean };
  };
  /** Delete a composition without deleting its source takes or imported files. */
  'studio:composition-delete': {
    req: { id: string };
    res: boolean;
  };
  'studio:composition-changed': void;
  /** Installed primitive packs changed; renderers re-sync their registry. */
  'studio:primitive-packs-changed': void;

  // ── Computer Use (screen capture + input) ──────────────────────────────────
  'computer-use:get-screen-size': {
    req: void;
    res: { width: number; height: number };
  };
  'computer-use:get-cursor-position': {
    req: void;
    res: { x: number; y: number };
  };
  'computer-use:move-mouse': {
    req: { x: number; y: number };
    res: { ok: boolean };
  };
  'computer-use:click': {
    req: { x: number; y: number; button?: 'left' | 'right' | 'middle' };
    res: { ok: boolean };
  };
  'computer-use:double-click': {
    req: { x: number; y: number };
    res: { ok: boolean };
  };
  'computer-use:type-text': { req: { text: string }; res: { ok: boolean } };
  'computer-use:press-key': {
    req: { key: string; modifiers?: string[] };
    res: { ok: boolean };
  };
  'computer-use:scroll': {
    req: { x: number; y: number; deltaX: number; deltaY: number };
    res: { ok: boolean };
  };
  'computer-use:capture-screenshot': {
    req: { sourceId?: string } | void;
    res: { dataUrl: string; width: number; height: number } | null;
  };
  'computer-use:get-active-window': {
    req: void;
    res: { title: string | null };
  };
  'computer-use:is-allowed': {
    req: void;
    res: { allowed: boolean; reason?: string; activeWindow: string | null };
  };
  'computer-use:wait': { req: { ms: number }; res: { ok: boolean } };
  /** Broadcast when computer-use state/settings change. */
  'computer-use:changed': void;

  // ── Studio Copilot (Autonomous Video Director Agent) ─────────────────────
  /** Run one studio copilot turn. Streams back over `studio-copilot:stream-*`. */
  'studio-copilot:chat': {
    req: {
      messages: UIMessage[];
      context: {
        takeId: string;
        projectId?: string;
        currentTimeMs?: number;
        /** 'showcase' enables the multi-track project workflow prompt. */
        mode?: 'edit' | 'showcase';
      };
    };
    res: void;
  };
  'studio-copilot:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'studio-copilot:stream-done': { runId: string };
  'studio-copilot:stream-error': { error: string };
  'studio-copilot:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Sign-in handoff: the agent waits until the user continues or cancels. */
  'studio-copilot:sign-in-request': StudioSignInRequest;
  'studio-copilot:sign-in-expired': { requestId: string };
  'studio-copilot:sign-in-reply': {
    req: { requestId: string; decision: StudioSignInDecision };
    res: { accepted: boolean };
  };
  /** Pushed when the studio copilot creates or updates its plan. */
  'studio-copilot:plan-event': { data: AgentPlanEvent };

  // ── Trace Copilot (AI NovaTrace Composition Agent) ───────────────────────
  /** Run one trace copilot turn. Streams back over `trace-copilot:stream-*`. */
  'trace-copilot:chat': {
    req: {
      messages: UIMessage[];
      context: {
        projectId?: string;
        traceProjectId?: string;
      };
    };
    res: void;
  };
  'trace-copilot:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'trace-copilot:stream-done': { runId: string };
  'trace-copilot:stream-error': { error: string };
  'trace-copilot:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Pushed when the trace copilot creates or updates its plan. */
  'trace-copilot:plan-event': { data: AgentPlanEvent };
  /**
   * Pushed when a copilot save loses a revision race with an editor save.
   * The user's copy was kept; the copilot changes were not applied.
   */
  'trace-copilot:drift': {
    data: { projectId?: string; expectedRevision?: number; message: string };
  };

  // ── Motion Copilot (AI Motion Scene Director Agent) ──────────────────────
  /** Run one motion copilot turn. Streams back over `motion-copilot:stream-*`. */
  'motion-copilot:chat': {
    req: {
      messages: UIMessage[];
      context: {
        projectId?: string;
        /** Document snapshot for this turn; the handler saves the mutated copy back. */
        document: MotionDocument;
        selection?: import('../../lib/motion/types').MotionSelection;
        playheadSeconds?: number;
      };
    };
    res: void;
  };
  'motion-copilot:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'motion-copilot:stream-done': { runId: string };
  'motion-copilot:stream-error': { error: string };
  'motion-copilot:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Pushed when the motion copilot creates or updates its plan. */
  'motion-copilot:plan-event': { data: AgentPlanEvent };
  /**
   * Pushed when a copilot save loses a revision race with an editor save.
   * The user's copy was kept; the copilot changes were not applied.
   */
  'motion-copilot:drift': {
    data: { projectId?: string; expectedRevision?: number; message: string };
  };

  // ── Model Builder (AI 3D Model Builder Agent) ────────────────────────────
  /** Run one model builder turn. Streams back over `model-builder:stream-*`. */
  'model-builder:chat': {
    req: {
      messages: UIMessage[];
      context: {
        document: MotionDocument;
        projectId?: string;
        mode?: BuilderModeId;
        builderPackageId?: string;
        references?: BuilderReference[];
      };
    };
    res: void;
  };
  'model-builder:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'model-builder:stream-done': { runId: string };
  'model-builder:stream-error': { error: string };
  'model-builder:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Pushed when the model builder creates or updates its plan. */
  'model-builder:plan-event': { data: AgentPlanEvent };
  /** Pushed after a turn completes with the updated ephemeral document. */
  'model-builder:doc-updated': { document: MotionDocument };
  /** Attach an Architect reference image; copied into the builder workspace. */
  'model-builder:pick-reference': {
    req: { sessionId?: string } | void;
    res: {
      reference: BuilderReference | null;
      error?: string;
    };
  };

  // ── Model Builder live Blender session (Architect mode) ──────────────────
  'builder-live:status': { req: void; res: BuilderLiveStatus };
  'builder-live:connect': { req: void; res: BuilderLiveStatus };
  /**
   * Open the GUI Blender on the live host/port if it is not already reachable,
   * then wait for the MCP add-on's socket. Never starts a second copy when the
   * open Blender already answers.
   */
  'builder-live:launch': {
    req: void;
    res: {
      launched: boolean;
      alreadyRunning?: boolean;
      pid?: number;
      path?: string;
      error?: string;
      status: BuilderLiveStatus;
    };
  };
  'builder-live:disconnect': { req: void; res: BuilderLiveStatus };
  'builder-live:snapshot': {
    req: { maxAgeMs?: number } | void;
    res: BuilderLiveSnapshot;
  };
  'builder-live:viewport': {
    req: { sessionId: string; maxSize?: number; fresh?: boolean };
    res: BuilderLiveViewport;
  };
  'builder-live:pick': {
    req: { x: number; y: number };
    res: BuilderLivePickResult;
  };
  'builder-live:frame': {
    req: { frame: number };
    res: { frame: number };
  };
  'builder-live:select': {
    req: { names: string[] };
    res: { selected: string };
  };

  // ── Document Drafter (Professional Document Drafting Agent) ───────────────
  /**
   * Run one document drafter turn. Streams back over `document-drafter:stream-*`.
   * `context` is optional in full: an undefined context means "draft a new
   * document from scratch, no project and no task".
   */
  'document-drafter:chat': {
    req: {
      messages: UIMessage[];
      context?: {
        documentId?: string;
        projectId?: string;
        taskId?: string;
      };
    };
    res: void;
  };
  'document-drafter:stream-chunk': { data: string }; // JSON-serialised fullStream chunk
  'document-drafter:stream-done': { runId: string };
  /**
   * Emitted when the run stopped because it hit its step ceiling, NOT because the
   * model finished. `stream-done` still fires in this case — the run did end —
   * so this is an ADDITIONAL signal the renderer must surface, not a replacement.
   *
   * WHY this channel has to exist: the agent is capped at a fixed step budget
   * (`isStepCount(20)`), and the SDK exposes no `stepLimitReached` flag. A run
   * that dies on step 20 while writing block 14 of a Letter of Demand is
   * indistinguishable from a completed document unless something says otherwise
   * — the renderer's chat hook drops `finish` chunks, so `finishReason` never
   * reaches it. "Half-written legal instrument presented as finished" is the
   * worst failure mode this feature has, so it must be detectable from main.
   *
   * `steps` is what was actually consumed, `budget` the ceiling that was hit.
   */
  'document-drafter:stream-truncated': { steps: number; budget: number };
  'document-drafter:stream-error': { error: string };
  'document-drafter:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Pushed when the document drafter creates or updates its plan. */
  'document-drafter:plan-event': { data: AgentPlanEvent };
  // NOTE: there is deliberately no 'document-drafter:changed' channel. The
  // drafter broadcasts the existing 'documents:changed' invalidation event,
  // which `use-documents.ts` already listens to — a second event would mean two
  // subscription sites and one of them would eventually be forgotten.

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

  // ── Embedded Presence browser (WebContentsView tabs) ─────────────────────
  /**
   * Show a tab over the measured pane. Creates the native view on first use and
   * hides whichever tab was visible. Idempotent for the same id.
   */
  'presence:browser-show': {
    req: { id: string; url: string; bounds: PresenceBrowserBounds };
    res: void;
  };
  /** Reposition an already-visible tab after a layout/resize change. */
  'presence:browser-bounds': {
    req: { id: string; bounds: PresenceBrowserBounds };
    res: void;
  };
  /** Hide the visible tab without destroying it (e.g. switching to Activity). */
  'presence:browser-hide': { req: void; res: void };
  /** Destroy one tab and free its page. */
  'presence:browser-close': { req: { id: string }; res: void };
  /** Destroy every Presence tab (page unmount). */
  'presence:browser-close-all': { req: void; res: void };
  'presence:browser-navigate': {
    req: { id: string; url: string };
    res: void;
  };
  'presence:browser-reload': { req: { id: string }; res: void };
  'presence:browser-back': { req: { id: string }; res: void };
  'presence:browser-forward': { req: { id: string }; res: void };
  'presence:browser-open-external': { req: { id: string }; res: void };
  /**
   * Streamed when a browser tab navigates, changes title, or loads/fails.
   * Renderer uses to display URL, title, loading state, error messages.
   */
  'presence:browser-state': {
    data: {
      id: string;
      url: string;
      title: string;
      canGoBack: boolean;
      canGoForward: boolean;
    };
  };
  'presence:browser-loading': { data: { id: string; loading: boolean } };
  'presence:browser-error': { data: { id: string; error: string } };

  /** The presence data changed — re-fetch. */
  'presence:changed': void;

  // ── Music ───────────────────────────────────────────────────────────────────
  /** Watched library roots. */
  'music:folders-list': { req: void; res: MusicFolder[] };
  /** Native folder picker; returns null when the user cancels. */
  'music:folder-pick': { req: void; res: { path: string | null } };
  'music:folder-add': { req: { path: string }; res: MusicFolder };
  /** Detaches the folder's tracks (`folder_id` → NULL); never deletes files. */
  'music:folder-remove': { req: { id: string }; res: { ok: boolean } };
  /** Start an index pass. Progress arrives on `music:scan-progress`. */
  'music:scan-start': {
    req: { folderId?: string } | void;
    res: { started: boolean };
  };
  'music:scan-cancel': {
    req: { folderId?: string } | void;
    res: { ok: boolean };
  };
  /** Pushed while a scan runs; `phase: 'done'` is the last event. */
  'music:scan-progress': MusicScanProgress;
  'music:library-query': { req: MusicLibraryQuery; res: MusicTrackPage };
  'music:track-get': { req: { id: string }; res: MusicTrack | null };
  /** Queue hydration owns the order, so ids come back in the requested order. */
  'music:tracks-by-ids': { req: { ids: string[] }; res: MusicTrack[] };
  'music:facets': {
    req: { folderId?: string | null } | void;
    res: MusicFacets;
  };
  'music:playlists-list': { req: void; res: MusicPlaylist[] };
  'music:playlist-create': { req: { name: string }; res: MusicPlaylist };
  'music:playlist-update': {
    req: { id: string; name?: string; description?: string };
    res: MusicPlaylist | null;
  };
  'music:playlist-delete': { req: { id: string }; res: { ok: boolean } };
  'music:playlist-tracks': { req: { id: string }; res: MusicTrack[] };
  'music:playlist-add-tracks': {
    req: { id: string; trackIds: string[] };
    res: { added: number };
  };
  'music:playlist-remove-track': {
    req: { id: string; trackId: string };
    res: { ok: boolean };
  };
  'music:playlist-reorder': {
    req: { id: string; trackIds: string[] };
    res: void;
  };
  'music:scenes-list': { req: void; res: MusicScene[] };
  /** Omit `id` to create; the returned scene always carries one. */
  'music:scene-save': {
    req: { id?: string; name: string; config: AudioSceneConfig };
    res: MusicScene;
  };
  'music:scene-delete': { req: { id: string }; res: { ok: boolean } };
  /** Resumable playback row; null on a fresh library. */
  'music:state-get': { req: void; res: MusicStateRecord | null };
  'music:state-save': { req: MusicStateRecord; res: { ok: boolean } };
  /** Library, playlist or scene changed — re-fetch. */
  'music:changed': void;

  // ── Music Copilot (DJ agent) ──────────────────────────────────────────────
  /** One agent turn; text and tool calls stream on `music-copilot:stream-*`. */
  'music-copilot:chat': {
    req: { messages: UIMessage[]; context?: MusicCopilotContext };
    res: void;
  };
  'music-copilot:stream-chunk': { data: string };
  'music-copilot:stream-done': { runId: string };
  'music-copilot:stream-error': { error: string };
  'music-copilot:stream-fallback': {
    fromProvider: string;
    fromModel: string;
    toProvider: string;
    toModel: string;
    reason: string;
  };
  /** Playback/ambience commands emitted by the copilot's tools. */
  'music:copilot-command': MusicCopilotCommand;

  // ── Text-to-speech ──────────────────────────────────────────────────────────
  /** Providers the core can actually run today (Deepgram in M1). */
  'tts:capabilities': { req: void; res: TtsResult<TtsCapabilities[]> };
  /** Voice catalog for a provider. Cached for 24h; `refresh` bypasses it. */
  'tts:voices': {
    req: TtsVoiceQuery | void;
    res: TtsResult<TtsVoiceCatalog>;
  };
  /** Character/chunk/format preview before spending a provider request. */
  'tts:estimate': { req: TtsGenerateRequest; res: TtsResult<TtsEstimate> };
  /** Generate speech. Progress arrives on `tts:progress`. */
  'tts:generate': { req: TtsGenerateRequest; res: TtsResult<TtsAsset> };
  /** Synthesize a short audition clip and persist it as a voice-preview. */
  'tts:preview': { req: TtsGenerateRequest; res: TtsResult<TtsAsset> };
  'tts:cancel': { req: { requestId: string }; res: { ok: boolean } };
  /** Persisted clips, newest first. Voice previews are excluded unless asked for. */
  'tts:list': { req: TtsAssetQuery | void; res: TtsAssetPage };
  'tts:get': { req: { id: string }; res: TtsAsset | null };
  /** Soft-delete: the row disappears from listings; the file is reclaimed later. */
  'tts:delete': { req: { id: string }; res: { ok: boolean } };
  /** Native save dialog, then copy the clip to the chosen path. */
  'tts:export': { req: TtsExportRequest; res: TtsExportResult };
  /** Reveal the clip in the OS file manager. */
  'tts:reveal': { req: { id: string }; res: void };
  'tts:progress': TtsProgress;

  // ── Native shell integration ────────────────────────────────────────────────
  /** Navigate the app router to a path. Sent by tray, menu, notifications, deep links. */
  'ui:navigate': { path: string };
  /** The OS is suspending — long-running timers (focus) should pause cleanly. */
  'power:suspended': void;
  /** Hold or release a power-save blocker so OS throttling can't stall a focus session. */
  'focus:set-power-blocker': {
    req: { enabled: boolean };
    res: { active: boolean };
  };
  // Appearance: native chrome tracking (renderer persists tokens in localStorage)
  'theme:get': {
    req: void;
    res: { mode: 'light' | 'dark' | 'system'; background: string } | null;
  };
  'theme:save': {
    req: { mode: 'light' | 'dark' | 'system'; background: string };
    res: void;
  };

  // ── Asset References (project file imports/context for any surface) ────────
  /** Save asset references for a context (chat, document, task, etc.) */
  'asset-references:save': {
    req: {
      contextId: string;
      references: Array<{
        id: string;
        projectId: string;
        fileName: string;
        fileKind: string;
        path: string;
        mediaUrl: string | null;
        metadata?: Record<string, unknown>;
      }>;
    };
    res: {
      success: boolean;
      count: number;
      contextId: string;
      savedAt: number;
    };
  };
  /** Load asset references for a context. */
  'asset-references:load': {
    req: { contextId: string };
    res: {
      contextId: string;
      references: Array<{
        id: string;
        contextId: string;
        projectId: string;
        fileName: string;
        fileKind: string;
        path: string;
        mediaUrl: string | null;
        metadata?: Record<string, unknown>;
        savedAt: number;
      }>;
    };
  };
  /** Resolve enriched metadata for multiple files. */
  'asset-references:resolve-metadata': {
    req: { projectId: string; fileIds: string[] };
    res: Array<{ fileId: string; exists: boolean; preview: string | null }>;
  };
  /** Export a context snapshot as JSON. */
  'asset-references:export-context': {
    req: { contextId: string; references: any[] };
    res: {
      contextId: string;
      exportedAt: string;
      version: number;
      references: any[];
    };
  };
  /** Import a context snapshot. */
  'asset-references:import-context': {
    req: { snapshot: any };
    res: { success: boolean; contextId: string; imported: number };
  };
  /** Clear all references for a context. */
  'asset-references:clear-context': {
    req: { contextId: string };
    res: { success: boolean; contextId: string };
  };

  // ── Autonomous Operator ───────────────────────────────────────────────────
  'autonomous:start-task': {
    req: { taskId?: string; maxSteps?: number } | void;
    res: {
      running: boolean;
      paused: boolean;
      currentTaskId: string | null;
      currentTaskTitle: string | null;
      stepCount: number;
      maxSteps: number;
    };
  };
  'autonomous:pause': {
    req: void;
    res: {
      running: boolean;
      paused: boolean;
      currentTaskId: string | null;
      currentTaskTitle: string | null;
      stepCount: number;
      maxSteps: number;
    };
  };
  'autonomous:stop': {
    req: void;
    res: {
      running: boolean;
      paused: boolean;
      currentTaskId: string | null;
      currentTaskTitle: string | null;
      stepCount: number;
      maxSteps: number;
    };
  };
  'autonomous:status': {
    req: void;
    res: {
      running: boolean;
      paused: boolean;
      currentTaskId: string | null;
      currentTaskTitle: string | null;
      stepCount: number;
      maxSteps: number;
    };
  };
  'autonomous:event': unknown;
}
// OpenCode setup types (renderer-facing). Re-exported so the renderer never
// reaches into the main-process modules directly.
export type { OpenCodeDetection } from '../../main/opencode/detection';
export type { RegistrationResult } from '../../main/opencode/registration';
