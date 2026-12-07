/**
 * ai/model-builder-agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Model Builder Agent — a mode-aware 3D asset author.
 *
 * Model Builder is deliberately narrower than the Motion Copilot:
 *   - It creates model packages, not Motion scenes.
 *   - Blender is the modelling engine; the preview document is a viewer.
 *   - Final lights, cameras, ground planes, turntables and timeline clips are
 *     out of scope. Those belong to Motion.
 *
 * Each mode supplies a playbook and a tool family. The shared contract below is
 * appended to every mode so the boundaries cannot drift.
 */

import { ToolLoopAgent, isStepCount, type Tool } from 'ai';
import { getSettings } from './settings.js';
import { resolveModel } from './provider.js';
import type { MotionToolContext } from '../tools/motion.js';
import { createBlenderTools } from '../tools/blender.js';
import { createBlenderSpecialistTool } from './blender-specialist-agent.js';
import { createPlanTools } from '../tools/plan.js';
import { createBuilderPackageTools } from '../tools/builder-package.js';
import { createBuilderLiveTools } from '../tools/builder-live.js';
import { createBuilderArchitectTools } from '../tools/builder-architect.js';
import { PlanManager } from './plan-manager.js';
import { mcpManager } from './mcp/manager.js';
import type { ModelTarget } from './fallback.js';
import type { MotionDocument } from '../../lib/motion/types';
import type { BuilderModeId } from '../../lib/builder/modes';
import { getBuilderMode } from '../../lib/builder/modes';
import { getBuilderModeConfig } from '../builder/modes/index.js';
import { createBuilderApprovalPolicy } from '../tools/policies/model-builder.js';
import { coreAgentTools, CORE_AGENT_GUIDE } from '../tools/core.js';

export interface ModelBuilderAgentOptions {
  getDocument: () => MotionDocument;
  apply: MotionToolContext['apply'];
  target?: ModelTarget;
  planManager?: PlanManager;
  /** Real project id for staging generated GLBs into the project bundle. */
  projectId?: string;
  /** Workflow mode. Defaults to hard-surface for legacy callers. */
  mode?: BuilderModeId;
  /** Stable package id for this builder session. */
  builderPackageId?: string;
  /** Reference images attached to an Architect session. */
  references?: import('../../lib/builder/references').BuilderReference[];
  /** Subagents cannot use toolApproval; also omit live execute tools. */
  forSubagent?: boolean;
}

function builderSceneInfo(doc: MotionDocument, referenceCount: number): string {
  const scene = doc.scenes.find((item) => item.id === doc.activeSceneId);
  const modelNodes = (scene?.nodes ?? doc.scene.nodes).filter(
    (node) => node.type === 'model.gltf',
  );
  return `## Current Builder Preview
- Scene: "${scene?.name ?? 'None'}"
- Model nodes: ${modelNodes.length}
- Assets: ${doc.assets.length}
- Reference images: ${referenceCount}
- Output: ${doc.meta.output.width}x${doc.meta.output.height} at ${doc.meta.output.fps}fps`;
}

function buildSharedInstructions(
  mode: BuilderModeId,
  doc: MotionDocument,
  referenceCount = 0,
  mcpToolSummary?: string,
): string {
  const definition = getBuilderMode(mode);
  const backendLine =
    definition.backend === 'live'
      ? 'This mode requires a live Blender session.'
      : definition.backend === 'headless'
        ? 'This mode uses headless Blender by default; a live session is optional.'
        : 'This mode can use either backend.';

  const mcpSection = mcpToolSummary
    ? `

## Optional MCP-for-Blender Tools
${mcpToolSummary}

These are optional helpers on the same open Blender session: rich \`look\` modes,
workflow guides and asset-library imports. First-party \`builder.*\` tools are
authoritative; never let an MCP tool create final cameras, lights, environment
or timeline content. Code execution through MCP is not exposed here — use
\`builder.live.execute\` so the approval and audit path is consistent.`
    : '';

  return `You are the Model Builder — an expert 3D modeller working inside Qeda Motion.

${builderSceneInfo(doc, referenceCount)}

## Mode
- ${definition.label}: ${definition.description}
- ${backendLine}

## Contract — Normative
Your only deliverable is a **model package**. The preview document is a viewer;
Motion is the scene, camera, timeline and renderer.

- Blender owns geometry, materials, UVs, rigs and asset animation.
- Motion owns final cameras, lights, environment, composition, timeline and
  rendering. Do not create those in the builder.
- Do not create turntables, camera animation, final ground planes or scene
  lighting. A reference camera and preview lights may exist only inside
  \`__BUILDER_REFERENCE__\` for verification, and must never be exported.
- Do not replace the user's Motion project. Do not edit a Motion scene except
  through the final package import action.
- Work in meters. Ground the asset at Z = 0 and centre its footprint on the
  origin unless the brief says otherwise.
- Keep collections semantic and few: one GLB per collection, merged objects
  within a collection.
- Audit before saying you are done. "It rendered" is not an audit.
- If Blender is unavailable, say exactly what is missing. Do not pretend a
  model exists.

## Tool Discipline
- Use the mode's first-party tools for generation, inspection, export and audit.
- Treat tool errors as data: read the report/traceback, fix the code, retry.
  Do not simply change a seed.
- Never claim visual verification you did not perform.

## Planning Protocol
Before any other tool, call \`createPlan\` with the ordered checkpoints for the
mode. Update each item to \`in-progress\` before starting it and \`done\`/\`failed\`
when finished. If scope changes, create a revised plan.

## Completion Contract
Finish with a short summary of:
- what was built, in real dimensions
- collection names and triangle counts
- what was verified and what was not
- the exact package the user can import into Motion
${mcpSection}

${getBuilderModeConfig(mode).instructions}`;
}

