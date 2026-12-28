import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { POST as chatPost } from '@/app/api/chat/route';
import { initiateStreamingChatWithFailover } from '@/lib/ai/provider-gateway';
import {
  getOperationalMetricsSnapshot,
  resetOperationalMetrics,
} from '@/lib/ai/telemetry';

function buildAnthropicSse(text: string): string {
  return [
    'event: message_start',
    `data: ${JSON.stringify({
      type: 'message_start',
      message: {
        id: 'msg_ant_1',
        type: 'message',
        role: 'assistant',
        content: [],
        model: 'claude-sonnet-4-6',
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 44, output_tokens: 1 },
      },
    })}`,
    '',
    'event: content_block_start',
    `data: ${JSON.stringify({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    })}`,
    '',
    'event: content_block_delta',
    `data: ${JSON.stringify({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    })}`,
    '',
    'event: content_block_stop',
    `data: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}`,
    '',
    'event: message_delta',
    `data: ${JSON.stringify({
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 16 },
    })}`,
    '',
    'event: message_stop',
    `data: ${JSON.stringify({ type: 'message_stop' })}`,
    '',
  ].join('\n');
}

async function parseUiSseResponse(res: Response): Promise<{
  chunks: Array<Record<string, unknown>>;
  fullText: string;
}> {
  const raw = await res.text();
  const chunks: Array<Record<string, unknown>> = [];
  let fullText = '';

  for (const line of raw.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    const payload = line.slice(6).trim();
    if (!payload || payload === '[DONE]') continue;
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    chunks.push(parsed);
    if (parsed.type === 'text-delta' && typeof parsed.delta === 'string') {
      fullText += parsed.delta;
    }
  }

  return { chunks, fullText };
}

