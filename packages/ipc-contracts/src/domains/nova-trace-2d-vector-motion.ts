/** Domain IPC channels: nova-trace-2d-vector-motion */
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

export interface NovaTrace2dVectorMotionChannels {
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

}
