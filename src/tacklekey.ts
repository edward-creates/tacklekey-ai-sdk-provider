import { generateText, streamText, tool } from 'ai';
import { z } from 'zod';
import { TackleKeyError, normalizeTackleKeyError } from './errors.js';
import { createTackleKey } from './provider.js';

const lookupStatusInput = z.object({ target: z.string().min(1) });

export type TackleKeyConfig = {
  model: string;
  baseURL?: string;
  fetch?: typeof globalThis.fetch;
  headers?: Record<string, string>;
};

export function requestIdFromHeaders(headers?: Record<string, string | undefined>): string | undefined {
  return headers?.['x-oneapi-request-id'] ?? headers?.['x-request-id'];
}

function provider(config: TackleKeyConfig) {
  return createTackleKey({
    baseURL: config.baseURL,
    fetch: config.fetch,
    headers: config.headers,
  });
}

export async function runGenerate(config: TackleKeyConfig, prompt: string) {
  try {
    const result = await generateText({
      model: provider(config)(config.model),
      prompt,
      maxRetries: 0,
    });
    if (!result.text.trim()) {
      throw new TackleKeyError({
        category: 'empty_message',
        message: 'The model returned no assistant text.',
        requestId: requestIdFromHeaders(result.response.headers),
      });
    }
    return {
      text: result.text,
      requestId: requestIdFromHeaders(result.response.headers),
      usage: result.usage,
    };
  } catch (error) {
    throw normalizeTackleKeyError(error);
  }
}

export async function runStream(config: TackleKeyConfig, prompt: string) {
  let observedRequestId: string | undefined;
  const baseFetch = config.fetch ?? globalThis.fetch;
  const trackedFetch: typeof globalThis.fetch = async (input, init) => {
    const response = await baseFetch(input, init);
    observedRequestId = response.headers.get('x-oneapi-request-id')
      ?? response.headers.get('x-request-id')
      ?? undefined;
    return response;
  };
  const result = streamText({
    model: provider({ ...config, fetch: trackedFetch })(config.model),
    prompt,
    maxRetries: 0,
  });
  const responsePromise = Promise.resolve(result.response).catch(() => undefined);
  try {
    let text = '';
    for await (const delta of result.textStream) text += delta;
    const [response, finishReason] = await Promise.all([responsePromise, result.finishReason]);
    const requestId = requestIdFromHeaders(response?.headers);
    if (finishReason === 'error' || finishReason === 'other') {
      throw new TackleKeyError({
        category: 'stream_error',
        message: 'The response stream ended without a complete terminal event.',
        requestId,
      });
    }
    if (!text.trim()) {
      throw new TackleKeyError({
        category: 'empty_message',
        message: 'The model stream returned no assistant text.',
        requestId,
      });
    }
    return {
      text,
      requestId,
      usage: await result.usage,
    };
  } catch (error) {
    const response = await responsePromise;
    throw normalizeTackleKeyError(error, 'stream', {
      requestId: requestIdFromHeaders(response?.headers) ?? observedRequestId,
    });
  }
}

export async function runToolCall(config: TackleKeyConfig, prompt: string) {
  try {
    const result = await generateText({
      model: provider(config)(config.model),
      prompt,
      maxRetries: 0,
      tools: {
        lookup_status: tool({
          description: 'Return the named test target status.',
          inputSchema: lookupStatusInput,
        }),
      },
    });
    const call = result.toolCalls[0];
    if (!call) {
      throw new TackleKeyError({
        category: 'malformed_tool_call',
        message: 'The model returned no tool call.',
        requestId: requestIdFromHeaders(result.response.headers),
      });
    }
    const parsedInput = lookupStatusInput.safeParse(call.input);
    if (call.toolName !== 'lookup_status' || !parsedInput.success) {
      throw new TackleKeyError({
        category: 'malformed_tool_call',
        message: 'The model returned an invalid tool name or input.',
        requestId: requestIdFromHeaders(result.response.headers),
        cause: parsedInput.success ? undefined : parsedInput.error,
      });
    }
    return {
      toolName: call.toolName,
      input: parsedInput.data,
      requestId: requestIdFromHeaders(result.response.headers),
    };
  } catch (error) {
    throw normalizeTackleKeyError(error, 'tool');
  }
}
