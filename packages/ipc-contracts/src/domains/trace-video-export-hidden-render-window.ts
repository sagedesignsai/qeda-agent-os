/** Domain IPC channels: trace-video-export-hidden-render-window */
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

export interface TraceVideoExportHiddenRenderWindowChannels {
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
      settings: import('../../../../src/lib/motion/export/presets.js').MotionExportSettings;
    };
  };
  'motion:pick-export-path': {
    req: { projectName: string; presetId: string };
    res: { path: string; token: string } | null;
  };
  'motion:reveal-export': { req: { path: string }; res: void };
  'motion:export-cancel': { req: { jobId: string }; res: void };
  'motion:export-progress': {
    data: import('../../../../src/main/motion/render-jobs.js').MotionRenderProgress;
  };
  'motion:export-cancel-requested': { data: { jobId: string } };
  'motion:export-job': {
    req: { jobId: string };
    res: import('../../../../src/lib/motion/export/protocol.js').MotionRenderJobPayload;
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
    res: import('../../../../src/main/motion/render-jobs.js').MotionRenderProgress;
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
    res: import('../../../../src/main/opencode/detection.js').OpenCodeDetection;
  };
  'opencode:open-install-page': {
    req: void;
    res: void;
  };
  'opencode:register-plugin': {
    req: { mode: 'bundled' | 'published'; resourcePath?: string };
    res: import('../../../../src/main/opencode/registration.js').RegistrationResult;
  };
  'opencode:unregister-plugin': {
    req: { entry: string };
    res: import('../../../../src/main/opencode/registration.js').RegistrationResult;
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

}
