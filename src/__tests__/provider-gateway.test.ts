import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';
import { classifyAIError } from '@/lib/ai/error-classifier';
import { getOrderedAIProviders, estimateTokenUsageAndCost } from '@/lib/ai/model-config';
import { executeStructuredAI } from '@/lib/ai/provider-gateway';
import { getOperationalMetricsSnapshot, resetOperationalMetrics } from '@/lib/ai/telemetry';

describe('Phase 2 — AI Architecture, Reliability, Failover & Telemetry', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    resetOperationalMetrics();
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  test('orders Groq primary and Anthropic secondary when both API keys exist', () => {
    process.env.GROQ_API_KEY = 'gsk_test_primary';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test_secondary';

    const providers = getOrderedAIProviders();
    expect(providers.map((p) => p.type)).toEqual(['groq', 'anthropic']);
  });

  test('classifies rate-limit, timeout, provider 503, auth 401, and caller abort errors accurately', () => {
    expect(classifyAIError(new Error('429 Too Many Requests')).category).toBe('RATE_LIMITED');
    expect(classifyAIError(new Error('Request timed out after 8000ms')).category).toBe('TIMEOUT');
    expect(classifyAIError(new Error('503 Service Unavailable')).category).toBe('PROVIDER_UNAVAILABLE');
    expect(classifyAIError(new Error('401 Invalid API Key')).category).toBe('AUTH_INVALID');

    const abortErr = new DOMException('The operation was aborted.', 'AbortError');
    expect(classifyAIError(abortErr, { callerAborted: true }).category).toBe('USER_ABORTED');
    expect(classifyAIError(abortErr, { callerAborted: true }).retryable).toBe(false);
    expect(classifyAIError(abortErr, { callerAborted: true }).failoverEligible).toBe(false);
  });

  test('performs bounded retry and real runtime failover from Groq to Anthropic on transient failure', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_primary';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test_secondary';

    const attempts: string[] = [];
    const schema = z.object({ answer: z.string() });

    const res = await executeStructuredAI({
      operationName: 'test-failover',
      schema,
      system: 'System prompt',
      prompt: 'Test prompt',
      maxRetriesPerProvider: 1,
      baseDelayMs: 5,
      timeoutMs: 1000,
      customRunner: async ({ provider }) => {
        attempts.push(provider.type);
        if (provider.type === 'groq') {
          throw new Error('503 Groq upstream temporarily unavailable');
        }
        return { object: { answer: 'Anthropic failover succeeded' } };
      },
      fallbackFactory: () => ({ answer: 'Demo fallback' }),
    });

    // Groq tried initial + 1 bounded retry = 2 attempts, then failed over to Anthropic (1 attempt)
    expect(attempts).toEqual(['groq', 'groq', 'anthropic']);
    expect(res.data.answer).toBe('Anthropic failover succeeded');
    expect(res.provider).toBe('anthropic');
    expect(res.failoverOccurred).toBe(true);
    expect(res.isDemo).toBe(false);

    const metrics = getOperationalMetricsSnapshot();
    expect(metrics.totalRequests).toBe(1);
    expect(metrics.failoverCount).toBe(1);
  });

  test('respects caller cancellation immediately without retrying or failing over', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_primary';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test_secondary';

    const controller = new AbortController();
    const attempts: string[] = [];
    const schema = z.object({ answer: z.string() });

    await expect(
      executeStructuredAI({
        operationName: 'test-cancel',
        schema,
        system: 'System',
        prompt: 'Prompt',
        signal: controller.signal,
        maxRetriesPerProvider: 2,
        baseDelayMs: 5,
        customRunner: async ({ provider }) => {
          attempts.push(provider.type);
          controller.abort();
          throw new DOMException('Aborted by user', 'AbortError');
        },
        fallbackFactory: () => ({ answer: 'Demo' }),
      })
    ).rejects.toThrow(/cancelled|aborted/i);

    expect(attempts).toEqual(['groq']);
  });

  test('returns deterministic demo mode output clearly flagged when no API keys are configured', async () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    const schema = z.object({ answer: z.string() });
    const res = await executeStructuredAI({
      operationName: 'test-demo',
      schema,
      system: 'System',
      prompt: 'Prompt',
      fallbackFactory: () => ({ answer: 'Deterministic demo answer' }),
    });

    expect(res.isDemo).toBe(true);
    expect(res.provider).toBe('demo');
    expect(res.data.answer).toBe('Deterministic demo answer');
  });

  test('estimates token consumption and USD cost per provider model', () => {
    const usage = estimateTokenUsageAndCost({
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      inputText: 'a'.repeat(400),
      outputText: 'b'.repeat(200),
    });

    expect(usage.inputTokens).toBeGreaterThanOrEqual(90);
    expect(usage.outputTokens).toBeGreaterThanOrEqual(45);
    expect(usage.totalTokens).toBe(usage.inputTokens + usage.outputTokens);
    expect(usage.estimatedCostUsd).toBeGreaterThan(0);
  });
});
