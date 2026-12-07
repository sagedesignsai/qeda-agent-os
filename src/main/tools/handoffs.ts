/**
 * tools/handoffs.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Honest delegation between surfaces.
 *
 * A handoff tool performs nothing. It names the workspace that owns the work,
 * returns its route, and tells the user what to do when they get there. That is
 * deliberately weaker than a tool that reports `{ status: 'delegated' }`: the
 * model cannot claim it made a video, and the user never opens an empty project
 * expecting to find one.
 *
 * Two shapes:
 *
 *   • `createWorkspaceHandoffTool` — a fixed destination, written once by an
 *     agent that knows exactly which surface it is routing to (chat's
 *     `motionEdit`, `traceEdit`, `presenceCoach`).
 *   • `createOpenWorkspaceTool` — one registry-driven tool for an agent that
 *     decides per turn where work belongs (the Focus Copilot). The module list,
 *     labels and routes come from the Application Knowledgebase, so a new
 *     workspace is routable the day it is registered, not the day this file is
 *     updated.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { tool } from 'ai';
import { z } from 'zod';
import { APP_MODULES, findAppModule } from '../ai/app-knowledge.js';

/** A handoff whose destination is known when the tool is built. */
export function createWorkspaceHandoffTool(opts: {
  label: string;
  route: string;
  /** What the destination owns, in a phrase. */
  what: string;
  description: string;
}) {
  const moduleId = opts.route.replace(/^\//, '');
  return tool({
    description: opts.description,
    inputSchema: z.object({
      task: z.string().describe(`What the user wants done in ${opts.label}`),
      projectId: z
        .string()
        .optional()
        .describe(`${opts.label} project id to continue, if one is already open.`),
    }),
    execute: async ({ task, projectId }) => ({
      status: 'handoff' as const,
      destination: { module: moduleId, label: opts.label, route: opts.route },
      task,
      ...(projectId ? { projectId } : {}),
      message:
        `${opts.what} happens inside ${opts.label}, not in chat. Open ${opts.route} to continue` +
        ` — or call getModuleDetails("${moduleId}") for what ${opts.label} can do there.`,
    }),
  });
}

/**
 * One tool that routes to any registered workspace.
 *
 * Built from the knowledgebase rather than a hard-coded switch so the model sees
 * the same labels and routes the rest of the app describes. `tasks` is refused:
 * an agent holding this tool already has the task verbs, and "handing work to
 * yourself" would be a loop rather than a route.
 *
 * For shell work the caller should prefer `handToTerminal`, which opens a real
 * session; this tool only points at `/terminal`.
 */
export function createOpenWorkspaceTool() {
  const moduleIds = APP_MODULES.map((m) => m.id);

  return tool({
    description:
      'Route work to the Qeda workspace that owns it when the work is not the task board. ' +
      'Tasks decides, schedules and tracks work; the owning surface does it. Call this instead of ' +
      'pretending to edit a document, video take, 3D scene, animation, track, site or campaign here. ' +
      'It returns the destination, its route, and what the user can do there — it performs no edit. ' +
      'Use handToTerminal instead when the job needs a shell session. If you do not know which ' +
      'surface owns the job, call queryAppKnowledge first rather than guessing.',
    inputSchema: z.object({
      module: z
        .string()
        .min(2)
        .describe(`Workspace id — one of: ${moduleIds.join(', ')}.`),
      task: z
        .string()
        .min(3)
        .max(2000)
        .describe(
          'The concrete next step for that workspace, written as an instruction the user can follow.',
        ),
      projectId: z
        .string()
        .optional()
        .describe('Project to continue in, when the work belongs to one.'),
    }),
    execute: async ({ module, task, projectId }) => {
      const found = findAppModule(module);

      if (!found) {
        return {
          success: false as const,
          error: `No Qeda workspace matches "${module}".`,
          availableModules: APP_MODULES.map((m) => ({
            id: m.id,
            name: m.name,
            route: m.route,
          })),
        };
      }

      if (found.id === 'tasks') {
        return {
          success: false as const,
          error:
            'That work belongs to Tasks itself — use createTask, addSteps, completeStep, scheduleBlock or updateTask instead of handing it to another workspace.',
        };
      }

      return {
        status: 'handoff' as const,
        destination: {
          module: found.id,
          label: found.name,
          route: found.route,
        },
        task,
        ...(projectId ? { projectId } : {}),
        message:
          `${found.name} owns this: ${found.purpose} Open ${found.route} to continue. ` +
          `It can ${found.canDo.slice(0, 3).join('; ').toLowerCase()}. ` +
          `Call getModuleDetails("${found.id}") for its entry points and live counts.`,
      };
    },
  });
}
