import { redactSensitiveData } from '@/lib/security/redaction';

export type AIErrorCategory =
  | 'USER_ABORTED'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'AUTH_INVALID'
  | 'PROVIDER_UNAVAILABLE'
  | 'SCHEMA_VALIDATION'
  | 'VALIDATION_ERROR'
  | 'UNKNOWN_ERROR';

export interface ClassifiedAIError {
  category: AIErrorCategory;
  retryable: boolean;
  failoverEligible: boolean;
  httpStatus: number;
  safeMessage: string;
}

export function classifyAIError(
  error: unknown,
  context?: { callerAborted?: boolean; timedOut?: boolean }
): ClassifiedAIError {
  const statusCode =
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : undefined;

  const rawMessage =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error ?? 'Unknown error');
  const lower = rawMessage.toLowerCase();

  if (context?.callerAborted) {
    return {
      category: 'USER_ABORTED',
      retryable: false,
      failoverEligible: false,
      httpStatus: 499,
      safeMessage: 'Request was cancelled by the caller.',
    };
  }

  if (
    context?.timedOut ||
    statusCode === 408 ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    lower.includes('timeout')
  ) {
    return {
      category: 'TIMEOUT',
      retryable: true,
      failoverEligible: true,
      httpStatus: 504,
      safeMessage: 'The AI provider timed out while processing the request.',
    };
  }

  if (
    statusCode === 429 ||
    lower.includes('429') ||
    lower.includes('too many requests') ||
    lower.includes('rate limit') ||
    lower.includes('quota')
  ) {
    return {
      category: 'RATE_LIMITED',
      retryable: true,
      failoverEligible: true,
      httpStatus: 429,
      safeMessage: 'AI provider rate limit reached. Please wait a moment and retry.',
    };
  }

  if (
    statusCode === 401 ||
    statusCode === 403 ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication')
  ) {
    return {
      category: 'AUTH_INVALID',
      retryable: false,
      failoverEligible: true,
      httpStatus: 502,
      safeMessage: 'AI provider authentication failed on the server.',
    };
  }

  if (
    statusCode === 404 ||
    (statusCode !== undefined && statusCode >= 500) ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('service unavailable') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      category: 'PROVIDER_UNAVAILABLE',
      retryable: statusCode !== 404,
      failoverEligible: true,
      httpStatus: 503,
      safeMessage: 'The AI provider is temporarily unavailable.',
    };
  }

  if (
    lower.includes('zoderror') ||
    lower.includes('noobjectgenerated') ||
    lower.includes('schema') ||
    lower.includes('json parse')
  ) {
    return {
      category: 'SCHEMA_VALIDATION',
      retryable: true,
      failoverEligible: true,
      httpStatus: 502,
      safeMessage: 'The AI provider returned an invalid structured output.',
    };
  }

  if (lower.includes('aborted') || lower.includes('aborterror')) {
    return {
      category: 'USER_ABORTED',
      retryable: false,
      failoverEligible: false,
      httpStatus: 499,
      safeMessage: 'Request was aborted.',
    };
  }

  return {
    category: 'UNKNOWN_ERROR',
    retryable: false,
    failoverEligible: true,
    httpStatus: 500,
    safeMessage: redactSensitiveData(
      error instanceof Error ? error.message : 'An unexpected AI error occurred.'
    ),
  };
}
