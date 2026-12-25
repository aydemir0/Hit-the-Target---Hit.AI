import type { UIMessage } from 'ai';
import { z } from 'zod';

export const MAX_MESSAGES = 30;
export const MAX_MESSAGE_CHARS = 12000;
export const MAX_TOTAL_CHARS = 30000;
export const MAX_REQUEST_BYTES = 128 * 1024; // 128 KB max request body
export const DEFAULT_MAX_CONCURRENT_REQUESTS = 3;

const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 60 seconds
const MAX_REQUESTS_PER_WINDOW = 10;
const MAX_TRACKED_IDENTITIES = 5000;

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const rateLimitStore = new Map<string, RateLimitRecord>();
const activeConcurrencyMap = new Map<string, number>();

const ALLOWED_CLIENT_ROLES = new Set(['user', 'assistant']);

export const chatRequestEnvelopeSchema = z.object({
  messages: z.array(z.unknown()),
  sabotage: z.enum(['mid-stream', 'rate-limit', 'slow-response']).optional(),
  allowAiProcessing: z.boolean().optional(),
});

export function isSabotageAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

export function checkInputCaps(messages: UIMessage[] | undefined): string | null {
  if (!messages || !Array.isArray(messages)) {
    return 'Invalid request: messages array is required.';
  }

  if (messages.length === 0) {
    return 'Invalid request: at least one message is required.';
  }

  if (messages.length > MAX_MESSAGES) {
    return `Request blocked: exceeded maximum of ${MAX_MESSAGES} messages.`;
  }

  let totalChars = 0;

  for (const message of messages) {
    if (!message || typeof message !== 'object') {
      return 'Invalid request: malformed message entry.';
    }

    if (!ALLOWED_CLIENT_ROLES.has(message.role)) {
      return `Invalid message role: "${String(message.role)}" is not permitted from client requests.`;
    }

    if (Array.isArray(message.parts)) {
      for (const part of message.parts) {
        if (part && part.type === 'text') {
          if (typeof part.text !== 'string') {
            return 'Invalid request: text part must contain a string.';
          }
          const len = part.text.length;
          if (len > MAX_MESSAGE_CHARS) {
            return `Request blocked: a message exceeds the maximum of ${MAX_MESSAGE_CHARS} characters.`;
          }
          totalChars += len;
        }
      }
    }
  }

  if (totalChars > MAX_TOTAL_CHARS) {
    return `Request blocked: total content exceeds the maximum of ${MAX_TOTAL_CHARS} characters.`;
  }

  return null;
}

function evictExpiredRateLimits(now: number): void {
  if (rateLimitStore.size < MAX_TRACKED_IDENTITIES) return;
  for (const [key, record] of rateLimitStore.entries()) {
    if (now > record.resetTime) {
      rateLimitStore.delete(key);
    }
  }
  if (rateLimitStore.size >= MAX_TRACKED_IDENTITIES) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey) rateLimitStore.delete(oldestKey);
  }
}

export function checkRateLimit(
  ip: string,
  maxRequests = MAX_REQUESTS_PER_WINDOW
): boolean {
  const now = Date.now();
  const key = ip || 'unknown-ip';
  const record = rateLimitStore.get(key);

  if (!record || now > record.resetTime) {
    evictExpiredRateLimits(now);
    rateLimitStore.set(key, {
      count: 1,
      resetTime: now + RATE_LIMIT_WINDOW_MS,
    });
    return true;
  }

  if (record.count >= maxRequests) {
    return false;
  }

  record.count += 1;
  return true;
}

export interface DistributedRateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  backend: 'upstash-redis' | 'memory';
}

/**
 * Distributed rate limiter for serverless production deployments (Upstash Redis REST API)
 * with automatic fail-safe fallback to bounded in-memory sliding windows.
 */
export async function checkDistributedRateLimit(
  identity: string,
  scope = 'ai',
  maxRequests = MAX_REQUESTS_PER_WINDOW
): Promise<DistributedRateLimitResult> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const now = Date.now();
  const windowBucket = Math.floor(now / RATE_LIMIT_WINDOW_MS);
  const resetAt = (windowBucket + 1) * RATE_LIMIT_WINDOW_MS;
  const safeId = (identity || 'unknown-ip').replace(/[^A-Za-z0-9.:_-]/g, '_').slice(0, 80);

  if (upstashUrl && upstashToken) {
    try {
      const redisKey = `hitai:rl:${scope}:${safeId}:${windowBucket}`;
      const res = await fetch(`${upstashUrl.replace(/\/$/, '')}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['PEXPIRE', redisKey, RATE_LIMIT_WINDOW_MS],
        ]),
      });

      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const currentCount = Number(data?.[0]?.result ?? 1);
        return {
          allowed: currentCount <= maxRequests,
          remaining: Math.max(0, maxRequests - currentCount),
          resetAt,
          backend: 'upstash-redis',
        };
      }
    } catch {
      // Fall back safely to local rate limiter if Redis endpoint is unreachable
    }
  }

  const scopedKey = scope === 'chat' ? safeId : `${scope}:${safeId}`;
  const allowed = checkRateLimit(scopedKey, maxRequests);
  const rec = rateLimitStore.get(scopedKey);
  return {
    allowed,
    remaining: rec ? Math.max(0, maxRequests - rec.count) : maxRequests - 1,
    resetAt: rec?.resetTime ?? resetAt,
    backend: 'memory',
  };
}

export async function withConcurrencyGuard<T>(
  identity: string,
  fn: () => Promise<T>,
  maxConcurrent = DEFAULT_MAX_CONCURRENT_REQUESTS
): Promise<T> {
  const key = identity || 'unknown-ip';
  const current = activeConcurrencyMap.get(key) ?? 0;

  if (current >= maxConcurrent) {
    throw new Error(
      `Too many concurrent requests for this client (limit: ${maxConcurrent}). Please wait for active analysis to finish.`
    );
  }

  activeConcurrencyMap.set(key, current + 1);
  try {
    return await fn();
  } finally {
    const updated = (activeConcurrencyMap.get(key) ?? 1) - 1;
    if (updated <= 0) {
      activeConcurrencyMap.delete(key);
    } else {
      activeConcurrencyMap.set(key, updated);
    }
  }
}

function sanitizeIpToken(candidate: string | undefined | null): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 64) return null;
  if (!/^[A-Za-z0-9.:_-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const firstHop = sanitizeIpToken(xff.split(',')[0]);
    if (firstHop) return firstHop;
    return 'unknown-ip';
  }

  const realIp = sanitizeIpToken(req.headers.get('x-real-ip'));
  if (realIp) return realIp;

  return 'unknown-ip';
}
