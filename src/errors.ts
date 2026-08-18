import { APICallError, InvalidToolInputError, NoSuchToolError } from 'ai';

export type TackleKeyErrorCategory =
  | 'authentication'
  | 'rate_limit'
  | 'upstream'
  | 'timeout'
  | 'stream_error'
  | 'empty_message'
  | 'malformed_tool_call'
  | 'unknown';

export type TackleKeyErrorContext = 'request' | 'stream' | 'tool';

export class TackleKeyError extends Error {
  readonly category: TackleKeyErrorCategory;
  readonly status?: number;
  readonly requestId?: string;
  readonly retryable: boolean;

  constructor({
    category,
    message,
    status,
    requestId,
    retryable = false,
    cause,
  }: {
    category: TackleKeyErrorCategory;
    message: string;
    status?: number;
    requestId?: string;
    retryable?: boolean;
    cause?: unknown;
  }) {
    super(message, { cause });
    this.name = 'TackleKeyError';
    this.category = category;
    this.status = status;
    this.requestId = requestId;
    this.retryable = retryable;
  }
}

function apiError(error: unknown): APICallError | undefined {
  if (APICallError.isInstance(error)) return error;
  if (error instanceof Error && APICallError.isInstance(error.cause)) return error.cause;
  return undefined;
}

function requestIdFromError(error: APICallError): string | undefined {
  return error.responseHeaders?.['x-oneapi-request-id'] ?? error.responseHeaders?.['x-request-id'];
}

function isTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'TimeoutError'
    || error.name === 'AbortError'
    || /\b(?:timed?\s*out|timeout)\b/i.test(error.message);
}

export function normalizeTackleKeyError(
  error: unknown,
  context: TackleKeyErrorContext = 'request',
  evidence: { requestId?: string } = {},
): TackleKeyError {
  if (error instanceof TackleKeyError) return error;

  const api = apiError(error);
  const status = api?.statusCode;
  const requestId = (api ? requestIdFromError(api) : undefined) ?? evidence.requestId;

  if (status === 401 || status === 403) {
    return new TackleKeyError({
      category: 'authentication',
      message: 'TackleKey rejected the request credentials. Verify TACKLEKEY_API_KEY and key scope.',
      status,
      requestId,
      cause: error,
    });
  }
  if (status === 429) {
    return new TackleKeyError({
      category: 'rate_limit',
      message: 'TackleKey rate limit reached. Preserve the Request ID and apply caller-controlled backoff.',
      status,
      requestId,
      retryable: true,
      cause: error,
    });
  }
  if (status !== undefined && status >= 500) {
    return new TackleKeyError({
      category: 'upstream',
      message: 'The request failed before a complete response. Preserve the Request ID and check Usage Logs before retrying.',
      status,
      requestId,
      retryable: api?.isRetryable ?? true,
      cause: error,
    });
  }
  if (isTimeout(error) || (error instanceof Error && isTimeout(error.cause))) {
    return new TackleKeyError({
      category: 'timeout',
      message: 'The request timed out. Treat the outcome as ambiguous and reconcile it before retrying.',
      cause: error,
    });
  }
  if (context === 'tool' || InvalidToolInputError.isInstance(error) || NoSuchToolError.isInstance(error)) {
    return new TackleKeyError({
      category: 'malformed_tool_call',
      message: 'The model returned a missing or malformed tool call.',
      requestId,
      cause: error,
    });
  }
  if (context === 'stream') {
    return new TackleKeyError({
      category: 'stream_error',
      message: 'The response stream ended before a meaningful completion.',
      requestId,
      cause: error,
    });
  }
  return new TackleKeyError({
    category: 'unknown',
    message: 'The TackleKey request failed. Preserve any Request ID and inspect Usage Logs.',
    status,
    requestId,
    retryable: api?.isRetryable ?? false,
    cause: error,
  });
}
