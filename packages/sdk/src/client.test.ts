import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { APIConnectionError, APIError, AuthenticationError, Genyxo, GenyxoError, RateLimitError } from './index.js';

const question = { model: 'gpt-4o-mini', messages: [{ role: 'user' as const, content: 'Hi' }] };

function gatewayFixture(name: string): Promise<string> {
  return readFile(new URL(`../../contracts/fixtures/${name}`, import.meta.url), 'utf8');
}

function clientFor(fetchImpl: typeof globalThis.fetch, extra: { maxRetries?: number } = {}): Genyxo {
  return new Genyxo({ apiKey: 'gx_test_key', baseURL: 'https://gateway.local', fetch: fetchImpl, ...extra });
}

function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('@genyxo/sdk', () => {
  it('throws AuthenticationError when apiKey is missing', () => {
    const prev = process.env['GENYXO_API_KEY'];
    delete process.env['GENYXO_API_KEY'];
    try {
      assert.throws(() => new Genyxo(), AuthenticationError);
    } finally {
      if (prev !== undefined) process.env['GENYXO_API_KEY'] = prev;
    }
  });

  it('creates a synchronous message and parses gateway metadata headers', async () => {
    const client = new Genyxo({
      apiKey: 'gx_test_key',
      baseURL: 'https://gateway.local',
      fetch: async (input, init) => {
        assert.equal(String(input), 'https://gateway.local/v1/messages');
        assert.equal(init?.method, 'POST');
        return new Response(
          JSON.stringify({
            id: 'msg_123',
            type: 'message',
            role: 'assistant',
            model: 'claude-3-5-sonnet',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: 'Hello from Genyxo!' }],
            usage: { input_tokens: 10, output_tokens: 5 },
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-Cache': 'HIT',
              'X-DLP-Redactions': '1',
            },
          },
        );
      },
    });

    const msg = await client.messages.create({
      model: 'claude-3-5-sonnet',
      messages: [{ role: 'user', content: 'Hi' }],
    });

    assert.equal(msg.id, 'msg_123');
    assert.equal(msg.content[0]?.text, 'Hello from Genyxo!');
    assert.equal(msg._meta?.cacheStatus, 'HIT');
    assert.equal(msg._meta?.dlpRedactions, 1);
  });

  it('streams SSE deltas and preserves event IDs', async () => {
    const client = new Genyxo({
      apiKey: 'gx_test_key',
      baseURL: 'https://gateway.local',
      fetch: async () =>
        sseResponse([
          'id: 1\nevent: content_block_delta\ndata: {"delta":{"text":"Hel"}}\n\n',
          'id: 2\nevent: content_block_delta\ndata: {"delta":{"text":"lo"}}\n\n',
          'data: [DONE]\n\n',
        ]),
    });

    const deltas: string[] = [];
    const ids: string[] = [];
    for await (const chunk of client.messages.stream({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Hi' }],
    })) {
      if (chunk.delta) deltas.push(chunk.delta);
      if (chunk.eventId) ids.push(chunk.eventId);
    }

    assert.equal(deltas.join(''), 'Hello');
    assert.deepEqual(ids, ['1', '2']);
  });

  it('retries on 429 and surfaces RateLimitError when retries are exhausted', async () => {
    let calls = 0;
    const client = new Genyxo({
      apiKey: 'gx_test_key',
      baseURL: 'https://gateway.local',
      maxRetries: 1,
      fetch: async () => {
        calls++;
        return new Response(JSON.stringify({ error: { message: 'Too many requests' } }), {
          status: 429,
          headers: { 'Retry-After': '0' },
        });
      },
    });

    await assert.rejects(
      () =>
        client.messages.create({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'Hi' }],
        }),
      RateLimitError,
    );
    assert.equal(calls, 2);
  });

  it('asks for the API address instead of guessing one', () => {
    const prev = process.env['GENYXO_BASE_URL'];
    delete process.env['GENYXO_BASE_URL'];
    try {
      assert.throws(
        () => new Genyxo({ apiKey: 'gx_test_key' }),
        (err: unknown) => err instanceof GenyxoError && /GENYXO_BASE_URL/.test(err.message),
      );
      assert.throws(() => new Genyxo({ apiKey: 'gx_test_key', baseURL: 'gateway.local' }), GenyxoError);
    } finally {
      if (prev !== undefined) process.env['GENYXO_BASE_URL'] = prev;
    }
  });

  it('reads the stream the gateway produces', async () => {
    const body = await gatewayFixture('messages-stream.sse');
    const client = clientFor(async () => sseResponse([body.slice(0, 200), body.slice(200)]));
    let text = '';
    let finishReason: string | undefined;
    let outputTokens: number | undefined;
    for await (const chunk of client.messages.stream(question)) {
      text += chunk.delta ?? '';
      finishReason = chunk.finishReason ?? finishReason;
      outputTokens = chunk.usage?.output_tokens ?? outputTokens;
    }
    assert.deepEqual({ text, finishReason, outputTokens }, { text: 'Hello', finishReason: 'end_turn', outputTokens: 2 });
  });

  it('raises the error the gateway sends in the middle of a stream', async () => {
    const body = await gatewayFixture('messages-stream-error.sse');
    let text = '';
    await assert.rejects(
      async () => {
        for await (const chunk of clientFor(async () => sseResponse([body])).messages.stream(question)) text += chunk.delta ?? '';
      },
      (err: unknown) => err instanceof APIError && err.code === 'stream_interrupted' && /cut off/.test(err.message),
    );
    assert.equal(text, 'Hel');
  });

  it('treats a stream without an ending as broken', async () => {
    const body = await gatewayFixture('messages-stream.sse');
    const cut = body.slice(0, body.indexOf('event: content_block_stop'));
    await assert.rejects(async () => {
      for await (const chunk of clientFor(async () => sseResponse([cut])).messages.stream(question)) void chunk;
    }, APIConnectionError);
  });

  it('stops waiting for a silent stream and lets the caller abort it', async () => {
    let cancelled = 0;
    const silent = async () =>
      new Response(new ReadableStream<Uint8Array>({ cancel: () => void cancelled++ }), { status: 200 });
    await assert.rejects(async () => {
      for await (const chunk of clientFor(silent).messages.stream(question, { idleTimeoutMs: 20 })) void chunk;
    }, APIConnectionError);

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    for await (const chunk of clientFor(silent).messages.stream(question, { signal: controller.signal })) void chunk;
    assert.equal(cancelled, 2);
  });

  it('repeats a paid request with the same idempotency key', async () => {
    const keys: Array<string | null> = [];
    const client = clientFor(
      async (_input, init) => {
        keys.push(new Headers(init?.headers).get('Idempotency-Key'));
        return new Response('{}', { status: keys.length === 1 ? 500 : 200 });
      },
      { maxRetries: 1 },
    );
    await client.messages.create(question);
    await client.messages.create(question);
    assert.ok(keys[0]);
    assert.equal(keys[0], keys[1]);
    assert.notEqual(keys[1], keys[2]);

    keys.length = 0;
    keys.push('skip');
    await client.messages.create(question, { idempotencyKey: 'mine' });
    assert.equal(keys[1], 'mine');
  });
});
