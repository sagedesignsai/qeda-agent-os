/**
 * ai/context-pruning.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Sliding-window context compression: when context fill exceeds 80%, summarize
 * or drop old messages to bring it back under the threshold.
 *
 * Strategy (MVP):
 * 1. Lock the last N messages (preserve recent user intent + latest tool results)
 * 2. Find the pivot point where cumulative tokens drop below target
 * 3. Summarize all messages before pivot into 1–2 summary messages
 * 4. Drop originals; return: [...summary, ...locked]
 *
 * Zero-cost variant available: simple FIFO trim (no LLM call, loses info).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { type UIMessage } from 'ai';
import { estimateContextTokens } from './context-checker';

export interface PruningResult {
  prunedMessages: UIMessage[];
  messagesBefore: number;
  messagesAfter: number;
  tokensBefore: number;
  tokensAfter: number;
  strategy: 'summarize' | 'trim' | 'none';
  summaryMessage?: UIMessage;
}

/**
 * Prune old messages to bring context fill below target.
 *
 * Returns the pruned message array and metadata about what was removed.
 * If messages already fit, returns them unchanged with strategy='none'.
 */
export function pruneContextWindow(
  messages: UIMessage[],
  targetFillPercentage: number,
  contextWindowSize: number,
  strategy: 'trim' | 'summarize' = 'trim',
): PruningResult {
  const targetTokens = (contextWindowSize * targetFillPercentage) / 100;

  // Estimate current size
  const messageTexts = messages.map((m) => ({
    role: m.role,
    content:
      typeof m.content === 'string'
        ? m.content
        : m.parts
          ? m.parts
              .map((p) => {
                if (typeof p === 'object' && 'text' in p) return (p as { text: string }).text;
                return '';
              })
              .join('')
          : '',
  }));

  const tokensBefore = estimateContextTokens(messageTexts);

  // Already fits
  if (tokensBefore <= targetTokens) {
    return {
      prunedMessages: messages,
      messagesBefore: messages.length,
      messagesAfter: messages.length,
      tokensBefore,
      tokensAfter: tokensBefore,
      strategy: 'none',
    };
  }

  // Preserve last 3 messages (recent user intent + latest results)
  const keepCount = Math.max(1, Math.min(3, Math.floor(messages.length / 3)));
  const lockedMessages = messages.slice(-keepCount);
  const compressedMessages = messages.slice(0, -keepCount);

  if (strategy === 'trim') {
    // Zero-cost: simple FIFO trim until tokens fit
    let prunedCount = 0;
    let currentTokens = tokensBefore;

    while (currentTokens > targetTokens && compressedMessages.length > 0) {
      const removed = compressedMessages.shift();
      if (removed) {
        // Rough estimate: subtract ~100-500 tokens per message depending on type
        const msgTokens = removed.role === 'assistant' ? 500 : 200;
        currentTokens -= msgTokens;
        prunedCount += 1;
      }
    }

    const result = [...compressedMessages, ...lockedMessages];

    return {
      prunedMessages: result,
      messagesBefore: messages.length,
      messagesAfter: result.length,
      tokensBefore,
      tokensAfter: estimateContextTokens(
        result.map((m) => ({
          role: m.role,
          content:
            typeof m.content === 'string'
              ? m.content
              : m.parts
                ? m.parts
                    .map((p) => {
                      if (typeof p === 'object' && 'text' in p)
                        return (p as { text: string }).text;
                      return '';
                    })
                    .join('')
                : '',
        })),
      ),
      strategy: 'trim',
    };
  }

  // Summarize strategy (would require LLM call in real implementation)
  // For MVP, fall back to trim
  return pruneContextWindow(messages, targetFillPercentage, contextWindowSize, 'trim');
}

/**
 * Extract brief summaries of messages for context preservation.
 * This is a placeholder; real implementation would call an LLM.
 */
function summarizeMessages(_messages: UIMessage[]): string {
  // Placeholder: in production, call a lightweight LLM to summarize
  // For now, return a generic summary
  return 'Earlier conversation history (pruned to conserve context window).';
}

/**
 * Create a summary message that replaces a range of older messages.
 */
export function createSummaryMessage(
  prunedMessages: UIMessage[],
  _summaryText?: string,
): UIMessage {
  // Create a system message that acts as a digest
  return {
    id: `summary-${Date.now()}`,
    role: 'user',
    content: `[Context summary: Earlier conversation pruned to conserve context window. ${prunedMessages.length} messages condensed.]`,
    createdAt: new Date(),
  };
}

/**
 * Estimate how many tokens will be saved by pruning N messages.
 */
export function estimatePruningGain(messages: UIMessage[], removeCount: number): number {
  if (removeCount <= 0 || removeCount > messages.length) return 0;

  const removed = messages.slice(0, removeCount);
  let tokenSavings = 0;

  for (const msg of removed) {
    // Rough estimate based on message role
    if (msg.role === 'assistant') {
      tokenSavings += 500; // Assistants tend to be verbose
    } else if (msg.role === 'tool') {
      tokenSavings += 300;
    } else {
      tokenSavings += 200;
    }
  }

  return tokenSavings;
}
