import {
  CHATGPT_USAGE_LIMIT_CODE,
  getChatGPTErrorAction,
} from '../main/ai/chatgpt-errors';

describe('ChatGPT plan error actions', () => {
  it('classifies a nested AI SDK API error as a usage-limit action', () => {
    const error = {
      name: 'RetryError',
      lastError: {
        responseBody: JSON.stringify({
          error: { code: CHATGPT_USAGE_LIMIT_CODE },
        }),
      },
    };

    expect(getChatGPTErrorAction(error)).toEqual({
      code: CHATGPT_USAGE_LIMIT_CODE,
      action: 'manage-chatgpt-usage',
      message:
        'ChatGPT usage limit reached. Review your plan or this app’s limit in ChatGPT settings.',
    });
  });

  it('does not attach a ChatGPT action to unrelated failures', () => {
    expect(getChatGPTErrorAction(new Error('Network unavailable'))).toBeUndefined();
  });
});