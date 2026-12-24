/** Domain IPC channels: studio-showcase-video-generator-recorder */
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

export interface StudioShowcaseVideoGeneratorRecorderChannels {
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

}
