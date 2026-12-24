/**
 * main/ai/harness/adapters.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Per-agent adapters for the headless harness.
 *
 * Every adapter builds the real production agent factory with the current
 * state snapshot. The runner owns messaging, approvals, tracing and artifacts;
 * adapters only translate CLI options into each factory's options object.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { LanguageModel, UIMessage } from 'ai';
import type { ModelTarget } from '../fallback';
import { getSettings } from '../settings';
import { detectMode } from '../../ipc/agent-runtime';
import { resolveActiveProjectId } from '../project-context';
import { createDesktopAgent, type WorkspaceContext } from '../agent';
import { createTaskCopilotAgent } from '../task-copilot-agent';
import { createStudioCopilotAgent } from '../studio-copilot-agent';
import { createMusicCopilotAgent } from '../music-copilot-agent';
import { createCorrespondenceCopilotAgent } from '../correspondence-copilot-agent';
import { createDocumentDrafterAgent } from '../document-drafter-agent';
import { createTraceCopilotAgent } from '../trace-copilot-agent';
import { createPresenceCopilotAgent } from '../presence-copilot-agent';
import { createStudioVoiceoverCopilotAgent } from '../studio-voiceover-copilot-agent';
import { PlanManager } from '../plan-manager';
import { listStudioTakes } from '../../db/studio-store';

export interface AdapterInput {
  target?: ModelTarget;
  /** Injected deterministic model (chat only for now). */
  model?: LanguageModel;
  context?: WorkspaceContext;
  mode?: string;
  projectId?: string | null;
  activeProject?: string;
  pageId?: string;
  notebookId?: string;
  taskId?: string;
  documentId?: string;
  activeTakeId?: string;
  traceProjectId?: string;
  qedaProjectId?: string;
  trackNotes?: string;
  onCommand?: (command: unknown) => void;
  broadcastChanged?: () => void;
}

export interface PreparedAgent {
  /** The real ToolLoopAgent instance (typed loosely so each factory's tool generic fits). */
  agent: unknown;
  /** Persist the conversation to the sessions table, like the chat UI does. */
  persist?: boolean;
  projectId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AgentAdapter {
  id: string;
  description: string;
  /** True when the factory accepts an injected LanguageModel for tests. */
  supportsModelInjection?: boolean;
  prepare(input: AdapterInput, messages: UIMessage[]): Promise<PreparedAgent> | PreparedAgent;
}

function defaultTarget(): ModelTarget {
  const settings = getSettings();
  return {
    providerId: settings.activeProvider,
    modelId: settings.activeModel,
  };
}

function activeProjectId(input: AdapterInput): string | null {
  if (input.projectId !== undefined) return input.projectId;
  if (input.context?.projectId) return input.context.projectId;
  return resolveActiveProjectId(null);
}

const chatAdapter: AgentAdapter = {
  id: 'chat',
  description: 'Core chat agent (Chat / Research / Notebook modes)',
  supportsModelInjection: true,
  prepare(input, messages) {
    const settings = getSettings();
    const target = input.target ?? {
      providerId: settings.activeProvider,
      modelId: settings.activeModel,
    };

    // Mirror ipc/agent-runtime.ts getAgent(): resolve the active project before
    // building the agent so an unscoped turn carries the persisted project.
    const baseContext: WorkspaceContext = input.context ?? {};
    const resolvedProjectId =
      baseContext.projectId ?? resolveActiveProjectId(null);
    const context: WorkspaceContext = resolvedProjectId
      ? { ...baseContext, projectId: resolvedProjectId }
      : baseContext;

    const mode =
      input.mode === 'research' || input.mode === 'notebook' || input.mode === 'chat'
        ? input.mode
        : detectMode(messages);

    const agent = createDesktopAgent({
      target,
      model: input.model,
      mode,
      researchMode: mode !== 'chat',
      notebookMode: mode === 'notebook',
      context,
    });

    return {
      agent,
      persist: true,
      projectId: context.projectId ?? null,
      metadata: { mode, context },
    };
  },
};

const focusAdapter: AgentAdapter = {
  id: 'focus',
  description: 'Focus / Task copilot (task board, planning, scheduling)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const agent = createTaskCopilotAgent({
      activeProject: input.activeProject,
      projectId: activeProjectId(input),
      target,
    });
    return { agent, persist: false, projectId: activeProjectId(input) };
  },
};

