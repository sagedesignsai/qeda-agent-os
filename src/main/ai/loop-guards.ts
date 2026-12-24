/**
 * main/ai/loop-guards.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Progress-aware stop conditions for ToolLoopAgent.
 *
 * A tight step ceiling cuts off healthy multi-pass generative work (draft →
 * validate → render/review → repair). Raising the ceiling alone risks burning
 * tokens if a model gets stuck repeating the same failing call. `createStallGuard`
 * pairs with a generous `isStepCount` ceiling: it only stops early when the
 * loop makes `maxConsecutiveFailures` steps in a row where every tool call
 * failed (either threw/errored or returned `{ success: false }`).
 */

import type { StepResult, StopCondition, ToolSet } from 'ai';

export interface StallGuardOptions {
  /**
   * Number of consecutive all-failing tool steps before stopping the loop.
   * Defaults to 4.
   */
  maxConsecutiveFailures?: number;
}

function isFailedToolOutput(output: unknown): boolean {
  if (!output || typeof output !== 'object') return false;
  const record = output as Record<string, unknown>;
  return record.success === false || record.ok === false;
}

function isStepAllFailed(step: StepResult<ToolSet, any>): boolean {
  const results = step.toolResults ?? [];
  if (results.length === 0) return false;
  return results.every((res) => {
    const r = res as { isError?: boolean; output?: unknown };
    return r.isError === true || isFailedToolOutput(r.output);
  });
}

/**
 * Returns a ToolLoopAgent StopCondition that halts a stalled loop after
 * `maxConsecutiveFailures` consecutive steps where every tool result failed.
 */
export function createStallGuard(
  options: StallGuardOptions = {},
): StopCondition<ToolSet, any> {
  const threshold = Math.max(2, options.maxConsecutiveFailures ?? 4);

  return ({ steps }) => {
    if (steps.length < threshold) return false;

    let consecutive = 0;
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      if (isStepAllFailed(steps[i])) {
        consecutive += 1;
        if (consecutive >= threshold) return true;
      } else {
        break;
      }
    }
    return false;
  };
}
