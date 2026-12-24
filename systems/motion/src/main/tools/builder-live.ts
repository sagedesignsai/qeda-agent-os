/**
 * main/tools/builder-live.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * First-party tools for the live Blender session used by Model Builder.
 *
 * These are intentionally small and deterministic. They replace the loose
 * "call execute_blender_code through the MCP manager" path with a typed
 * service the panel and the agent share.
 */

import { tool } from 'ai';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from '../runtime';

import { builderLiveService } from '../blender/live/service.js';
import { launchLiveBlender } from '../blender/live/session.js';
import { ARCHITECTURE_TOOLKIT_PY } from '../blender/architecture/toolkit.js';

export interface BuilderLiveToolsOptions {
  /** Prepend the Architect helper library to execute calls. */
  architectureToolkit?: boolean;
}

export function createBuilderLiveTools(options: BuilderLiveToolsOptions = {}) {
  const status = tool({
    description:
      'Check whether the live Blender session is connected. Returns Blender version, addon protocol, active scene and the last error.',
    inputSchema: z.object({}),
    execute: async () => builderLiveService.getStatus(),
  });

  const connect = tool({
    description:
      'Connect to the open Blender session through the MCP for Blender add-on socket. Use when the panel says Blender is disconnected.',
    inputSchema: z.object({}),
    execute: async () => builderLiveService.connect(),
  });

  const launch = tool({
    description:
      'Launch the GUI Blender app and connect to its MCP for Blender socket. Use when Blender is not running and the user wants you to open it; an already-answering Blender is adopted instead of duplicated. Does not install the add-on.',
    inputSchema: z.object({}),
    execute: async () => launchLiveBlender(),
  });

  const inspect = tool({
    description:
      'Read the live Blender scene: active scene, frame range, fps, camera, collections/objects, visibility and materials. Read-only; call this before modelling.',
    inputSchema: z.object({
      query: z
        .string()
        .max(120)
        .optional()
        .describe('Only return objects whose name contains this text.'),
      limit: z.number().int().min(1).max(250).default(80),
    }),
    execute: async ({ query, limit }) => {
      const snapshot = await builderLiveService.snapshot();
      const needle = query?.trim().toLowerCase();
      const objects = snapshot.objects
        .filter(
          (object) => !needle || object.name.toLowerCase().includes(needle),
        )
        .slice(0, limit);
      return {
        success: true,
        sceneName: snapshot.sceneName,
        objectCount: snapshot.objectCount,
        frameCurrent: snapshot.frameCurrent,
        frameStart: snapshot.frameStart,
        frameEnd: snapshot.frameEnd,
        fps: snapshot.fps,
        camera: snapshot.camera,
        truncated:
          snapshot.truncated || objects.length < snapshot.objects.length,
        objects,
      };
    },
  });

  const viewport = tool({
    description:
      'Capture the current Blender viewport as a PNG and return its URL. Use it to show the user what the scene looks like; the image itself is displayed in the live panel.',
    inputSchema: z.object({
      maxSize: z.number().int().min(320).max(1600).default(960),
      sessionId: z
        .string()
        .max(120)
        .optional()
        .describe('Builder session id, so frames are grouped and cleaned up.'),
    }),
    execute: async ({ maxSize, sessionId }) =>
      builderLiveService.viewport({
        sessionId: sessionId ?? 'default',
        maxSize,
      }),
  });

  const execute = tool({
    description:
      'Run Python in the live Blender session. Use the architecture helpers when they are loaded. Do not create final cameras, lights, environment, turntables or timeline content. Exports and file paths are owned by the other tools. This tool requires user approval.',
    inputSchema: z.object({
      code: z
        .string()
        .min(1)
        .max(60_000)
        .describe('Blender Python to execute in the open session.'),
      timeoutMs: z
        .number()
        .int()
        .min(1_000)
        .max(180_000)
        .default(120_000)
        .describe('Command timeout. Long booleans/remeshes may need more.'),
      reason: z
        .string()
        .max(240)
        .optional()
        .describe('One-line description of what this code changes.'),
    }),
    execute: async ({ code, timeoutMs }) => {
      const scopedCode = options.architectureToolkit
        ? `${ARCHITECTURE_TOOLKIT_PY}\n\n# ── Agent script ───────────────────────────────────────────────\n${code}`
        : code;
      const result = await builderLiveService.execute(scopedCode, timeoutMs);
      return {
        success: true as const,
        executed: result.executed,
        output: result.result,
      };
    },
  });

  const select = tool({
    description:
      'Select objects in the live Blender viewport so the user can see what you are working on. Read-only for geometry.',
    inputSchema: z.object({
      names: z.array(z.string().min(1).max(120)).min(1).max(80),
    }),
    execute: async ({ names }) => ({
      success: true as const,
      selected: await builderLiveService.selectObjects(names),
    }),
  });

  const frame = tool({
    description:
      'Set the live Blender scene frame. Use for inspecting an animation or a reference camera without changing the timeline.',
    inputSchema: z.object({
      frame: z.number().int().min(0).max(1_000_000),
    }),
    execute: async ({ frame }) => ({
      success: true as const,
      frame: await builderLiveService.setFrame(frame),
    }),
  });

  const exportScene = tool({
    description:
      'Export objects from the live Blender scene to a temporary GLB. For a proper Model Builder package use builder.architect.export, which exports collections and stages them into the project bundle. This raw export is for inspection or a manual follow-up.',
    inputSchema: z.object({
      objectNames: z.array(z.string().min(1).max(160)).max(200).optional(),
      selectionOnly: z.boolean().default(false),
    }),
    execute: async ({ objectNames, selectionOnly }) => {
      const directory = path.join(
        app.getPath('userData'),
        'builder-live',
        'exports',
      );
      await fs.mkdir(directory, { recursive: true });
      const target = path.join(
        directory,
        `export-${Date.now()}-${randomBytes(3).toString('hex')}.glb`,
      );
      const result = await builderLiveService.exportScene({
        filepath: target,
        objectNames,
        selectionOnly,
      });
      return {
        success: true as const,
        path: result.path,
        bytes: result.bytes,
        objects: result.exported,
      };
    },
  });

  const pick = tool({
    description:
      'Turn a normalized click on the last live viewport capture into a Blender object. Used by the panel, not normally by the agent.',
    inputSchema: z.object({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
    }),
    execute: async ({ x, y }) => builderLiveService.pick({ x, y }),
  });

  return {
    'builder.live.status': status,
    'builder.live.connect': connect,
    'builder.live.launch': launch,
    'builder.live.inspect': inspect,
    'builder.live.viewport': viewport,
    'builder.live.execute': execute,
    'builder.live.select': select,
    'builder.live.frame': frame,
    'builder.live.export': exportScene,
    'builder.live.pick': pick,
  };
}
