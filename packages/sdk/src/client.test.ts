import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AuthenticationError, Genyxo, RateLimitError } from './index.js';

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
});
