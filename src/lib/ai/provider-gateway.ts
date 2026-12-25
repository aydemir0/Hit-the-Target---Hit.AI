import { generateObject, streamText, type ModelMessage, type ToolSet } from 'ai';
import type { z } from 'zod';
import {
  ConfiguredAIProvider,
  DEFAULT_AI_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES_PER_PROVIDER,
  TokenCostEstimate,
  createProviderLanguageModel,
  estimateTokenUsageAndCost,
  getOrderedAIProviders,
} from './model-config';
import { classifyAIError, type ClassifiedAIError } from './error-classifier';
import {
  createCorrelationId,
  logStructuredEvent,
  recordAIMetric,
} from './telemetry';

export interface StructuredAIExecutionOptions<TSchema extends z.ZodTypeAny> {
  operationName: string;
  schema: TSchema;
  system: string;
  prompt: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxRetriesPerProvider?: number;
  baseDelayMs?: number;
  allowDeterministicFallbackOnError?: boolean;
  allowAiProcessing?: boolean;
  correlationId?: string;
  fallbackFactory: () => z.infer<TSchema>;
  customRunner?: (ctx: {
    provider: ConfiguredAIProvider;
    signal: AbortSignal;
    attempt: number;
  }) => Promise<{
    object: unknown;
    usage?: { inputTokens?: number; outputTokens?: number };
  }>;
}

