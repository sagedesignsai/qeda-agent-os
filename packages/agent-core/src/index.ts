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

export * from './plan-manager.js';
export * from './plan-tools.js';
export * from './shell-env.js';
export * from './terminal-service.js';
export * from './terminal-parse.js';
export * from './subagent.js';
export type { AgentPlan, PlanItem, PlanItemStatus, AgentPlanEvent } from '@qeda/ipc-contracts';
