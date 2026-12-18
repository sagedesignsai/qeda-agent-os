/**
 * tools/workspace-resources.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Read-only agent tools for cross-workspace discovery.
 *
 * These tools let an agent list workspace resources (studio takes, documents,
 * research runs, terminal sessions, SoundLab sessions, knowledge pages, code
 * projects) scoped to a project. They default to the active project if no ID
 * is provided, returning an empty array when no project is set.
 *
 * These are passive discovery tools — they never modify data.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { tool } from 'ai';
import { z } from 'zod';
import { projectResources } from '../db/projects.js';
import { resolveActiveProjectId } from '../ai/project-context.js';

function resolveProjectId(id?: string): string | null {
  if (id) return id;
  return resolveActiveProjectId();
}

// ─── listStudioTakes ──────────────────────────────────────────────────────────

export const listStudioTakesTool = tool({
  description:
    'List video takes (recordings) for a project. Returns title, duration, and source type. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { takes: [], count: 0 };
    const resources = projectResources(id);
    return {
      takes: resources.studioTakes.map((t) => ({
        id: t.id,
        title: t.title,
        durationMs: t.durationMs,
        sourceType: t.sourceType,
      })),
      count: resources.studioTakes.length,
    };
  },
});

// ─── listDocuments ────────────────────────────────────────────────────────────

export const listDocumentsTool = tool({
  description:
    'List drafted documents for a project. Returns title and template ID. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { documents: [], count: 0 };
    const resources = projectResources(id);
    return {
      documents: resources.documents.map((d) => ({
        id: d.id,
        title: d.title,
        templateId: d.templateId,
      })),
      count: resources.documents.length,
    };
  },
});

// ─── listResearchRuns ─────────────────────────────────────────────────────────

export const listResearchRunsTool = tool({
  description:
    'List research investigations for a project. Returns question and status. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { runs: [], count: 0 };
    const resources = projectResources(id);
    return {
      runs: resources.researchRuns.map((r) => ({
        id: r.id,
        question: r.question,
        status: r.status,
      })),
      count: resources.researchRuns.length,
    };
  },
});

// ─── listTerminalSessions ─────────────────────────────────────────────────────

export const listTerminalSessionsTool = tool({
  description:
    'List past terminal sessions for a project. Returns title, goal, and status. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { sessions: [], count: 0 };
    const resources = projectResources(id);
    return {
      sessions: resources.terminalSessions.map((t) => ({
        id: t.id,
        title: t.title,
        goal: t.goal,
        status: t.status,
      })),
      count: resources.terminalSessions.length,
    };
  },
});

// ─── listSoundLabSessions ─────────────────────────────────────────────────────

export const listSoundLabSessionsTool = tool({
  description:
    'List SoundLab music sessions for a project. Returns title, BPM, and key. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { sessions: [], count: 0 };
    const resources = projectResources(id);
    return {
      sessions: resources.soundLabSessions.map((s) => ({
        id: s.id,
        title: s.title,
        bpm: s.bpm,
        keySignature: s.keySignature,
      })),
      count: resources.soundLabSessions.length,
    };
  },
});

// ─── listKnowledgePages ───────────────────────────────────────────────────────

export const listKnowledgePagesTool = tool({
  description:
    'List knowledge-base pages scoped to a project. Returns page titles. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { pages: [], count: 0 };
    const resources = projectResources(id);
    return {
      pages: resources.knowledgePages.map((p) => ({
        id: p.id,
        title: p.title,
      })),
      count: resources.knowledgePages.length,
    };
  },
});

// ─── listCodeProjects ─────────────────────────────────────────────────────────

export const listCodeProjectsTool = tool({
  description:
    'List linked code repositories for a project. Returns name, directory, and index status. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { projects: [], count: 0 };
    const resources = projectResources(id);
    return {
      projects: resources.codeProjects.map((c) => ({
        id: c.id,
        name: c.name,
        directory: c.directory,
        indexStatus: c.indexStatus,
      })),
      count: resources.codeProjects.length,
    };
  },
});

// ─── listChatSessions ─────────────────────────────────────────────────────────

export const listChatSessionsTool = tool({
  description:
    'List past chat sessions for a project. Returns session titles. Defaults to the active project.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. Defaults to the active project if omitted.'),
  }),
  execute: ({ projectId }) => {
    const id = resolveProjectId(projectId);
    if (!id) return { sessions: [], count: 0 };
    const resources = projectResources(id);
    return {
      sessions: resources.chatSessions.map((s) => ({
        id: s.id,
        title: s.title,
      })),
      count: resources.chatSessions.length,
    };
  },
});

// ─── Export ────────────────────────────────────────────────────────────────────

// ─── listMotionProjects ───────────────────────────────────────────────────────

export const listMotionProjectsTool = tool({
  description:
    'List all 3D Motion projects in the workspace. Returns project name, scene count, dimensions, and preview.',
  inputSchema: z.object({}),
  execute: () => {
    try {
      const { MotionProjectIndex } = require('../motion/project-index.js') as typeof import('../motion/project-index.js');
      const index = new MotionProjectIndex();
      const projects = index.list();
      return {
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          sceneCount: p.scene_count,
          width: p.width,
          height: p.height,
          fps: p.fps,
          duration: p.duration,
          updatedAt: p.updated_at,
        })),
        count: projects.length,
      };
    } catch {
      return { projects: [], count: 0 };
    }
  },
});

// ─── listTraceProjects ────────────────────────────────────────────────────────

export const listTraceProjectsTool = tool({
  description:
    'List all 2D vector animation (Nova Trace) projects in the workspace. Returns project name, dimensions, element count, and duration.',
  inputSchema: z.object({}),
  execute: () => {
    try {
      const { TraceProjectIndex } = require('../trace/trace-project-index.js') as typeof import('../trace/trace-project-index.js');
      const index = new TraceProjectIndex();
      const projects = index.list();
      return {
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          width: p.width,
          height: p.height,
          elementCount: p.element_count,
          durationMs: p.duration_ms,
          fps: p.fps,
          updatedAt: p.updated_at,
        })),
        count: projects.length,
      };
    } catch {
      return { projects: [], count: 0 };
    }
  },
});

// ─── listPresenceBatches ──────────────────────────────────────────────────────

export const listPresenceBatchesTool = tool({
  description:
    'List social presence content batches (post drafts, connection ideas, platform suggestions). Returns batch title, status, and item count. Defaults to the active project scope.',
  inputSchema: z.object({
    projectId: z
      .string()
      .optional()
      .describe('Project ID. If omitted, lists all Presence batches in the workspace.'),
  }),
  execute: ({ projectId }) => {
    try {
      const { listBatches } = require('../db/presence.js') as typeof import('../db/presence.js');
      const batches = listBatches(projectId ?? null);
      
      return {
        batches: batches.map((b) => ({
          id: b.id,
          focus: b.focus,
          createdAt: b.created_at,
        })),
        count: batches.length,
      };
    } catch {
      return { batches: [], count: 0 };
    }
  },
});

// ─── Read-only artifact inspectors ────────────────────────────────────────────

export const readTerminalTranscriptTool = tool({
  description:
    'Read the transcript / command blocks of a Terminal session by sessionId.',
  inputSchema: z.object({
    sessionId: z.string().describe('Terminal session ID.'),
    tailBlocks: z
      .number()
      .int()
      .min(1)
      .max(200)
      .optional()
      .default(50)
      .describe('Number of trailing command blocks to return.'),
  }),
  execute: ({ sessionId, tailBlocks }) => {
    try {
      const { getTerminalSession, getSessionBlocks } = require('../db/terminal.js') as typeof import('../db/terminal.js');
      const session = getTerminalSession(sessionId);
      if (!session) return { success: false, error: `No terminal session with id ${sessionId}` };
      const allBlocks = getSessionBlocks(sessionId);
      const blocks = allBlocks.slice(-tailBlocks);
      return {
        success: true,
        session: {
          id: session.id,
          title: session.title,
          cwd: session.cwd,
          status: session.status,
          projectId: session.project_id,
          updatedAt: session.updated_at,
        },
        blocks: blocks.map((b) => ({
          id: b.id,
          command: b.command,
          output: b.output,
          exitCode: b.exit_code,
          status: b.status,
          durationMs: b.duration_ms ?? null,
          createdAt: b.created_at,
          updatedAt: b.updated_at,
        })),
        totalBlocks: allBlocks.length,
      };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  },
});

export const getMotionProjectTool = tool({
  description: 'Read a 3D Motion project’s metadata and scene summary by motionProjectId.',
  inputSchema: z.object({
    motionProjectId: z.string().describe('Motion project ID.'),
  }),
  execute: ({ motionProjectId }) => {
    try {
      const { MotionProjectIndex } = require('../motion/project-index.js') as typeof import('../motion/project-index.js');
      const index = new MotionProjectIndex();
      const project = index.get(motionProjectId);
      if (!project) return { success: false, error: `No Motion project with id ${motionProjectId}` };
      return { success: true, project };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  },
});

export const getTraceProjectTool = tool({
  description: 'Read a 2D Nova Trace project’s metadata and element summary by traceProjectId.',
  inputSchema: z.object({
    traceProjectId: z.string().describe('Trace project ID.'),
  }),
  execute: ({ traceProjectId }) => {
    try {
      const { TraceProjectIndex } = require('../trace/trace-project-index.js') as typeof import('../trace/trace-project-index.js');
      const index = new TraceProjectIndex();
      const project = index.get(traceProjectId);
      if (!project) return { success: false, error: `No Trace project with id ${traceProjectId}` };
      return { success: true, project };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  },
});

export const workspaceResourceTools = {
  listStudioTakes: listStudioTakesTool,
  listDocuments: listDocumentsTool,
  listResearchRuns: listResearchRunsTool,
  listTerminalSessions: listTerminalSessionsTool,
  listSoundLabSessions: listSoundLabSessionsTool,
  listKnowledgePages: listKnowledgePagesTool,
  listCodeProjects: listCodeProjectsTool,
  listChatSessions: listChatSessionsTool,
  listMotionProjects: listMotionProjectsTool,
  listTraceProjects: listTraceProjectsTool,
  listPresenceBatches: listPresenceBatchesTool,
  readTerminalTranscript: readTerminalTranscriptTool,
  getMotionProject: getMotionProjectTool,
  getTraceProject: getTraceProjectTool,
};
