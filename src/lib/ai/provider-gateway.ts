import {
  createUIMessageStreamResponse,
  generateObject,
  streamText,
  toUIMessageStream,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
  type UIMessageChunk,
} from 'ai';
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
import {
  classifyAIError,
  type AIErrorCategory,
  type ClassifiedAIError,
} from './error-classifier';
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

function isMeaningfulUIMessageChunk(chunk: UIMessageChunk): boolean {
  switch (chunk.type) {
    case 'text-delta':
    case 'reasoning-delta':
      return typeof chunk.delta === 'string' && chunk.delta.length > 0;
    case 'tool-input-start':
    case 'tool-input-delta':
    case 'tool-input-available':
    case 'tool-output-available':
    case 'source-url':
    case 'source-document':
    case 'file':
      return true;
    default:
      return false;
  }
}

/**
 * Initiates streaming text generation with pre-commit provider failover.
 * Nothing is sent to the client until the first meaningful content chunk arrives;
 * errors or timeouts before that point fail over cleanly to the next configured provider.
 * Once content starts streaming, provider switching is locked and metrics are recorded when the stream finishes.
 */
export async function initiateStreamingChatWithFailover(params: {
  system: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  maxOutputTokens: number;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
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

  const timeoutMs = params.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  const serializedInput = `${params.system}\n${JSON.stringify(params.messages)}`;
  const startTime = performance.now();
  let lastClassified: ClassifiedAIError | null = null;
  let lastError: unknown = null;

  for (let idx = 0; idx < providers.length; idx++) {
    const provider = providers[idx]!;
    const failoverOccurred = idx > 0;
    const attemptController = new AbortController();
    let timedOut = false;

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, timeoutMs);

    const onCallerAbort = () => {
      attemptController.abort();
    };
    if (params.abortSignal) {
      if (params.abortSignal.aborted) {
        clearTimeout(timeoutHandle);
        attemptController.abort();
      } else {
        params.abortSignal.addEventListener('abort', onCallerAbort, {
          once: true,
        });
      }
    }

    let capturedError: unknown = null;
    let reportedUsage: LanguageModelUsage | undefined;

    const cleanupTimers = () => {
      clearTimeout(timeoutHandle);
      params.abortSignal?.removeEventListener('abort', onCallerAbort);
    };

    try {
      const result = streamText({
        model: createProviderLanguageModel(provider),
        system: params.system,
        tools: params.tools,
        messages: params.messages,
        maxOutputTokens: params.maxOutputTokens,
        maxRetries: 0,
        abortSignal: attemptController.signal,
        onError: ({ error }) => {
          capturedError = error;
        },
        onFinish: (event) => {
          reportedUsage = event.totalUsage;
        },
      });

      // Prevent unhandled promise rejections on internal StreamTextResult promises when an attempt errors
      void Promise.resolve(result.usage).catch(() => undefined);
      void Promise.resolve(result.finishReason).catch(() => undefined);
      void Promise.resolve(result.response).catch(() => undefined);
      void Promise.resolve(result.steps).catch(() => undefined);

      const uiStream = toUIMessageStream({
        stream: result.stream,
        onError: (err) => {
          capturedError = capturedError ?? err;
          return classifyAIError(err, {
            callerAborted: Boolean(params.abortSignal?.aborted),
            timedOut,
          }).safeMessage;
        },
      });

      const reader = uiStream.getReader();
      const bufferedChunks: UIMessageChunk[] = [];
      let accumulatedOutputText = '';
      let committed = false;
      let streamCompletedDuringPreCommit = false;
      let preCommitFailure: unknown = null;

      while (!committed) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            if (
              capturedError ||
              timedOut ||
              Boolean(params.abortSignal?.aborted)
            ) {
              preCommitFailure =
                capturedError ??
                new Error(
                  timedOut
                    ? `AI stream timed out after ${timeoutMs}ms.`
                    : 'Stream aborted before producing content.'
                );
            } else {
              committed = true;
              streamCompletedDuringPreCommit = true;
            }
            break;
          }

          if (value.type === 'error') {
            preCommitFailure =
              capturedError ??
              new Error(value.errorText || 'Provider failed before first token.');
            break;
          }

          bufferedChunks.push(value);
          if (isMeaningfulUIMessageChunk(value)) {
            if (
              value.type === 'text-delta' ||
              value.type === 'reasoning-delta'
            ) {
              accumulatedOutputText += value.delta;
            }
            committed = true;
          }
        } catch (readErr) {
          preCommitFailure = capturedError ?? readErr;
          break;
        }
      }

      if (!committed) {
        cleanupTimers();
        await reader.cancel().catch(() => undefined);
        throw preCommitFailure ?? new Error('Provider failed before streaming content.');
      }

      let metricsRecorded = false;
      const finalizeStreamMetrics = (
        success: boolean,
        errorCategory?: AIErrorCategory
      ) => {
        if (metricsRecorded) return;
        metricsRecorded = true;
        cleanupTimers();

        const usage = estimateTokenUsageAndCost({
          provider: provider.type,
          model: provider.model,
          inputText: serializedInput,
          outputText: accumulatedOutputText,
          actualInputTokens: reportedUsage?.inputTokens,
          actualOutputTokens: reportedUsage?.outputTokens,
        });

        recordAIMetric({
          correlationId,
          operationName: 'career-chat-stream',
          provider: provider.type,
          model: provider.model,
          latencyMs: Number((performance.now() - startTime).toFixed(2)),
          success,
          isDemo: false,
          failoverOccurred,
          attempts: idx + 1,
          errorCategory,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          estimatedCostUsd: usage.estimatedCostUsd,
          timestamp: new Date().toISOString(),
        });
      };

      const committedStream = new ReadableStream<UIMessageChunk>({
        start(controller) {
          for (const chunk of bufferedChunks) {
            controller.enqueue(chunk);
          }
          if (streamCompletedDuringPreCommit) {
            finalizeStreamMetrics(true);
            controller.close();
          }
        },
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done) {
              if (capturedError || timedOut) {
                const cls = classifyAIError(
                  capturedError ??
                    new Error(`AI stream timed out after ${timeoutMs}ms.`),
                  {
                    callerAborted: Boolean(params.abortSignal?.aborted),
                    timedOut,
                  }
                );
                finalizeStreamMetrics(false, cls.category);
              } else {
                finalizeStreamMetrics(true);
              }
              controller.close();
              return;
            }

            if (value.type === 'error') {
              const cls = classifyAIError(
                capturedError ?? new Error(value.errorText),
                {
                  callerAborted: Boolean(params.abortSignal?.aborted),
                  timedOut,
                }
              );
              controller.enqueue({
                type: 'error',
                errorText: cls.safeMessage,
              });
              finalizeStreamMetrics(false, cls.category);
              await reader.cancel().catch(() => undefined);
              controller.close();
              return;
            }

            if (
              value.type === 'text-delta' ||
              value.type === 'reasoning-delta'
            ) {
              accumulatedOutputText += value.delta;
            }
            controller.enqueue(value);
          } catch (midErr) {
            // Content already started streaming — never switch providers mid-stream
            const cls = classifyAIError(capturedError ?? midErr, {
              callerAborted: Boolean(params.abortSignal?.aborted),
              timedOut,
            });
            controller.enqueue({
              type: 'error',
              errorText: cls.safeMessage,
            });
            finalizeStreamMetrics(false, cls.category);
            await reader.cancel().catch(() => undefined);
            controller.close();
          }
        },
        async cancel() {
          const callerAborted = Boolean(params.abortSignal?.aborted);
          if (timedOut) {
            finalizeStreamMetrics(false, 'TIMEOUT');
          } else if (callerAborted) {
            finalizeStreamMetrics(false, 'USER_ABORTED');
          } else {
            finalizeStreamMetrics(true);
          }
          await reader.cancel().catch(() => undefined);
        },
      });

      const response = createUIMessageStreamResponse({
        stream: committedStream,
        headers: {
          'x-correlation-id': correlationId,
          'x-hitai-provider': provider.type,
          'x-hitai-mode': 'live',
        },
      });

      return { response, provider, failoverOccurred, correlationId };
    } catch (err) {
      cleanupTimers();
      lastError = err;
      const classified = classifyAIError(err, {
        callerAborted: Boolean(params.abortSignal?.aborted),
        timedOut,
      });
      lastClassified = classified;

      if (!classified.failoverEligible || idx + 1 >= providers.length) {
        recordAIMetric({
          correlationId,
          operationName: 'career-chat-stream',
          provider: providers[0]!.type,
          model: providers[0]!.model,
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
        throw new Error(classified.safeMessage);
      }

      logStructuredEvent(
        'warn',
        'Streaming failed before first content chunk; failing over to secondary provider',
        {
          correlationId,
          failedProvider: provider.type,
          nextProvider: providers[idx + 1]?.type,
          errorCategory: classified.category,
        }
      );
    }
  }

  throw new Error(
    lastClassified?.safeMessage ||
      (lastError instanceof Error ? lastError.message : 'Unable to start AI stream.')
  );
}
