/**
 * Extracted @qeda/agent-core helpers stay pure and Electron-independent.
 */

import {
  deriveApproval,
  estimateContextTokens,
  evaluateContextFill,
  normalizeUsage,
  pruneContextWindow,
} from '@qeda/agent-core';

describe('@qeda/agent-core', () => {
  it('derives approval from capability class', () => {
    expect(deriveApproval({ capability: 'read' })).toBe('not-applicable');
    expect(deriveApproval({ capability: 'destructive' })).toBe('user-approval');
  });

  it('evaluates context fill without a database handle', () => {
    const tokens = estimateContextTokens([
      { role: 'user', content: 'hello world' },
    ]);
    expect(tokens).toBeGreaterThan(0);
    expect(evaluateContextFill(10, 100).status).toBe('safe');
    expect(evaluateContextFill(90, 100).status).toBe('warning');
    expect(evaluateContextFill(99, 100).status).toBe('critical');
  });

  it('normalizes Anthropic cache tokens out of input totals', () => {
    expect(
      normalizeUsage({
        inputTokens: 100,
        outputTokens: 20,
        cacheReadInputTokens: 40,
        cacheCreationInputTokens: 10,
      }),
    ).toEqual({
      inputTokens: 50,
      outputTokens: 20,
      cacheCreatedTokens: 10,
      cacheReadTokens: 40,
    });
  });

  it('prunes a conversation that exceeds the target fill', () => {
    const messages = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      parts: [{ type: 'text', text: 'token '.repeat(80) }],
    })) as never;
    const result = pruneContextWindow(messages, 20, 100, 'trim');
    expect(result.messagesAfter).toBeLessThanOrEqual(result.messagesBefore);
  });
});
