/**
 * tools/policies/vision.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Capability classification for the vision tools (tools/vision.ts).
 *
 * All four are read-only inspection operations: they analyze a viewport or a
 * rendered image and return data. They never mutate state and never trigger a
 * side effect, so they derive to `not-applicable` in every approval mode.
 *
 * This is a ToolPolicyMap, not a built approval function. `tools/index.ts`
 * composes it into `chatApprovalPolicy` with the chat map; handing over an
 * already-built function there silently contributes no keys, which left these
 * four tools unclassified and therefore denied at runtime.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ToolPolicyMap } from '../capability.js';

export const visionToolPolicies: ToolPolicyMap = {
  analyzeViewport: { capability: 'read' },
  scorePreview: { capability: 'read' },
  validateComposition: { capability: 'read' },
  checkConsistency: { capability: 'read' },
};
