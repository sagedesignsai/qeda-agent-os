/**
 * tools/policies/model-builder.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Approval policy for Model Builder's first-party tool surface.
 *
 * Arbitrary Python in the user's open Blender session is the one destructive
 * capability, so it always asks. Everything else is local and reversible:
 * generated assets are staged into the project bundle, imports are ordinary
 * undoable Motion ops, and inspection is read-only.
 */

import { createApprovalPolicy, type ToolPolicyMap } from '../capability.js';
import { coreToolPolicies } from './core.js';

const policies: ToolPolicyMap = {
  // Shared core toolkit. Model Builder gets project context, web docs, vision
  // and illustration alongside its Blender/Motion tools.
  ...coreToolPolicies,

  // ── Plan ──────────────────────────────────────────────────────────────────
  createPlan: { capability: 'write-local' },
  updatePlanItem: { capability: 'write-local' },

  // ── Headless asset generation ─────────────────────────────────────────────
  'blender.asset.generate': { capability: 'write-local' },
  'blender.asset.import': { capability: 'write-local' },
  'blender.session.sync': { capability: 'write-local' },
  'blenderSpecialist.buildAsset': { capability: 'write-local' },

  // ── Builder package ───────────────────────────────────────────────────────
  'builder.package.status': { capability: 'read' },
  'builder.package.audit': { capability: 'read' },
  'builder.package.reset': { capability: 'write-local' },
  'builder.package.finalize': { capability: 'write-local' },

  // ── Live Blender ──────────────────────────────────────────────────────────
  'builder.live.status': { capability: 'read' },
  'builder.live.connect': { capability: 'read' },
  'builder.live.launch': { capability: 'write-local' },
  'builder.live.inspect': { capability: 'read' },
  'builder.live.viewport': { capability: 'read' },
  'builder.live.pick': { capability: 'read' },
  'builder.live.select': { capability: 'write-local' },
  'builder.live.frame': { capability: 'write-local' },
  'builder.live.export': { capability: 'write-local' },
  'builder.live.execute': {
    capability: 'destructive',
    approval: 'user-approval',
    reason:
      'Runs arbitrary Python in the user’s live Blender session; changes can be irreversible outside Motion undo.',
  },

  // ── Architect (added in the same phase as the tools) ──────────────────────
  'builder.architect.reference.list': { capability: 'read' },
  'builder.architect.helpers': { capability: 'read' },
  'builder.architect.reset': { capability: 'write-local' },
  'builder.architect.camera': { capability: 'write-local' },
  'builder.architect.camera_view': { capability: 'write-local' },
  'builder.architect.preview': { capability: 'read' },
  'builder.architect.compare': { capability: 'read' },
  'builder.architect.audit': { capability: 'read' },
  'builder.architect.export': { capability: 'write-local' },
} as const;

const approval = createApprovalPolicy(policies, { onUnclassified: 'deny' });

/**
 * Model Builder approval policy.
 *
 * First-party tools use the strict table above. Dynamic tools can only come
 * from the configured MCP-for-Blender server (the loader filters to it), so
 * read-only live helpers may run without a prompt; code execution and paid 3D
 * generation still ask. This is narrower than the generic "all dynamic calls
 * ask" rule, and is safe only because the builder never loads arbitrary MCP
 * servers.
 */
export function createBuilderApprovalPolicy() {
  return (options: { toolCall: { toolName: string; dynamic?: boolean } }) => {
    const name = options.toolCall.toolName.toLowerCase();
    if (options.toolCall.dynamic || name.startsWith('mcp_')) {
      if (name.includes('execute_blender_code'))
        return 'user-approval' as const;
      if (name.includes('generate_3d')) return 'user-approval' as const;
      if (name.includes('generate_gaussian_world'))
        return 'user-approval' as const;
      return 'not-applicable' as const;
    }
    return approval(options);
  };
}

export { policies as builderToolPolicies };
