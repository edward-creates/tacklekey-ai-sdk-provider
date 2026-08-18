import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

export const TACKLEKEY_DEFAULT_BASE_URL = 'https://api.tacklekey.com/v1';

export type CreateTackleKeyOptions = {
  baseURL?: string;
  fetch?: typeof globalThis.fetch;
  headers?: Record<string, string>;
};

function requireApiKey(): string {
  const apiKey = process.env.TACKLEKEY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Set TACKLEKEY_API_KEY in the server environment before creating the TackleKey provider.');
  }
  return apiKey;
}

function validateHeaders(headers?: Record<string, string>): void {
  const forbidden = new Set(['authorization', 'proxy-authorization', 'x-api-key', 'api-key']);
  for (const name of Object.keys(headers ?? {})) {
    if (forbidden.has(name.toLowerCase())) {
      throw new Error(`Credential header ${name} is not allowed. Use TACKLEKEY_API_KEY in the server environment.`);
    }
  }
}

export function createTackleKey(options: CreateTackleKeyOptions = {}) {
  validateHeaders(options.headers);
  return createOpenAICompatible({
    name: 'tacklekey',
    apiKey: requireApiKey(),
    baseURL: options.baseURL ?? process.env.TACKLEKEY_BASE_URL ?? TACKLEKEY_DEFAULT_BASE_URL,
    headers: options.headers,
    includeUsage: true,
    fetch: options.fetch,
  });
}