export interface StructuredAIExecutionResult<TOutput> {
  data: TOutput;
  provider: 'groq' | 'anthropic' | 'demo';
  model: string;
  isDemo: boolean;
  degradedFromLiveError: boolean;
  failoverOccurred: boolean;
  attempts: number;
  correlationId: string;
  usage: TokenCostEstimate;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Request cancelled by caller.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new Error('Request cancelled by caller.'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function executeStructuredAI<TSchema extends z.ZodTypeAny>(
  options: StructuredAIExecutionOptions<TSchema>
): Promise<StructuredAIExecutionResult<z.infer<TSchema>>> {
  const correlationId = options.correlationId || createCorrelationId();
  const providers =
    options.allowAiProcessing === false ? [] : getOrderedAIProviders();
  const timeoutMs = options.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  const maxRetries =
    options.maxRetriesPerProvider ?? DEFAULT_MAX_RETRIES_PER_PROVIDER;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const startTime = performance.now();

  if (providers.length === 0) {
    const demoOutput = options.schema.parse(options.fallbackFactory());
    const latencyMs = Number((performance.now() - startTime).toFixed(2));
    const usage = estimateTokenUsageAndCost({
      provider: 'demo',
      model: 'deterministic-demo',
      inputText: '',
      outputText: '',
    });

    recordAIMetric({
      correlationId,
      operationName: options.operationName,
      provider: 'demo',
      model: 'deterministic-demo',
      latencyMs,
      success: true,
      isDemo: true,
      failoverOccurred: false,
      attempts: 1,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      timestamp: new Date().toISOString(),
    });

    return {
      data: demoOutput,
      provider: 'demo',
      model: 'deterministic-demo',
      isDemo: true,
      degradedFromLiveError: false,
      failoverOccurred: false,
      attempts: 1,
      correlationId,
      usage,
    };
  }

  let totalAttempts = 0;
  let lastClassifiedError: ClassifiedAIError | null = null;
  let lastRawErrorMessage: string | null = null;

  for (let providerIdx = 0; providerIdx < providers.length; providerIdx++) {
    const provider = providers[providerIdx]!;
    const failoverOccurred = providerIdx > 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (options.signal?.aborted) {
        throw new Error('Request cancelled by caller.');
      }

      totalAttempts += 1;
      const attemptController = new AbortController();
      let timedOut = false;

      const onCallerAbort = () => attemptController.abort();
      options.signal?.addEventListener('abort', onCallerAbort, { once: true });

      const timeoutHandle = setTimeout(() => {
        timedOut = true;
        attemptController.abort();
      }, timeoutMs);

      try {
        const runnerResult = options.customRunner
          ? await options.customRunner({
              provider,
              signal: attemptController.signal,
              attempt,
            })
          : await generateObject({
              model: createProviderLanguageModel(provider),
              schema: options.schema,
              system: options.system,
              prompt: options.prompt,
              abortSignal: attemptController.signal,
            });

        const parsedData = options.schema.parse(runnerResult.object);
        const latencyMs = Number((performance.now() - startTime).toFixed(2));
        const serializedOutput = JSON.stringify(parsedData);

        const usage = estimateTokenUsageAndCost({
          provider: provider.type,
          model: provider.model,
          inputText: `${options.system}\n${options.prompt}`,
          outputText: serializedOutput,
          actualInputTokens: (
            runnerResult as { usage?: { inputTokens?: number } }
          ).usage?.inputTokens,
          actualOutputTokens: (
            runnerResult as { usage?: { outputTokens?: number } }
          ).usage?.outputTokens,
        });

        recordAIMetric({
          correlationId,
          operationName: options.operationName,
          provider: provider.type,
          model: provider.model,
          latencyMs,
          success: true,
          isDemo: false,
          failoverOccurred,
          attempts: totalAttempts,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          estimatedCostUsd: usage.estimatedCostUsd,
          timestamp: new Date().toISOString(),
        });

        return {
          data: parsedData,
          provider: provider.type,
          model: provider.model,
          isDemo: false,
          degradedFromLiveError: false,
          failoverOccurred,
          attempts: totalAttempts,
          correlationId,
          usage,
        };
      } catch (err) {
        const callerAborted = Boolean(options.signal?.aborted);
        const classified = classifyAIError(err, { callerAborted, timedOut });
        lastClassifiedError = classified;
        lastRawErrorMessage =
          err instanceof Error ? err.message : classified.safeMessage;

        if (classified.category === 'USER_ABORTED') {
          const latencyMs = Number((performance.now() - startTime).toFixed(2));
          recordAIMetric({
            correlationId,
            operationName: options.operationName,
            provider: provider.type,
            model: provider.model,
            latencyMs,
            success: false,
            isDemo: false,
            failoverOccurred,
            attempts: totalAttempts,
            errorCategory: 'USER_ABORTED',
            inputTokens: 0,
            outputTokens: 0,
            estimatedCostUsd: 0,
            timestamp: new Date().toISOString(),
          });
          throw new Error('Request cancelled by caller.');
        }

        if (classified.retryable && attempt < maxRetries) {
          const jitter = Math.floor(Math.random() * 40);
          const backoffMs = baseDelayMs * Math.pow(2, attempt) + jitter;
          logStructuredEvent('warn', 'Retrying transient AI provider failure', {
            correlationId,
            operationName: options.operationName,
            provider: provider.type,
            attempt: attempt + 1,
            errorCategory: classified.category,
          });
          await sleepWithAbort(backoffMs, options.signal);
          continue;
        }

        // Move to secondary provider if failoverEligible and another provider exists
        if (classified.failoverEligible && providerIdx + 1 < providers.length) {
          logStructuredEvent('warn', 'Failing over to secondary AI provider', {
            correlationId,
            operationName: options.operationName,
            failedProvider: provider.type,
            nextProvider: providers[providerIdx + 1]?.type,
            errorCategory: classified.category,
          });
        }
        break;
      } finally {
        clearTimeout(timeoutHandle);
        options.signal?.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  const latencyMs = Number((performance.now() - startTime).toFixed(2));
  const primaryProvider = providers[0]!;

  if (options.allowDeterministicFallbackOnError) {
    const safeOutput = options.schema.parse(options.fallbackFactory());
    const usage = estimateTokenUsageAndCost({
      provider: 'demo',
      model: 'deterministic-demo',
      inputText: '',
      outputText: '',
    });

    recordAIMetric({
      correlationId,
      operationName: options.operationName,
      provider: 'demo',
      model: 'deterministic-recovery',
      latencyMs,
      success: true,
      isDemo: true,
      failoverOccurred: providers.length > 1,
      attempts: totalAttempts,
      errorCategory: lastClassifiedError?.category ?? 'UNKNOWN_ERROR',
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      timestamp: new Date().toISOString(),
    });

    return {
      data: safeOutput,
      provider: 'demo',
      model: 'deterministic-recovery',
      isDemo: true,
      degradedFromLiveError: true,
      failoverOccurred: providers.length > 1,
      attempts: totalAttempts,
      correlationId,
      usage,
    };
  }

  recordAIMetric({
    correlationId,
    operationName: options.operationName,
    provider: primaryProvider.type,
    model: primaryProvider.model,
    latencyMs,
    success: false,
    isDemo: false,
    failoverOccurred: providers.length > 1,
    attempts: totalAttempts,
    errorCategory: lastClassifiedError?.category ?? 'UNKNOWN_ERROR',
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    timestamp: new Date().toISOString(),
  });

  throw new Error(
    lastClassifiedError?.category === 'UNKNOWN_ERROR' && lastRawErrorMessage
      ? lastClassifiedError.safeMessage
      : lastClassifiedError?.safeMessage || 'AI service unavailable.'
  );
}

/**
 * Initiates streaming text generation with pre-commit provider failover.
 * Failover only executes before response bytes begin streaming to prevent duplicate deltas.
 */
export async function initiateStreamingChatWithFailover(params: {
  system: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  maxOutputTokens: number;
  abortSignal?: AbortSignal;
  correlationId?: string;
}): Promise<{
  response: Response;
  provider: ConfiguredAIProvider;
  failoverOccurred: boolean;
  correlationId: string;
}> {
  const correlationId = params.correlationId || createCorrelationId();
  const providers = getOrderedAIProviders();
  if (providers.length === 0) {
    throw new Error('No live AI providers configured for streaming.');
  }

  const startTime = performance.now();
  let lastError: unknown = null;

  for (let idx = 0; idx < providers.length; idx++) {
    const provider = providers[idx]!;
    const failoverOccurred = idx > 0;
    try {
      const result = streamText({
        model: createProviderLanguageModel(provider),
        system: params.system,
        tools: params.tools,
        messages: params.messages,
        maxOutputTokens: params.maxOutputTokens,
        abortSignal: params.abortSignal,
      });

      const response = result.toUIMessageStreamResponse({
        headers: {
          'x-correlation-id': correlationId,
          'x-hitai-provider': provider.type,
          'x-hitai-mode': 'live',
        },
      });

      recordAIMetric({
        correlationId,
        operationName: 'career-chat-stream',
        provider: provider.type,
        model: provider.model,
        latencyMs: Number((performance.now() - startTime).toFixed(2)),
        success: true,
        isDemo: false,
        failoverOccurred,
        attempts: idx + 1,
        inputTokens: Math.ceil(JSON.stringify(params.messages).length / 4),
        outputTokens: 0,
        estimatedCostUsd: 0,
        timestamp: new Date().toISOString(),
      });

      return { response, provider, failoverOccurred, correlationId };
    } catch (err) {
      lastError = err;
      const classified = classifyAIError(err, {
        callerAborted: Boolean(params.abortSignal?.aborted),
      });
      if (!classified.failoverEligible || idx + 1 >= providers.length) {
        recordAIMetric({
          correlationId,
          operationName: 'career-chat-stream',
          provider: provider.type,
          model: provider.model,
          latencyMs: Number((performance.now() - startTime).toFixed(2)),
          success: false,
          isDemo: false,
          failoverOccurred,
          attempts: idx + 1,
          errorCategory: classified.category,
          inputTokens: 0,
          outputTokens: 0,
          estimatedCostUsd: 0,
          timestamp: new Date().toISOString(),
        });
        throw err;
      }
      logStructuredEvent('warn', 'Streaming init failed; failing over before bytes sent', {
        correlationId,
        failedProvider: provider.type,
        nextProvider: providers[idx + 1]?.type,
      });
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to start AI stream.');
}
