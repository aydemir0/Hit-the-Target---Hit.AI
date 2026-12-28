import { DEFAULT_MODEL, getCareerAIProvider } from '../lib/ai/career-chat-config';
import {
  DEFAULT_ANTHROPIC_MODEL,
  estimateTokenUsageAndCost,
  getOrderedAIProviders,
} from '../lib/ai/model-config';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

describe('getCareerAIProvider', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('selects groq when GROQ_API_KEY is present', () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    const provider = getCareerAIProvider();
    expect(provider).toEqual({ type: 'groq', model: 'openai/gpt-oss-120b' });
  });

  it('selects groq when BOTH GROQ_API_KEY and ANTHROPIC_API_KEY are present (Groq wins)', () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    const provider = getCareerAIProvider();
    expect(provider.type).toBe('groq');
  });

  it('uses GROQ_MODEL override if provided', () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.GROQ_MODEL = 'custom-groq-model';
    const provider = getCareerAIProvider();
    expect(provider).toEqual({ type: 'groq', model: 'custom-groq-model' });
  });

  it('selects active claude-sonnet-5-6 model when only ANTHROPIC_API_KEY is present and ANTHROPIC_MODEL is unset', () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.ANTHROPIC_MODEL;
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';

    expect(DEFAULT_MODEL).toBe('claude-sonnet-5-6');
    expect(DEFAULT_ANTHROPIC_MODEL).toBe('claude-sonnet-5-6');

    const provider = getCareerAIProvider();
    expect(provider).toEqual({
      type: 'anthropic',
      model: 'claude-sonnet-5-6',
    });
  });

  it('applies verified official per-1M token pricing for claude-sonnet-5-6 ($2/$10) and openai/gpt-oss-120b ($0.33/$0.71)', () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    delete process.env.ANTHROPIC_MODEL;

    const providers = getOrderedAIProviders();
    expect(providers).toEqual([
      {
        type: 'groq',
        model: 'openai/gpt-oss-120b',
        inputCostPerMillionUsd: 0.33,
        outputCostPerMillionUsd: 0.71,
      },
      {
        type: 'anthropic',
        model: 'claude-sonnet-5-6',
        inputCostPerMillionUsd: 2.0,
        outputCostPerMillionUsd: 10.0,
      },
    ]);

    const anthropicCost = estimateTokenUsageAndCost({
      provider: 'anthropic',
      model: 'claude-sonnet-5-6',
      inputText: '',
      outputText: '',
      actualInputTokens: 1_000_000,
      actualOutputTokens: 1_000_000,
    });
    expect(anthropicCost.estimatedCostUsd).toBe(12);

    const groqCost = estimateTokenUsageAndCost({
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      inputText: '',
      outputText: '',
      actualInputTokens: 1_000_000,
      actualOutputTokens: 1_000_000,
    });
    expect(groqCost.estimatedCostUsd).toBe(1.04);
  });

  it('selects demo when neither key is present', () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const provider = getCareerAIProvider();
    expect(provider.type).toBe('demo');
  });
});
