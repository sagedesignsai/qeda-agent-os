/**
 * @qeda/agent-core
 *
 * Electron-independent agent runtime primitives: capability policy, approval
 * mode, context budget/pruning, and usage normalization.
 */

export const AGENT_CORE_PACKAGE = '@qeda/agent-core' as const;

export * from './approval-mode.js';
export * from './capability.js';
export * from './context-budget.js';
export * from './context-pruning.js';
export * from './usage.js';
export type {
  MessageUsage,
  SessionUsageSummary,
  UsageDashboardData,
  ContextDiagnosticsData,
} from './usage-types.js';
