/**
 * main/tools/motion-capability-tool.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * getMotionCapability — the queryable capability surface over the Motion
 * engine (Trace getTraceCapability equivalent). Derived from the live
 * registry; never hand-written prose.
 *
 * Also serves the NORMATIVE copilot contract from `docs/motion-2/`. The
 * contract is loaded from disk on every call (not baked into the prompt) so a
 * docs edit changes agent behavior without a rebuild — the same
 * "current documentation over memorized API" rule the Remotion skills use.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from '../runtime';
import { tool } from 'ai';
import { z } from 'zod';
import { discoverMotionCapability } from '../ai/motion-capability';
import { describeMotionEngine } from '../../lib/motion/engine-contract';

/** Read the copilot contract from the app bundle, falling back to the source tree. */
async function readMotionContract(): Promise<string | null> {
  const candidates = [
    // Packaged app: extraResources land beside app.asar, not inside it.
    ...(typeof process.resourcesPath === 'string'
      ? [path.join(process.resourcesPath, 'docs', 'motion-2', 'copilot-contract.md')]
      : []),
    ...(typeof app?.getAppPath === 'function'
      ? [path.join(app.getAppPath(), 'docs', 'motion-2', 'copilot-contract.md')]
      : []),
    path.join(process.cwd(), 'docs', 'motion-2', 'copilot-contract.md'),
  ];
  for (const candidate of candidates) {
    try {
      return await readFile(candidate, 'utf-8');
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function buildCompactManifest() {
  const full = describeMotionEngine();
  const nodeTypesByCategory: Record<string, string[]> = {};
  for (const node of full.nodes) {
    (nodeTypesByCategory[node.category] ??= []).push(node.id);
  }
  return {
    contractVersion: full.contractVersion,
    engine: full.engine,
    documentSchemaVersion: full.documentSchemaVersion,
    counts: {
      nodes: full.nodes.length,
      operations: full.operations.length,
      recipes: full.recipes.length,
    },
    nodeTypesByCategory,
    operationIds: full.operations.map((op) => op.id),
    recipes: full.recipes.map((r) => ({
      id: r.id,
      label: r.label,
      description: r.description,
    })),
  };
}

export function createMotionCapabilityTool() {
  return tool({
    description:
      'Load the Motion copilot contract and grounded capability guidance. Returns the NORMATIVE contract ' +
      '(mutation rules, hard rules, budgets, verification commands, "done means") plus suggested composition ' +
      'patterns, matching node types, available recipes, and a compact manifest by default. ' +
      'Pass include="manifest" only when you need full JSON schemas for every node/op. ' +
      'Call this ONCE per new scene or multi-node change; for simple single-node tweaks, skip it.',
    inputSchema: z.object({
      query: z.string().min(3).max(500).describe('What you want to build or know, e.g. "How do I build a product hero shot?"'),
      include: z
        .enum(['compact', 'manifest'])
        .optional()
        .default('compact')
        .describe('Default "compact" returns node-type ids by category, op ids, and recipes (<25 KB). Use "manifest" for the full ~200 KB schema dump.'),
    }),
    execute: async ({ query, include }) => {
      const capability = discoverMotionCapability(query);
      const contract = await readMotionContract();
      const manifest =
        include === 'manifest' ? describeMotionEngine() : buildCompactManifest();
      return { ...capability, manifest, contract };
    },
  });
}

export type MotionCapabilityTool = ReturnType<typeof createMotionCapabilityTool>;