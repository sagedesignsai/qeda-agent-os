export const CHATGPT_USAGE_LIMIT_CODE =
  'subscription_sharing_usage_limit_exceeded';

export interface ChatGPTErrorAction {
  code: typeof CHATGPT_USAGE_LIMIT_CODE;
  action: 'manage-chatgpt-usage';
  message: string;
}

function containsUsageLimitCode(
  value: unknown,
  seen = new Set<object>(),
  depth = 0,
): boolean {
  if (depth > 5 || value == null) return false;
  if (typeof value === 'string') {
    return value.includes(CHATGPT_USAGE_LIMIT_CODE);
  }
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);

  const record = value as Record<string, unknown>;
  if (record.code === CHATGPT_USAGE_LIMIT_CODE) return true;
  for (const key of ['responseBody', 'body', 'message', 'cause', 'error', 'lastError']) {
    if (containsUsageLimitCode(record[key], seen, depth + 1)) return true;
  }
  return (
    Array.isArray(record.errors) &&
    record.errors.some((entry) => containsUsageLimitCode(entry, seen, depth + 1))
  );
}

/** Return a renderer-safe action for the documented ChatGPT usage-limit error. */
export function getChatGPTErrorAction(
  error: unknown,
): ChatGPTErrorAction | undefined {
  if (!containsUsageLimitCode(error)) return undefined;
  return {
    code: CHATGPT_USAGE_LIMIT_CODE,
    action: 'manage-chatgpt-usage',
    message:
      'ChatGPT usage limit reached. Review your plan or this app’s limit in ChatGPT settings.',
  };
}