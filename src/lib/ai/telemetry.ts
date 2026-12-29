import { redactSensitiveData } from '@/lib/security/redaction';
import type { AIErrorCategory } from './error-classifier';

export interface AIOperationTelemetryEvent {
  correlationId: string;
  operationName: string;
  provider: 'groq' | 'anthropic' | 'demo';
  model: string;
  latencyMs: number;
  success: boolean;
  isDemo: boolean;
  failoverOccurred: boolean;
  attempts: number;
  errorCategory?: AIErrorCategory;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  timestamp: string;
}

const MAX_RECENT_EVENTS = 200;

interface MetricsState {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  liveRequests: number;
  demoRequests: number;
  failoverCount: number;
  errorCounts: Partial<Record<AIErrorCategory, number>>;
  providerCounts: Record<'groq' | 'anthropic' | 'demo', number>;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  latenciesMs: number[];
  recentEvents: AIOperationTelemetryEvent[];
}

const createInitialState = (): MetricsState => ({
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  liveRequests: 0,
  demoRequests: 0,
  failoverCount: 0,
  errorCounts: {},
  providerCounts: { groq: 0, anthropic: 0, demo: 0 },
  totalInputTokens: 0,
  totalOutputTokens: 0,
  totalEstimatedCostUsd: 0,
  latenciesMs: [],
  recentEvents: [],
});

let state: MetricsState = createInitialState();

export function createCorrelationId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function recordAIMetric(event: AIOperationTelemetryEvent): void {
  state.totalRequests += 1;
  if (event.success) {
    state.successfulRequests += 1;
  } else {
    state.failedRequests += 1;
  }
  if (event.isDemo) {
    state.demoRequests += 1;
  } else {
    state.liveRequests += 1;
  }
  if (event.failoverOccurred) {
    state.failoverCount += 1;
  }
  if (event.errorCategory) {
    state.errorCounts[event.errorCategory] =
      (state.errorCounts[event.errorCategory] ?? 0) + 1;
  }

  state.providerCounts[event.provider] += 1;
  state.totalInputTokens += event.inputTokens;
  state.totalOutputTokens += event.outputTokens;
  state.totalEstimatedCostUsd = Number(
    (state.totalEstimatedCostUsd + event.estimatedCostUsd).toFixed(6)
  );

  state.latenciesMs.push(event.latencyMs);
  if (state.latenciesMs.length > MAX_RECENT_EVENTS) {
    state.latenciesMs.shift();
  }

  state.recentEvents.push(event);
  if (state.recentEvents.length > 50) {
    state.recentEvents.shift();
  }
}

export function logStructuredEvent(
  level: 'info' | 'warn' | 'error',
  message: string,
  meta: Record<string, unknown> = {}
): void {
  if (process.env.NODE_ENV === 'test') {
    return;
  }

  // Never log raw resumes, prompts, or secrets; redact all string metadata
  const safeMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (/resume|cv|password|secret|token|apikey|prompt|rawtext/i.test(k)) {
      safeMeta[k] = '[REDACTED_FIELD]';
    } else if (typeof v === 'string') {
      safeMeta[k] = redactSensitiveData(v);
    } else {
      safeMeta[k] = v;
    }
  }

  const payload = JSON.stringify({
    level,
    message: redactSensitiveData(message),
    timestamp: new Date().toISOString(),
    ...safeMeta,
  });

  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

export function getOperationalMetricsSnapshot() {
  const sorted = [...state.latenciesMs].sort((a, b) => a - b);
  const p50 =
    sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] ?? 0 : 0;
  const p95 =
    sorted.length > 0
      ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0
      : 0;

  return {
    totalRequests: state.totalRequests,
    successfulRequests: state.successfulRequests,
    failedRequests: state.failedRequests,
    liveRequests: state.liveRequests,
    demoRequests: state.demoRequests,
    failoverCount: state.failoverCount,
    providerCounts: { ...state.providerCounts },
    errorCounts: { ...state.errorCounts },
    totalInputTokens: state.totalInputTokens,
    totalOutputTokens: state.totalOutputTokens,
    totalTokens: state.totalInputTokens + state.totalOutputTokens,
    totalEstimatedCostUsd: state.totalEstimatedCostUsd,
    latencyMs: {
      p50: Number(p50.toFixed(2)),
      p95: Number(p95.toFixed(2)),
      samples: sorted.length,
    },
    recentEventsCount: state.recentEvents.length,
  };
}

export function resetOperationalMetrics(): void {
  state = createInitialState();
}