describe('Paket 2.2 — Chat streaming pre-content failover, timeout, no mid-stream switch, and stream-end metrics', () => {
  const originalEnv = process.env;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.GROQ_API_KEY = 'gsk_test_primary_key';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test_secondary_key';
    resetOperationalMetrics();
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  test('Groq 503 fails over to Anthropic before sending bytes to client, streams Anthropic reply, records failoverCount=1 and tokens at stream end', async () => {
    let groqCalls = 0;
    let anthropicCalls = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.groq.com')) {
        groqCalls += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Groq upstream 503 unavailable' } }),
          { status: 503, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('api.anthropic.com')) {
        anthropicCalls += 1;
        return new Response(
          buildAnthropicSse('Response from Anthropic secondary failover!'),
          { status: 200, headers: { 'content-type': 'text/event-stream' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({
        messages: [
          {
            id: 'm1',
            role: 'user',
            parts: [{ type: 'text', text: 'How should I highlight my backend projects?' }],
          },
        ],
        allowAiProcessing: true,
      }),
    });

    const res = await chatPost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-hitai-provider')).toBe('anthropic');

    const { chunks, fullText } = await parseUiSseResponse(res);
    expect(groqCalls).toBeGreaterThanOrEqual(1);
    expect(anthropicCalls).toBe(1);
    expect(fullText).toBe('Response from Anthropic secondary failover!');
    expect(chunks.filter((c) => c.type === 'error')).toEqual([]);
    expect(chunks.filter((c) => c.type === 'start')).toHaveLength(1);

    const metrics = getOperationalMetricsSnapshot();
    expect(metrics.totalRequests).toBe(1);
    expect(metrics.failoverCount).toBe(1);
    expect(metrics.providerCounts.anthropic).toBe(1);
    expect(metrics.totalInputTokens).toBeGreaterThan(0);
    expect(metrics.totalOutputTokens).toBeGreaterThan(0);
  });

  test('when both Groq and Anthropic fail before content, metric is recorded as failed (not successful)', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.groq.com') || url.includes('api.anthropic.com')) {
        return new Response(
          JSON.stringify({ error: { message: '503 Service Unavailable' } }),
          { status: 503, headers: { 'content-type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.11' },
      body: JSON.stringify({
        messages: [
          {
            id: 'm2',
            role: 'user',
            parts: [{ type: 'text', text: 'Analyze my backend path' }],
          },
        ],
        allowAiProcessing: true,
      }),
    });

    const res = await chatPost(req);
    expect(res.status).toBeGreaterThanOrEqual(500);

    const metrics = getOperationalMetricsSnapshot();
    expect(metrics.totalRequests).toBe(1);
    expect(metrics.failedRequests).toBe(1);
    expect(metrics.successfulRequests).toBe(0);
  });

  test('does NOT fail over after meaningful content has already started streaming, and records failed metric on mid-stream error', async () => {
    let anthropicCalls = 0;
    const encoder = new TextEncoder();

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.groq.com')) {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            const firstChunk = `data: ${JSON.stringify({
              id: 'chatcmpl-mid',
              object: 'chat.completion.chunk',
              created: 1700000000,
              model: 'openai/gpt-oss-120b',
              choices: [
                {
                  index: 0,
                  delta: { role: 'assistant', content: 'Committed partial text ' },
                  finish_reason: null,
                },
              ],
            })}\n\n`;
            controller.enqueue(encoder.encode(firstChunk));
            setTimeout(() => {
              controller.error(new Error('503 mid-stream upstream reset'));
            }, 15);
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      if (url.includes('api.anthropic.com')) {
        anthropicCalls += 1;
        return new Response(buildAnthropicSse('Should never be called'), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const { response } = await initiateStreamingChatWithFailover({
      system: 'Career assistant',
      messages: [{ role: 'user', content: 'Hello' }],
      maxOutputTokens: 200,
    });

    const { chunks, fullText } = await parseUiSseResponse(response);
    expect(fullText).toContain('Committed partial text ');
    expect(chunks.some((c) => c.type === 'error')).toBe(true);
    expect(anthropicCalls).toBe(0);

    const metrics = getOperationalMetricsSnapshot();
    expect(metrics.totalRequests).toBe(1);
    expect(metrics.failoverCount).toBe(0);
    expect(metrics.failedRequests).toBe(1);
  });

  test('enforces chat timeout before first content chunk and fails over to secondary provider, recording metrics only when stream finishes', async () => {
    const encoder = new TextEncoder();
    let releaseTail!: () => void;
    const tailGate = new Promise<void>((resolve) => {
      releaseTail = resolve;
    });

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.groq.com')) {
        // Hang until aborted by timeout
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Timed out', 'AbortError')),
            { once: true }
          );
        });
      }
      if (url.includes('api.anthropic.com')) {
        const lines = buildAnthropicSse('Timed-out primary recovered on Anthropic!').split(
          '\n\n'
        );
        const headEvents = `${lines.slice(0, 3).join('\n\n')}\n\n`;
        const tailEvents = `${lines.slice(3).join('\n\n')}\n\n`;

        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(encoder.encode(headEvents));
            await tailGate;
            controller.enqueue(encoder.encode(tailEvents));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const started = await initiateStreamingChatWithFailover({
      system: 'Career assistant',
      messages: [{ role: 'user', content: 'Test timeout failover' }],
      maxOutputTokens: 200,
      timeoutMs: 80,
    });

    expect(started.provider.type).toBe('anthropic');
    expect(started.failoverOccurred).toBe(true);
    // Stream is still in progress — metric MUST NOT be recorded prematurely
    expect(getOperationalMetricsSnapshot().totalRequests).toBe(0);

    releaseTail();
    const { fullText } = await parseUiSseResponse(started.response);
    expect(fullText).toBe('Timed-out primary recovered on Anthropic!');

    const metrics = getOperationalMetricsSnapshot();
    expect(metrics.totalRequests).toBe(1);
    expect(metrics.successfulRequests).toBe(1);
    expect(metrics.failoverCount).toBe(1);
    expect(metrics.totalOutputTokens).toBeGreaterThan(0);
  });
});
