# TackleKey AI SDK Provider

`@tacklekey/ai-sdk-provider` wraps the AI SDK OpenAI-compatible provider with TackleKey-specific request-ID and reconciliation helpers. It is not affiliated with Vercel or any model provider.

This package wraps the AI SDK OpenAI-compatible provider with TackleKey-specific safety and reconciliation behavior:

- `createTackleKey()` reads the API key only from `TACKLEKEY_API_KEY`;
- generate, stream-completion verification, and tool-call helpers reject empty or malformed completions;
- 401/403, 429, 5xx, timeout, stream, and tool failures have stable categories;
- the gateway Request ID is returned so the request can be reconciled in Usage Logs;
- automatic retries are disabled, avoiding an unreviewed duplicate request after an ambiguous failure.

TackleKey is presented here through compatibility, current group-visible prices, dynamic routing, and request-level Usage Logs. Do not infer a permanent discount: use the current model directory as the price source and the matched log as the settlement record.

## Run

Requires Node.js 22 or newer:

    npm install @tacklekey/ai-sdk-provider

The public candidate export is `src/index.ts`. It exposes `createTackleKey`, `runGenerate`, `runStream`, `runToolCall`, `TackleKeyError`, and Request ID helpers. There is deliberately no `apiKey` function option; keep the key in a server environment and never bundle it into browser code.

`runStream` consumes the stream to completion so it can fail closed on a missing terminal event, preserve the Request ID, and reject empty output. It returns the verified aggregate text; it is not an incremental-chunk API. For real-time chunks, use `createTackleKey()` with AI SDK `streamText` and implement equivalent terminal-event, error, and reconciliation handling in the caller.

```ts
import { createTackleKey, runGenerate } from '@tacklekey/ai-sdk-provider';

const tacklekey = createTackleKey();
const model = tacklekey(process.env.TACKLEKEY_MODEL!);

const result = await runGenerate(
  { model: process.env.TACKLEKEY_MODEL! },
  'Reply with one short integration check.',
);
console.log(result.text, result.requestId);
```

Streaming and tool use are model-dependent: verify those capabilities with a small request for the exact current model before adding them to a workflow.

## Reconcile the request

1. Keep the returned x-oneapi-request-id; the code falls back to x-request-id only when the first header is absent.
2. Open TackleKey Console → Usage Logs and filter by that Request ID.
3. Confirm the model, status, token fields, and actual charge shown for that request.
4. Compare the current input/cache/output prices displayed for your group in the model directory before scaling.

The fixture tests client behavior, including streaming, tools, and header extraction. It does not verify a current model or route.

## Error boundaries

- 401 or 403: stop and verify the project key and its scope.
- 404 or model_not_found: copy the exact current model ID from the model directory and confirm access.
- 429: reduce concurrency and inspect the request log before retrying.
- 5xx: preserve the Request ID and inspect the log; the final route and actual charge may differ after fallback.
- Timeout or connection reset: treat the outcome as ambiguous. Do not blindly retry; search Usage Logs by Request ID or your client correlation ID first.

The pack does not enable client-side retry or client-defined fallback. Add either only after defining a request budget and a reconciliation rule.

## Development

    npm test
    npm run typecheck
    npm run build
    npm run verify

The tests use fixture/model, which is not a production model ID.

References:

- https://ai-sdk.dev/providers/openai-compatible-providers
- https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text
- https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text