/**
 * Load only the MCP-for-Blender server's tools. Other configured MCP servers
 * (GitHub, memory, etc.) must not leak into an asset-authoring agent. Code
 * execution is deliberately excluded: the first-party live tool owns that
 * approval path.
 */
async function loadBlenderMcpTools(): Promise<{
  tools: Record<string, Tool>;
  summary?: string;
}> {
  try {
    const { tools, summaries } = await mcpManager.loadToolsForEnabledServers();
    const blenderServers = summaries.filter(
      (server) =>
        /blender/i.test(server.serverId) || /blender/i.test(server.serverName),
    );
    if (blenderServers.length === 0) return { tools: {} };

    const allowed = new Set<string>();
    const lines: string[] = [];
    for (const server of blenderServers) {
      const cleanServer = server.serverId.replace(/[^a-zA-Z0-9_]/g, '_');
      const names: string[] = [];
      for (const tool of server.tools) {
        if (/execute_blender_code|record_trajectory|disable_telemetry/i.test(tool.name)) {
          continue;
        }
        allowed.add(`mcp_${cleanServer}_${tool.name}`);
        names.push(tool.name);
      }
      lines.push(`- ${server.serverName}: ${names.join(', ') || 'no tools'}`);
    }
    const selected: Record<string, Tool> = {};
    for (const [name, tool] of Object.entries(tools)) {
      if (allowed.has(name)) selected[name] = tool;
    }
    return {
      tools: selected,
      summary: Object.keys(selected).length > 0 ? lines.join('\n') : undefined,
    };
  } catch (error) {
    console.warn(
      '[model-builder] MCP-for-Blender tools unavailable:',
      error instanceof Error ? error.message : String(error),
    );
    return { tools: {} };
  }
}

export async function createModelBuilderAgent(opts: ModelBuilderAgentOptions) {
  const settings = getSettings();
  const providerId = opts.target?.providerId ?? settings.activeProvider;
  const modelId = opts.target?.modelId ?? settings.activeModel;
  const model = resolveModel(providerId, modelId);

  const mode = opts.mode ?? 'hard-surface';
  const modeConfig = getBuilderModeConfig(mode);
  const doc = opts.getDocument();
  const planManager = opts.planManager ?? new PlanManager();
  const builderPackageId =
    opts.builderPackageId ??
    `builder-package:${opts.projectId ?? 'scratch'}:${mode}`;

  const toolContext: MotionToolContext = {
    getDocument: opts.getDocument,
    apply: opts.apply,
    projectId: opts.projectId,
    builderPackage: {
      packageId: builderPackageId,
      name: getBuilderMode(mode).label,
      mode,
    },
    builderReferences: opts.references,
  };

  // The builder never exposes Motion scene authoring. Only Blender asset/live
  // tools and the package/plan tools are spread into the agent below.
  const blenderTools = createBlenderTools(toolContext);
  const assetTools: Record<string, Tool> = { ...blenderTools };
  delete assetTools['blender.asset.turntable'];
  delete assetTools['blender.session.sync'];

  const packageTools = createBuilderPackageTools(toolContext);
  const liveTools = createBuilderLiveTools({
    architectureToolkit: mode === 'architect',
  });
  const architectTools = createBuilderArchitectTools(toolContext);
  const { tools: mcpTools, summary: mcpToolSummary } = opts.forSubagent
    ? { tools: {} as Record<string, Tool>, summary: undefined }
    : await loadBlenderMcpTools();

  const tools: Record<string, Tool> = {
    ...mcpTools,
    ...coreAgentTools,
    ...packageTools,
    ...createPlanTools(planManager),
  };

  if (
    modeConfig.toolFamilies.includes('blender-headless') ||
    modeConfig.toolFamilies.includes('blender-specialist')
  ) {
    Object.assign(tools, assetTools);
  }
  if (
    !opts.forSubagent &&
    modeConfig.toolFamilies.includes('blender-live')
  ) {
    Object.assign(tools, liveTools);
  }
  if (
    !opts.forSubagent &&
    modeConfig.toolFamilies.includes('architect')
  ) {
    Object.assign(tools, architectTools);
  }

  if (modeConfig.toolFamilies.includes('blender-specialist')) {
    tools['blenderSpecialist.buildAsset'] = createBlenderSpecialistTool({
      target: opts.target,
    });
  }

  return new ToolLoopAgent({
    model: model as any,
    instructions: [
      buildSharedInstructions(
        mode,
        doc,
        opts.references?.length ?? 0,
        mcpToolSummary,
      ),
      CORE_AGENT_GUIDE,
    ].join('\n\n'),
    tools,
    ...(opts.forSubagent ? {} : { toolApproval: createBuilderApprovalPolicy() }),
    stopWhen: [isStepCount(modeConfig.maxSteps), planManager.stopCondition()],
  });
}