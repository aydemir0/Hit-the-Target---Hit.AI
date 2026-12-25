import { NextResponse } from 'next/server';
import { getOrderedAIProviders } from '@/lib/ai/model-config';
import {
  createCorrelationId,
  getOperationalMetricsSnapshot,
} from '@/lib/ai/telemetry';

export const dynamic = 'force-dynamic';

export async function GET() {
  const correlationId = createCorrelationId();
  const providers = getOrderedAIProviders();
  const hasSupabase = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
  const hasDistributedRateLimit = Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() &&
      process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  );

  return NextResponse.json(
    {
      status: 'ok',
      service: 'Hit.AI',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      correlationId,
      ai: {
        executionMode: providers.length > 0 ? 'live' : 'deterministic-demo',
        primaryProvider: providers[0]?.type ?? 'demo',
        primaryModel: providers[0]?.model ?? 'deterministic-policy-engine',
        failoverConfigured: providers.length > 1,
        secondaryProvider: providers[1]?.type ?? null,
      },
      infrastructure: {
        databaseMode: hasSupabase ? 'supabase-postgres-rls' : 'local-isolated-storage',
        rateLimitBackend: hasDistributedRateLimit ? 'upstash-redis' : 'bounded-memory',
      },
      metrics: getOperationalMetricsSnapshot(),
    },
    {
      headers: {
        'x-correlation-id': correlationId,
        'Cache-Control': 'no-store',
      },
    }
  );
}
