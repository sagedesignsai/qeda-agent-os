const RESPONSES_URL = 'https://api.openai.com/v1/responses';

const UNSUPPORTED_SIWC_FIELDS = [
  'background',
  'conversation',
  'max_output_tokens',
  'max_tool_calls',
  'metadata',
  'moderation',
  'multi_agent',
  'prompt',
  'prompt_cache_retention',
  'previous_response_id',
  'safety_identifier',
  'temperature',
  'top_logprobs',
  'top_p',
  'truncation',
  'user',
] as const;

interface ResponsesEvent {
  type?: string;
  sequence_number?: number;
  response?: {
    error?: { code?: string; message?: string; param?: string; type?: string };
    incomplete_details?: { reason?: string };
    [key: string]: unknown;
  };
}

function requestUrl(input: RequestInfo | URL): string | undefined {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function requestBody(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Record<string, unknown> | undefined> {
  const body =
    init?.body ?? (input instanceof Request ? await input.clone().text() : undefined);
  if (typeof body !== 'string') return undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function jsonResponse(
  response: Response,
  status: number,
  body: unknown,
): Response {
  const headers = new Headers(response.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('transfer-encoding');
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === response.status ? response.statusText : undefined,
    headers,
  });
}

function eventFromFrame(frame: string): ResponsesEvent | undefined {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  if (!data || data === '[DONE]') return undefined;
  try {
    const parsed: unknown = JSON.parse(data);
    return parsed && typeof parsed === 'object'
      ? (parsed as ResponsesEvent)
      : undefined;
  } catch {
    return undefined;
  }
}

async function collectStreamedResponse(response: Response): Promise<Response> {
  const body = await response.text();
  for (const frame of body.split(/\r?\n\r?\n/)) {
    const event = eventFromFrame(frame);
    if (!event) continue;

    if (event.type === 'response.completed' && event.response) {
      return jsonResponse(response, response.status, event.response);
    }

    if (event.type === 'response.failed') {
      const code = event.response?.error?.code ?? 'response_failed';
      return jsonResponse(response, chatGPTErrorStatus(code), {
        error: {
          ...event.response?.error,
          code,
          message: event.response?.error?.message ?? 'ChatGPT response failed.',
        },
      });
    }

    if (event.type === 'response.incomplete') {
      return jsonResponse(response, 400, {
        error: {
          code: 'response_incomplete',
          message:
            event.response?.incomplete_details?.reason ??
            'ChatGPT response ended before completion.',
        },
      });
    }
  }

  return jsonResponse(response, 400, {
    error: {
      code: 'response_stream_interrupted',
      message: 'ChatGPT response stream ended without a completed response.',
    },
  });
}

function chatGPTErrorStatus(code: string): number {
  switch (code) {
    case 'subscription_sharing_usage_limit_exceeded':
      return 429;
    case 'subscription_sharing_usage_unavailable':
    case 'subscription_sharing_user_unavailable':
      return 503;
    case 'subscription_sharing_user_not_eligible':
    case 'subscription_sharing_route_not_supported':
    case 'chatpass_v2_scope_not_authorized':
    case 'chatpass_v2_invalid_authorization_context':
      return 403;
    case 'subscription_sharing_invalid_user':
      return 401;
    default:
      return 400;
  }
}

function failedEventFrame(event: ResponsesEvent): string {
  const reason = event.response?.incomplete_details?.reason;
  const failedEvent = {
    ...event,
    type: 'response.failed',
    sequence_number: event.sequence_number ?? 0,
    response: {
      ...event.response,
      error: {
        code: 'response_incomplete',
        message: reason
          ? `ChatGPT response was incomplete (${reason}).`
          : 'ChatGPT response ended before completion.',
      },
    },
  };
  return `event: response.failed\ndata: ${JSON.stringify(failedEvent)}\n\n`;
}

function requireCompletedStream(response: Response): Response {
  if (!response.body) {
    return jsonResponse(response, 400, {
      error: {
        code: 'response_stream_interrupted',
        message: 'ChatGPT response did not include a stream.',
      },
    });
  }

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let terminalEventSeen = false;
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        while (true) {
          const separator = /\r?\n\r?\n/.exec(buffer);
          if (!separator || separator.index === undefined) break;
          const frame = buffer.slice(0, separator.index);
          buffer = buffer.slice(separator.index + separator[0].length);
          const event = eventFromFrame(frame);
          if (event?.type === 'response.incomplete') {
            terminalEventSeen = true;
            controller.enqueue(encoder.encode(failedEventFrame(event)));
          } else {
            if (
              event?.type === 'response.completed' ||
              event?.type === 'response.failed'
            ) {
              terminalEventSeen = true;
            }
            controller.enqueue(encoder.encode(`${frame}\n\n`));
          }
        }
      },
      flush(controller) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          const event = eventFromFrame(buffer);
          if (event?.type === 'response.incomplete') {
            terminalEventSeen = true;
            controller.enqueue(encoder.encode(failedEventFrame(event)));
          } else {
            if (
              event?.type === 'response.completed' ||
              event?.type === 'response.failed'
            ) {
              terminalEventSeen = true;
            }
            controller.enqueue(encoder.encode(`${buffer}\n\n`));
          }
        }
        if (!terminalEventSeen) {
          controller.enqueue(
            encoder.encode(
              failedEventFrame({
                type: 'response.incomplete',
                response: {
                  incomplete_details: { reason: 'stream_ended' },
                },
              }),
            ),
          );
        }
      },
    }),
  );
  const headers = new Headers(response.headers);
  headers.set('content-type', 'text/event-stream; charset=utf-8');
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('transfer-encoding');
  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Enforce the ChatGPT-plan Responses API contract on this provider's requests.
 * The Responses provider's streaming path is passed through; its generate path
 * is streamed and reduced to the terminal response event for AI SDK callers.
 */
export function createChatGPTResponseFetch(
  upstreamFetch: typeof fetch = globalThis.fetch,
): typeof fetch {
  return async (input, init) => {
    const url = requestUrl(input);
    if (url !== RESPONSES_URL) return upstreamFetch(input, init);

    const method = init?.method ?? (input instanceof Request ? input.method : 'POST');
    if (method.toUpperCase() !== 'POST') {
      throw new Error('ChatGPT plan inference requires POST /v1/responses.');
    }
    const body = await requestBody(input, init);
    if (!body) {
      throw new Error('Could not enforce the ChatGPT Responses request policy.');
    }

    const wantsStream = body.stream === true;
    const compliantBody = { ...body };
    for (const field of UNSUPPORTED_SIWC_FIELDS) delete compliantBody[field];
    compliantBody.store = false;
    compliantBody.stream = true;

    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    headers.set('content-type', 'application/json');
    const response = await upstreamFetch(input, {
      ...init,
      headers,
      body: JSON.stringify(compliantBody),
    });

    if (!response.ok) return response;
    if (wantsStream) return requireCompletedStream(response);
    return collectStreamedResponse(response);
  };
}