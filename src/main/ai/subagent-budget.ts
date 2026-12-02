/**
 * ai/subagent-budget.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Allocate context budget fairly across nested subagents (copilots).
 *
 * Subagents are:
 *  - focusPlan (task breakdown, scheduling)
 *  - studioEdit (video editing)
 *  - correspondenceDraft (letter drafting)
 *  - motionEdit (3D scene editing)
 *  - traceEdit (2D vector animation)
 *  - presenceCoach (social media planning)
 *
 * When called from parent (chat agent), remaining budget is divided fairly.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface SubagentBudget {
  parentTokens: number;
  parentRemaining: number;
  subagentCount: number;
  allocatedPerSubagent: number;
  avgTokensPerStep: number;
}

/**
 * Allocate context budget to subagents.
 *
 * Simple strategy: divide remaining budget equally among subagents,
 * reserve 20% for parent to continue after subagent returns.
 */
export function allocateSubagentBudget(
  parentRemaining: number,
  subagentCount: number,
): SubagentBudget {
  // Reserve 20% for parent to handle subagent results
  const availableForSubagents = parentRemaining * 0.8;
  const allocatedPerSubagent = Math.floor(availableForSubagents / subagentCount);

  return {
    parentTokens: 0, // Will be populated by parent
    parentRemaining,
    subagentCount,
    allocatedPerSubagent,
    avgTokensPerStep: allocatedPerSubagent / 20, // Assuming ~20 steps per subagent
  };
}

/**
 * Check if subagent has exhausted its budget.
 */
export function isSubagentBudgetExhausted(
  consumedTokens: number,
  allocatedBudget: number,
): boolean {
  return consumedTokens >= allocatedBudget * 0.95; // 95% threshold
}
