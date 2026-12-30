import { classifyAIError } from '@/lib/ai/error-classifier';

export type ActionErrorCode =
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'CONCURRENCY_LIMITED'
  | 'AI_SERVICE_ERROR';

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ActionErrorCode; message: string };

export function mapUnexpectedActionError(err: unknown): {
  ok: false;
  code: ActionErrorCode;
  message: string;
} {
  if (
    err instanceof Error &&
    /Too many concurrent requests/i.test(err.message)
  ) {
    return {
      ok: false,
      code: 'CONCURRENCY_LIMITED',
      message: err.message,
    };
  }

  const classified = classifyAIError(err);
  return {
    ok: false,
    code:
      classified.category === 'RATE_LIMITED'
        ? 'RATE_LIMITED'
        : classified.category === 'VALIDATION_ERROR'
          ? 'VALIDATION_ERROR'
          : 'AI_SERVICE_ERROR',
    message: classified.safeMessage,
  };
}
