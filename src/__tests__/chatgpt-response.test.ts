/** @jest-environment node */
import { createChatGPTResponseFetch } from '../main/ai/chatgpt-response';

describe('ChatGPT Responses transport', () => {
  it('forces private, streamed Responses requests and collects completed responses for generateText', async () => {
    const completed = {
      id: 'resp_test',
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }],
    };
    const upstreamFetch = jest.fn().mockResolvedValue(
      new Response(
        `event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: completed })}\n\n`,
        { headers: { 'content-type': 'text/event-stream' } },
      ),
    );
    const chatgptFetch = createChatGPTResponseFetch(upstreamFetch);

    const response = await chatgptFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'codex-model',
        input: [],
        store: true,
        stream: false,
        max_output_tokens: 100,
        temperature: 0.2,
      }),
    });

    const [, init] = upstreamFetch.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'codex-model',
      input: [],
      store: false,
      stream: true,
    });
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual(completed);
  });

  it('leaves completed streams streamed for streamText', async () => {
    const streamed = new Response('event: response.completed\ndata: {}\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
    const upstreamFetch = jest.fn().mockResolvedValue(streamed);
    const chatgptFetch = createChatGPTResponseFetch(upstreamFetch);

    const response = await chatgptFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'codex-model', input: [], store: true, stream: true }),
    });

    expect(response).not.toBe(streamed);
    await expect(response.text()).resolves.toContain('response.completed');
    const [, init] = upstreamFetch.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ store: false, stream: true });
  });

  it.each([
    {
      expectedCode: 'subscription_sharing_usage_limit_exceeded',
      expectedStatus: 429,
      type: 'response.failed',
      response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Plan limit reached.' } },
    },
    {
      expectedCode: 'response_incomplete',
      expectedStatus: 400,
      type: 'response.incomplete',
      response: { incomplete_details: { reason: 'max_output_tokens' } },
    },
  ])('does not turn $type into a successful non-streaming response', async ({
    expectedCode,
    expectedStatus,
    ...event
  }) => {
    const upstreamFetch = jest.fn().mockResolvedValue(
      new Response(`data: ${JSON.stringify(event)}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
    const chatgptFetch = createChatGPTResponseFetch(upstreamFetch);

    const response = await chatgptFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      body: JSON.stringify({ model: 'codex-model', input: [], stream: false }),
    });

    expect(response.ok).toBe(false);
    expect(response.status).toBe(expectedStatus);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: expectedCode },
    });
  });

  it('converts an incomplete streamed response to an explicit failure event', async () => {
    const incomplete = {
      type: 'response.incomplete',
      response: { incomplete_details: { reason: 'max_output_tokens' } },
    };
    const upstreamFetch = jest.fn().mockResolvedValue(
      new Response(`data: ${JSON.stringify(incomplete)}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
    const chatgptFetch = createChatGPTResponseFetch(upstreamFetch);

    const response = await chatgptFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      body: JSON.stringify({ model: 'codex-model', input: [], stream: true }),
    });
    const body = await response.text();

    expect(body).toContain('"type":"response.failed"');
    expect(body).toContain('"code":"response_incomplete"');
  });

  it('fails a clean stream end that never reports response.completed', async () => {
    const upstreamFetch = jest.fn().mockResolvedValue(
      new Response('data: {"type":"response.created"}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
    const chatgptFetch = createChatGPTResponseFetch(upstreamFetch);

    const response = await chatgptFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      body: JSON.stringify({ model: 'codex-model', input: [], stream: true }),
    });

    await expect(response.text()).resolves.toContain('"code":"response_incomplete"');
  });

  it('does not rewrite unrelated requests', async () => {
    const upstreamResponse = new Response('catalog');
    const upstreamFetch = jest.fn().mockResolvedValue(upstreamResponse);
    const chatgptFetch = createChatGPTResponseFetch(upstreamFetch);

    const response = await chatgptFetch('https://api.openai.com/v1/models', {
      method: 'GET',
    });

    expect(response).toBe(upstreamResponse);
    expect(upstreamFetch).toHaveBeenCalledWith(
      'https://api.openai.com/v1/models',
      { method: 'GET' },
    );
  });
});