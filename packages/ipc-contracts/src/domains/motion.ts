/** Domain IPC channels: motion */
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

export interface MotionChannels {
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

}
