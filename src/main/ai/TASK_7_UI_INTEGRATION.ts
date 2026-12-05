/**
 * Guidance for Task 7: Integrate usage display into chat UI
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THE UI NEEDS TO DO:
 *
 * 1. Extend UIMessage type to include usage metadata:
 *    ```typescript
 *    interface UIMessage {
 *      // ... existing fields ...
 *      usage?: {
 *        inputTokens: number;
 *        outputTokens: number;
 *        cacheTokens: number;
 *        estimatedCost: number;  // USD
 *      };
 *    }
 *    ```
 *
 * 2. Display on each assistant message:
 *    - Small badge: "[42 tokens, $0.0013]" bottom-right corner
 *    - On hover: show breakdown (input/output/cache tokens separately)
 *    - Font: 11px, gray-500, subtle styling
 *    - Format cost as: `$0.0013` (4 decimals for sub-penny costs)
 *
 * 3. Display in chat header (top bar):
 *    - Current session total: "Session: 1,234 tokens ($0.42)"
 *    - Free tier budget remaining: "Groq free: 15,432 requests left"
 *    - Or: "Unlimited" for paid models
 *    - Only show when session has usage data
 *
 * 4. Update in real-time:
 *    - After each turn completes, fetch usage:dashboard-data to show latest spend
 *    - Animate the badge in (fade-in, 300ms)
 *    - Update header on each completion
 *
 * 5. Handle states:
 *    - Loading: show skeleton badge while streaming
 *    - Error: if usage capture fails, omit badge (don't break UI)
 *    - Budget exhausted: show warning badge in red when >90% of free tier used
 *
 * INTEGRATION POINTS IN EXISTING CODE:
 *
 * - `hooks/use-agent-chat.ts`: After fullStream ends, inject usage into the
 *   final message via the `parts` array (new part type `usage` or add to existing)
 * - `components/chat/MessageBubble.tsx`: Render the usage badge after text content
 * - `components/chat/ChatHeader.tsx`: Add session usage indicator
 * - `pages/Chat.tsx`: After turn completes, call `usage:dashboard-data` IPC
 *   and update Zustand store with current spend
 *
 * DATA FLOW:
 *
 * Agent streams → agent-chat handler captures usage →
 * agent:stream-done emitted → UI reconstructs message with usage →
 * usage:dashboard-data IPC call → UI renders badge + header
 *
 * STYLING GUIDELINES:
 *
 * - Badge placement: absolute, bottom-right of message bubble (8px offset)
 * - Color: gray-500 for normal, red-500 for >90% budget
 * - Font: Mono (Monaco/Courier) for numeric values
 * - Desktop: Show always; Mobile: Show on tap
 * - Animation: Fade in 300ms after message renders
 *
 * ─────────────────────────────────────────────────────────────────────────────
 */

// This file exists for documentation. No code is in the UI layer yet;
// the backend (agent-chat, usage-capture) is complete and ready for UI consumption.
export const TASK_7_NOTES = `
Task 7 requires React component changes in the renderer layer.
The backend is complete and ready:
- agent-chat handler captures usage after each turn
- captureUsage() persists to database
- usage:dashboard-data provides aggregated spend

The UI should:
1. Listen for agent:stream-done events
2. Fetch usage:dashboard-data after turn completion
3. Display cost badge on each assistant message
4. Show session total in chat header
5. Update in real-time as tokens are consumed

No additional main/ipc work needed; this is pure React/UI.
`;
