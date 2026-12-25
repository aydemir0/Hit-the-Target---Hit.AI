'use client';

import React, { useEffect, useState } from 'react';

interface HealthPayload {
  status: string;
  service: string;
  version: string;
  timestamp: string;
  correlationId: string;
  ai?: {
    executionMode: string;
    primaryProvider: string;
    primaryModel: string;
    failoverConfigured: boolean;
    secondaryProvider: string | null;
  };
  infrastructure?: {
    databaseMode: string;
    rateLimitBackend: string;
  };
  metrics?: {
    totalRequests: number;
    liveRequests: number;
    demoRequests: number;
    failoverCount: number;
    totalTokens: number;
    totalEstimatedCostUsd: number;
    latencyMs: { p50: number; p95: number; samples: number };
  };
}

export default function HealthPage() {
  const [data, setData] = useState<HealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        const res = await fetch('/api/health');
        if (!res.ok) throw new Error('Failed to fetch health data');
        const json = (await res.json()) as HealthPayload;
        if (active) {
          setData(json);
          setError(null);
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unknown error');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void loadInitial();
    return () => {
      active = false;
    };
  }, []);

  const handleRefresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('Failed to fetch health data');
      const json = (await res.json()) as HealthPayload;
      setData(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground">
            System Health & Observability
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Privacy-safe runtime diagnostics, AI provider failover status, and latency/cost telemetry.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          className="px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted"
        >
          Refresh
        </button>
      </div>

      {loading && (
        <div className="bg-card border border-border rounded-xl p-6 text-sm text-muted-foreground">
          Checking health status...
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="bg-destructive/10 border border-destructive/30 rounded-xl p-4 text-sm text-destructive"
        >
          Error: {error}
        </div>
      )}

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-card border border-border rounded-xl p-5">
              <div className="text-xs font-medium uppercase text-muted-foreground">
                AI Execution Mode
              </div>
              <div className="mt-1 text-lg font-bold text-foreground">
                {data.ai?.executionMode || 'unknown'}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Primary: {data.ai?.primaryProvider} · Failover:{' '}
                {data.ai?.failoverConfigured
                  ? data.ai.secondaryProvider
                  : 'not configured'}
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-5">
              <div className="text-xs font-medium uppercase text-muted-foreground">
                Latency (p50 / p95)
              </div>
              <div className="mt-1 text-lg font-bold text-foreground">
                {data.metrics?.latencyMs.p50 ?? 0}ms /{' '}
                {data.metrics?.latencyMs.p95 ?? 0}ms
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.metrics?.totalRequests ?? 0} requests ·{' '}
                {data.metrics?.failoverCount ?? 0} failovers
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-5">
              <div className="text-xs font-medium uppercase text-muted-foreground">
                Token & Cost Telemetry
              </div>
              <div className="mt-1 text-lg font-bold text-foreground">
                {data.metrics?.totalTokens ?? 0} tokens
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Est. cost: ${(data.metrics?.totalEstimatedCostUsd ?? 0).toFixed(4)}
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl p-5">
            <h2 className="text-sm font-semibold text-foreground mb-3">
              Raw Health & Correlation Snapshot
            </h2>
            <pre className="bg-muted p-4 rounded-lg text-xs overflow-auto text-foreground font-mono">
              {JSON.stringify(data, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
