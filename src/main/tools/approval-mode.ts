/**
 * tools/approval-mode.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * How much the agent is allowed to do without stopping for a human.
 *
 * The capability framework (tools/capability.ts) answers a single question:
 * "what does this call need?" This module answers the orthogonal one: "how much
 * friction does the user want right now?" Keeping them apart means a mode is a
 * small transformation over a derived status, not a second policy table — so
 * adding a mode cannot reclassify a tool or silently widen what an agent holds.
 *
 * The mode is process-wide and is read lazily on every tool call, so switching
 * it never requires rebuilding a cached agent. Main seeds it from settings at
 * startup (`main.ts`) and on every `settings:save` (ipc/handlers/settings.ts).
 *
 * Safety floor: every mode keeps `createApprovalPolicy`'s fail-closed behaviour
 * for tools that have no capability class. A bypass is a decision about work
 * the policy already understands, never permission to run an unknown surface.
 *
 * Deliberately dependency-free (no Electron, no settings import) so the policy
 * derivation stays unit-testable without booting the app.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type ApprovalMode = 'supervised' | 'agent' | 'autopilot';

export interface ApprovalModeDefinition {
  id: ApprovalMode;
  label: string;
  /** One line, shown under the label in Settings. */
  description: string;
  /** The exact gated classes this mode stops asking about. */
  bypasses: string;
}

export const APPROVAL_MODES: readonly ApprovalModeDefinition[] = [
  {
    id: 'supervised',
    label: 'Supervised',
    description:
      'Ask before irreversible or metered work. Every other call runs freely.',
    bypasses: 'Nothing — destructive and cost tools ask.',
  },
  {
    id: 'agent',
    label: 'Agent',
    description:
      'Trust the agent with reversible and metered work; keep the stop for irreversible operations.',
    bypasses: 'Cost tools and write-local overrides. Destructive tools still ask.',
  },
  {
    id: 'autopilot',
    label: 'Autopilot',
    description:
      'Never stop for approval. Classified tools run unattended; unclassified tools are still refused.',
    bypasses: 'Destructive and cost tools, plus dynamic calls.',
  },
];

export const DEFAULT_APPROVAL_MODE: ApprovalMode = 'supervised';

let currentMode: ApprovalMode = DEFAULT_APPROVAL_MODE;

/**
 * Coerce a persisted or renderer-supplied value to a known mode.
 *
 * Unknown values fall back to `supervised` on purpose: a typo in settings.json
 * must never select the mode with the fewest prompts.
 */
export function normalizeApprovalMode(value: unknown): ApprovalMode {
  return value === 'agent' || value === 'autopilot' ? value : 'supervised';
}

/** Set the mode for this process. Invalid values degrade to `supervised`. */
export function setApprovalMode(mode: unknown): void {
  currentMode = normalizeApprovalMode(mode);
}

/** The mode every `createApprovalPolicy` call should consult. */
export function getApprovalMode(): ApprovalMode {
  return currentMode;
}
