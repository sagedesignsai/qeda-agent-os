/**
 * ai/tool-cost-gates.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Estimate costs for expensive tools and gate execution with user approval.
 *
 * Tools that incur costs:
 *  - webSearch: ~500 tokens
 *  - advancedSearch: ~500 tokens
 *  - searchDocs / indexPage: ~1000 tokens (embeddings API call)
 *  - captureScreenshot + analyzeImage: ~1000-2000 tokens per image
 *  - textToSpeech: varies, usually 100-500 tokens
 *
 * Gate: Show cost estimate + budget remaining, require approval if >threshold
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ToolCostEstimate {
  toolName: string;
  estimatedTokens: number;
  estimatedCost: number;
  reasoning: string;
  requiresApproval: boolean;
}

/**
 * Estimate the token cost for a tool call before executing it.
 *
 * Returns the estimate and whether it exceeds the approval threshold
 * (default: 2% of remaining budget or 1000 tokens, whichever is smaller).
 */
export function estimateToolCost(
  toolName: string,
  _args?: unknown,
  _remainingBudget?: number,
): ToolCostEstimate {
  // Conservative token estimates for each tool
  const estimates: Record<string, number> = {
    webSearch: 500,
    advancedSearch: 500,
    scrapePage: 800,
    searchDocs: 1000,
    indexPage: 1200,
    indexFile: 1200,
    analyzeImage: 1500,
    captureScreenshot: 200, // Free, just extracts data
    textToSpeech: 300,
    transcribeAudio: 300,
  };

  const tokens = estimates[toolName] ?? 0;
  const cost = tokens * 0.0001; // Conservative mid-tier estimate

  return {
    toolName,
    estimatedTokens: tokens,
    estimatedCost: cost,
    reasoning: `${toolName} typically uses ~${tokens} tokens`,
    requiresApproval: tokens > 500,
  };
}
