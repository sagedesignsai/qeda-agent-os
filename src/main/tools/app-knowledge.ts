/**
 * tools/app-knowledge.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The two read-only tools over the Application Knowledgebase.
 *
 *   queryAppKnowledge — "what in Qeda does this?" → ranked modules + next step
 *   getModuleDetails  — one module's full record, plus live counts
 *
 * These are the index; the per-domain capability tools (`getStudioCapability`,
 * `getMotionCapability`, …) remain the detail. That split is what lets Chat hold
 * deep product knowledge without holding a single mutation verb.
 *
 * Counts are best-effort on purpose: a surface must still be describable when a
 * store is empty, locked or not yet migrated, so every read is individually
 * guarded and a failure just omits that number.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { tool } from 'ai';
import { z } from 'zod';
import {
  APP_MODULES,
  findAppModule,
  queryAppKnowledge as queryKnowledge,
} from '../ai/app-knowledge.js';

/** Live counts across the workspace. Every key is optional and best-effort. */
export interface AppCounts {
  projects?: number;
  tasks?: number;
  openTasks?: number;
  studioTakes?: number;
  documents?: number;
  notebooks?: number;
  motionProjects?: number;
  traceProjects?: number;
  presenceBatches?: number;
}

function safe<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function getCounts(): AppCounts {
  const counts: AppCounts = {};

  const projects = safe(
    () =>
      (require('../db/projects.js') as typeof import('../db/projects.js'))
        .listProjects()
        .filter((p) => p.id !== 'inbox').length,
  );
  if (projects !== undefined) counts.projects = projects;

  const tasks = safe(
    () =>
      (require('../db/tasks.js') as typeof import('../db/tasks.js')).listTasks() as Array<{
        status?: string;
      }>,
  );
  if (tasks) {
    counts.tasks = tasks.length;
    counts.openTasks = tasks.filter((t) => t.status !== 'done').length;
  }

  const takes = safe(
    () =>
      (require('../db/studio-store.js') as typeof import('../db/studio-store.js'))
        .listStudioTakes(null, 100).length,
  );
  if (takes !== undefined) counts.studioTakes = takes;

  const documents = safe(
    () =>
      (require('../db/documents.js') as typeof import('../db/documents.js'))
        .listDocuments(null).length,
  );
  if (documents !== undefined) counts.documents = documents;

  const notebooks = safe(
    () =>
      (require('../db/workspace.js') as typeof import('../db/workspace.js'))
        .listNotebooks().length,
  );
  if (notebooks !== undefined) counts.notebooks = notebooks;

  const motion = safe(() => {
    const { MotionProjectIndex } =
      require('../motion/project-index.js') as typeof import('../motion/project-index.js');
    return new MotionProjectIndex().list().length;
  });
  if (motion !== undefined) counts.motionProjects = motion;

  const trace = safe(() => {
    const { TraceProjectIndex } =
      require('../trace/trace-project-index.js') as typeof import('../trace/trace-project-index.js');
    const dir = (require('electron') as typeof import('electron')).app.getPath('userData');
    return new TraceProjectIndex(dir).list().length;
  });
  if (trace !== undefined) counts.traceProjects = trace;

  const batches = safe(
    () =>
      (require('../db/presence.js') as typeof import('../db/presence.js'))
        .listBatches(null).length,
  );
  if (batches !== undefined) counts.presenceBatches = batches;

  return counts;
}

export const queryAppKnowledgeTool = tool({
  description:
    'Look up what Qeda itself can do and where. Call this before explaining a feature, answering "where do I …", or routing a request to a workspace. ' +
    'Returns ranked app surfaces with their route, what each can and cannot do, and the delegation tool to use when the work belongs there. ' +
    'This is product knowledge, not the user\'s work — use listProjects / listTasks / findPages for that.',
  inputSchema: z.object({
    query: z
      .string()
      .min(2)
      .max(300)
      .describe(
        'What the user wants to do or know, in their words — e.g. "caption a product demo", "make a 3D product shot", "where do proposals go".',
      ),
  }),
  execute: async ({ query }) => queryKnowledge(query),
});

export const getModuleDetailsTool = tool({
  description:
    'Get one Qeda surface in full: purpose, route, entry points, primary artifacts, what it can and cannot do, related surfaces, and live counts of what exists there now. ' +
    'Use after queryAppKnowledge when you need to explain or route with specifics.',
  inputSchema: z.object({
    module: z
      .string()
      .min(2)
      .describe(
        `Module id or name — one of: ${APP_MODULES.map((m) => m.id).join(', ')}.`,
      ),
  }),
  execute: async ({ module }) => {
    const found = findAppModule(module);
    if (!found) {
      return {
        success: false as const,
        error: `No Qeda module matches "${module}".`,
        availableModules: APP_MODULES.map((m) => ({ id: m.id, name: m.name, route: m.route })),
      };
    }

    return {
      success: true as const,
      module: found,
      route: found.route,
      counts: getCounts(),
      howToStart: `${found.name} is at ${found.route}. Entry points: ${found.entryPoints.join('; ')}.`,
    };
  },
});

export const appKnowledgeTools = {
  queryAppKnowledge: queryAppKnowledgeTool,
  getModuleDetails: getModuleDetailsTool,
};