const studioAdapter: AgentAdapter = {
  id: 'studio',
  description: 'Studio copilot (Showcase editing, timeline, captions)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const activeTakeId =
      input.activeTakeId ??
      input.context?.pageId ??
      listStudioTakes(null, 1)[0]?.id ??
      'default';
    const agent = createStudioCopilotAgent({
      activeTakeId,
      projectId: activeProjectId(input) ?? undefined,
      activeProject: input.activeProject,
      currentTimeMs: 0,
      target,
      mode: input.mode === 'showcase' ? 'showcase' : 'edit',
    });
    return { agent, persist: false, metadata: { activeTakeId } };
  },
};

const musicAdapter: AgentAdapter = {
  id: 'music',
  description: 'Music copilot (library, playlists, playback commands)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const agent = createMusicCopilotAgent({
      target,
      onCommand: (command) => input.onCommand?.(command),
      onChanged: input.broadcastChanged,
    });
    return { agent, persist: false, metadata: { commandsGoTo: 'renderer (recorded, not applied)' } };
  },
};

const correspondenceAdapter: AgentAdapter = {
  id: 'correspondence',
  description: 'Correspondence copilot (message drafting and tracking; never sends)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const agent = createCorrespondenceCopilotAgent({
      activeProject: input.activeProject,
      target,
      planManager: new PlanManager(),
      broadcastChanged: input.broadcastChanged ?? (() => {}),
    });
    return { agent, persist: false };
  },
};

const drafterAdapter: AgentAdapter = {
  id: 'drafter',
  description: 'Document Drafter (block-based professional documents)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const agent = createDocumentDrafterAgent({
      activeProject: input.activeProject,
      taskId: input.taskId,
      documentId: input.documentId,
      target,
    });
    return { agent, persist: false };
  },
};

const traceAdapter: AgentAdapter = {
  id: 'trace',
  description: 'NovaTrace copilot (2D vector motion compositions)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const qedaProjectId = input.qedaProjectId ?? activeProjectId(input) ?? undefined;
    const agent = createTraceCopilotAgent({
      activeProject: input.activeProject,
      projectId: input.traceProjectId ?? input.projectId ?? undefined,
      qedaProjectId,
      target,
      broadcastChanged: input.broadcastChanged,
    });
    return { agent, persist: false };
  },
};

const presenceAdapter: AgentAdapter = {
  id: 'presence',
  description: 'Presence copilot (social batches, post drafts, planning)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const projectId = activeProjectId(input);
    const agent = createPresenceCopilotAgent({
      projectId,
      activeProject: input.activeProject,
      target,
    });
    return { agent, persist: false };
  },
};

const voiceoverAdapter: AgentAdapter = {
  id: 'voiceover',
  description: 'Studio Voiceover copilot (voiceover scriptwriting)',
  prepare(input) {
    const target = input.target ?? defaultTarget();
    const agent = createStudioVoiceoverCopilotAgent({
      target,
      trackNotes: input.trackNotes,
      projectId: input.projectId ?? undefined,
    });
    return { agent, persist: false };
  },
};

export const ADAPTERS: Record<string, AgentAdapter> = {
  chat: chatAdapter,
  focus: focusAdapter,
  studio: studioAdapter,
  music: musicAdapter,
  correspondence: correspondenceAdapter,
  drafter: drafterAdapter,
  trace: traceAdapter,
  presence: presenceAdapter,
  voiceover: voiceoverAdapter,
};

export const DEFAULT_ADAPTER_ID = 'chat';

export function getAdapter(id: string | undefined): AgentAdapter {
  const key = (id ?? DEFAULT_ADAPTER_ID).toLowerCase();
  const adapter = ADAPTERS[key];
  if (!adapter) {
    throw new Error(
      `Unknown agent "${id}". Available agents: ${Object.keys(ADAPTERS).join(', ')}.`,
    );
  }
  return adapter;
}

export function listAdapters(): AgentAdapter[] {
  return Object.values(ADAPTERS);
}

/** Adapters that are intentionally separate entry points, documented here. */
export const SEPARATE_ENTRY_ADAPTERS = [
  {
    id: 'terminal',
    reason: 'Stateful goal loop with per-block IPC approval; not a ToolLoopAgent tool set.',
  },
  {
    id: 'motion',
    reason: 'Requires an in-memory Motion document and apply() command executor.',
  },
  {
    id: 'model-builder',
    reason: 'Requires a live/preview Motion document and package staging.',
  },
  {
    id: 'builder',
    reason: 'Runs the external OpenCode service or LocalBuilderSession, not an in-app tool loop.',
  },
];
