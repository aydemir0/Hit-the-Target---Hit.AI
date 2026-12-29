import { createGroq } from '@ai-sdk/groq';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel } from 'ai';
import { DEFAULT_MODEL } from './career-chat-config';

export type ConfiguredProviderType = 'groq' | 'anthropic';

export interface ConfiguredAIProvider {
  type: ConfiguredProviderType;
  model: string;
  inputCostPerMillionUsd: number;
  outputCostPerMillionUsd: number;
}

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
export const DEFAULT_ANTHROPIC_MODEL = DEFAULT_MODEL;
export const DEFAULT_AI_TIMEOUT_MS = 12_000;
export const DEFAULT_MAX_RETRIES_PER_PROVIDER = 1;

// Official base token rates (USD per 1M tokens), verified against
// https://console.groq.com/docs/models (openai/gpt-oss-120b: $0.33 in / $0.71 out) and
// https://platform.claude.com/docs/en/about-claude/pricing (claude-sonnet-5-6: $2.00 in / $10.00 out)
const MODEL_PRICING_USD_PER_1M: Record<
  ConfiguredProviderType,
  { input: number; output: number }
> = {
  groq: { input: 0.33, output: 0.71 },
  anthropic: { input: 2.0, output: 10.0 },
};

/**
 * Returns ordered active AI providers for execution and automatic runtime failover.
 * Groq is always primary when configured; Anthropic is the optional secondary failover.
 */
export function getOrderedAIProviders(): ConfiguredAIProvider[] {
  const providers: ConfiguredAIProvider[] = [];

  if (process.env.GROQ_API_KEY?.trim()) {
    providers.push({
      type: 'groq',
      model: process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL,
      inputCostPerMillionUsd: MODEL_PRICING_USD_PER_1M.groq.input,
      outputCostPerMillionUsd: MODEL_PRICING_USD_PER_1M.groq.output,
    });
  }

  if (process.env.ANTHROPIC_API_KEY?.trim()) {
    providers.push({
      type: 'anthropic',
      model: process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
      inputCostPerMillionUsd: MODEL_PRICING_USD_PER_1M.anthropic.input,
      outputCostPerMillionUsd: MODEL_PRICING_USD_PER_1M.anthropic.output,
    });
  }

  return providers;
}

export function isDemoExecutionMode(): boolean {
  return getOrderedAIProviders().length === 0;
}

export function createProviderLanguageModel(
  provider: ConfiguredAIProvider
): LanguageModel {
  if (provider.type === 'groq') {
    return createGroq({ apiKey: process.env.GROQ_API_KEY })(provider.model);
  }
  return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(provider.model);
}

export interface TokenCostEstimate {
  provider: ConfiguredProviderType | 'demo';
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export function estimateTokensFromChars(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateTokenUsageAndCost(params: {
  provider: ConfiguredProviderType | 'demo';
  model: string;
  inputText: string;
  outputText: string;
  actualInputTokens?: number;
  actualOutputTokens?: number;
}): TokenCostEstimate {
  if (params.provider === 'demo') {
    return {
      provider: 'demo',
      model: 'deterministic-demo',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const inputTokens =
    typeof params.actualInputTokens === 'number'
      ? params.actualInputTokens
      : estimateTokensFromChars(params.inputText);
  const outputTokens =
    typeof params.actualOutputTokens === 'number'
      ? params.actualOutputTokens
      : estimateTokensFromChars(params.outputText);

  const pricing = MODEL_PRICING_USD_PER_1M[params.provider];
  const cost =
    (inputTokens / 1_000_000) * pricing.input +
    (outputTokens / 1_000_000) * pricing.output;

  return {
    provider: params.provider,
    model: params.model,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    estimatedCostUsd: Number(cost.toFixed(6)),
  };
}
