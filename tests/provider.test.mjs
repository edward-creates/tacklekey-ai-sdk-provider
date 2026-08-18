import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const packageRoot = new URL('../', import.meta.url);
const moduleURL = new URL('../src/index.ts', import.meta.url);

function completionResponse({
  status = 200,
  requestId = 'req_fixture_phase11',
  content = 'fixture response',
  toolCalls,
} = {}) {
  const body = status >= 400
    ? { error: { message: status === 429 ? 'fixture rate limit' : 'fixture upstream failure' } }
    : {
        id: 'chatcmpl_fixture_phase11',
        object: 'chat.completion',
        created: 0,
        model: 'fixture/model',
        choices: [{
          index: 0,
          message: {
            role: 'assistant',
            content,
            ...(toolCalls ? { tool_calls: toolCalls } : {}),
          },
          finish_reason: toolCalls ? 'tool_calls' : 'stop',
        }],
        usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
      };
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'x-oneapi-request-id': requestId,
      'x-request-id': `secondary_${requestId}`,
    },
  });
}

function streamFailureResponse() {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"id":"stream","object":"chat.completion.chunk","created":0,"model":"fixture/model","choices":[{"index":0,"delta":{"content":"partial"},"finish_reason":null}]}\n\n'));
      controller.error(new Error('fixture stream broke'));
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream',
      'x-oneapi-request-id': 'req_fixture_stream_error',
    },
  });
}

function incompleteStreamResponse() {
  const chunk = {
    id: 'chatcmpl_fixture_incomplete_stream',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'fixture/model',
    choices: [{ index: 0, delta: { role: 'assistant', content: 'partial' }, finish_reason: null }],
  };
  const sse = `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
  return new Response(sse, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream',
      'x-oneapi-request-id': 'req_fixture_incomplete_stream',
    },
  });
}

async function withApiKey(value, callback) {
  const previous = process.env.TACKLEKEY_API_KEY;
  if (value === undefined) delete process.env.TACKLEKEY_API_KEY;
  else process.env.TACKLEKEY_API_KEY = value;
  try {
    return await callback();
  } finally {
    if (previous === undefined) delete process.env.TACKLEKEY_API_KEY;
    else process.env.TACKLEKEY_API_KEY = previous;
  }
}

function config(fetch) {
  return {
    baseURL: 'https://fixture.invalid/v1',
    model: 'fixture/model',
    fetch,
  };
}

async function expectCategory(promise, expected, evidence = {}) {
  await assert.rejects(promise, error => {
    assert.equal(error?.name, 'TackleKeyError');
    assert.equal(error?.category, expected);
    assert.doesNotMatch(String(error?.message), /fixture-secret/);
    for (const [key, value] of Object.entries(evidence)) assert.equal(error?.[key], value);
    return true;
  });
}

test('public package metadata is release-ready', async () => {
  const pkg = JSON.parse(await readFile(new URL('package.json', packageRoot), 'utf8'));
  assert.equal(pkg.name, '@tacklekey/ai-sdk-provider');
  assert.equal(pkg.version, '0.1.0');
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.types, './dist/index.d.ts');
  assert.equal(pkg.exports['.'].import, './dist/index.js');
  assert.deepEqual(pkg.files, ['dist', 'README.md', '.env.example', 'LICENSE', 'NOTICE.md']);
  assert.equal(pkg.repository.url, 'git+https://github.com/edward-creates/tacklekey-ai-sdk-provider.git');
  assert.equal(pkg.publishConfig.access, 'public');
});

test('package distributes the complete Apache-2.0 license text', async () => {
  const license = await readFile(new URL('LICENSE', packageRoot), 'utf8');
  assert.match(license, /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/);
  assert.match(license, /1\. Definitions\./);
  assert.match(license, /9\. Accepting Warranty or Additional Liability\./);
  assert.match(license, /END OF TERMS AND CONDITIONS/);
  assert.ok(license.length > 10_000);
});

test('provider factory is importable and API key is environment-only', async () => {
  const { createTackleKey, runGenerate } = await import(moduleURL.href);
  await withApiKey(undefined, async () => {
    assert.throws(() => createTackleKey(), /TACKLEKEY_API_KEY/);
  });
  await withApiKey('fixture-secret', async () => {
    assert.throws(
      () => createTackleKey({ headers: { Authorization: 'Bearer caller-secret' } }),
      /credential header/i,
    );
    assert.throws(
      () => createTackleKey({ headers: { 'X-API-Key': 'caller-secret' } }),
      /credential header/i,
    );
  });

  let authorization;
  await withApiKey('fixture-secret', async () => {
    const result = await runGenerate(config(async (_input, init) => {
      authorization = new Headers(init?.headers).get('authorization');
      return completionResponse();
    }), 'fixture prompt');
    assert.equal(result.text, 'fixture response');
    assert.equal(result.requestId, 'req_fixture_phase11');
  });
  assert.equal(authorization, 'Bearer fixture-secret');
});

test('429 and 5xx are normalized without automatic retry', async () => {
  const { runGenerate } = await import(moduleURL.href);
  await withApiKey('fixture-secret', async () => {
    for (const [status, category] of [[429, 'rate_limit'], [503, 'upstream']]) {
      let calls = 0;
      const fetch = async () => {
        calls += 1;
        return completionResponse({ status, requestId: `req_fixture_${status}` });
      };
      await expectCategory(
        runGenerate(config(fetch), 'fixture prompt'),
        category,
        { status, requestId: `req_fixture_${status}` },
      );
      assert.equal(calls, 1);
    }
  });
});

test('timeout and stream failure are normalized', async () => {
  const { runGenerate, runStream } = await import(moduleURL.href);
  await withApiKey('fixture-secret', async () => {
    const timeout = Object.assign(new Error('fixture timed out'), { name: 'TimeoutError' });
    await expectCategory(runGenerate(config(async () => { throw timeout; }), 'fixture prompt'), 'timeout');
    await expectCategory(
      runStream(config(async () => streamFailureResponse()), 'fixture prompt'),
      'stream_error',
      { requestId: 'req_fixture_stream_error' },
    );
  });
});

test('stream text without a terminal finish event is rejected as incomplete', async () => {
  const { runStream } = await import(moduleURL.href);
  await withApiKey('fixture-secret', async () => {
    await expectCategory(
      runStream(config(async () => incompleteStreamResponse()), 'fixture prompt'),
      'stream_error',
      { requestId: 'req_fixture_incomplete_stream' },
    );
  });
});

test('empty generation and malformed tool call cannot pass as meaningful completion', async () => {
  const { runGenerate, runToolCall } = await import(moduleURL.href);
  await withApiKey('fixture-secret', async () => {
    await expectCategory(
      runGenerate(config(async () => completionResponse({ content: '' })), 'fixture prompt'),
      'empty_message',
    );
    await expectCategory(
      runToolCall(config(async () => completionResponse({
        content: null,
        toolCalls: [{
          id: 'call_malformed',
          type: 'function',
          function: { name: 'lookup_status', arguments: '{not-json' },
        }],
      })), 'fixture tool prompt'),
      'malformed_tool_call',
    );
  });
});

test('public README does not contain review-only or partnership claims', async () => {
  const readme = await readFile(new URL('README.md', packageRoot), 'utf8');
  assert.doesNotMatch(readme, /review-only|unverified|not published/i);
  assert.doesNotMatch(readme, /is an official partner|offers? a permanent discount|provides? an SLA/i);
  assert.match(readme, /runStream.*consumes the stream to completion/i);
});
