'use client';

import React, { useState } from 'react';
import { prioritizeJobPosting } from './actions';
import { PrioritizationResult } from '@/lib/ai/prioritize-schema';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';

export default function PrioritizePage() {
  const [jobDescription, setJobDescription] = useState('');
  const [companyHint, setCompanyHint] = useState('');
  const [roleHint, setRoleHint] = useState('');
  const [result, setResult] = useState<PrioritizationResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedToTracker, setSavedToTracker] = useState(false);

  const {
    account,
    customProfile,
    isUsingDemoFixture,
    retrieveRagEvidence,
    setApplications,
    recordSavedAnalysis,
  } = useWorkspaceStore();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobDescription.trim()) {
      setError('Job description is required.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setResult(null);
    setSavedToTracker(false);

    try {
      const ragChunks = retrieveRagEvidence(jobDescription, 3);
      const res = await prioritizeJobPosting(jobDescription, {
        candidateOverride: customProfile ?? undefined,
        ragChunks: ragChunks.length > 0 ? ragChunks : undefined,
        allowAiProcessing: account.allowAiProcessing,
      });

      if (!res.ok) {
        setError(res.message);
        return;
      }

      const data = res.data;
      setResult(data);
      recordSavedAnalysis({
        analysisType: 'prioritize',
        title: `${roleHint.trim() || 'Job Opportunity'}${companyHint.trim() ? ` @ ${companyHint.trim()}` : ''}`,
        provider: data.provider || 'demo',
        isDemo: Boolean(data.isDemo),
        prioritization: data,
        payload: { jobDescription: jobDescription.slice(0, 500) },
      });
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message || 'An error occurred.');
      } else {
        setError('An error occurred.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveToTracker = () => {
    if (!result) return;
    const today = new Date().toISOString().slice(0, 10);
    setApplications((prev) => [
      {
        id: crypto.randomUUID(),
        companyName: companyHint.trim() || 'Target Company',
        jobTitle: roleHint.trim() || 'Evaluated Opportunity',
        status: 'Saved',
        applicationDate: today,
        jobDescription: jobDescription.trim(),
        linkedRecommendation: result.recommendation,
        notes: `[Prioritizer: ${result.recommendation}] ${result.reason}`,
      },
      ...prev,
    ]);
    setSavedToTracker(true);
  };

  const getRecommendationBadgeStyle = (rec: string) => {
    switch (rec) {
      case 'Apply':
        return 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border-emerald-500/30';
      case 'Maybe':
        return 'bg-amber-500/15 text-amber-950 dark:text-amber-300 border-amber-500/30';
      case 'Skip':
      default:
        return 'bg-rose-500/15 text-rose-950 dark:text-rose-300 border-rose-500/30';
    }
  };

  const getStateBadge = (state: string) => {
    switch (state) {
      case 'MATCHED':
        return 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
      case 'CONTRADICTED':
        return 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30';
      case 'UNKNOWN':
        return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
      default:
        return 'bg-muted text-muted-foreground border-border';
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 w-full space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground mb-1">
            Job Application Prioritizer
          </h1>
          <p className="text-muted-foreground text-base">
            Paste a job posting to evaluate mandatory vs. preferred requirements against your{' '}
            {isUsingDemoFixture ? 'demo candidate fixture' : 'verified CV & RAG profile'}.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-card border border-border rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="prioritize-company"
              className="block text-xs font-medium text-muted-foreground mb-1"
            >
              Company Name (optional — for saving to tracker)
            </label>
            <input
              id="prioritize-company"
              type="text"
              value={companyHint}
              onChange={(e) => setCompanyHint(e.target.value)}
              placeholder="e.g. Stripe"
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>
          <div>
            <label
              htmlFor="prioritize-role"
              className="block text-xs font-medium text-muted-foreground mb-1"
            >
              Role Title (optional)
            </label>
            <input
              id="prioritize-role"
              type="text"
              value={roleHint}
              onChange={(e) => setRoleHint(e.target.value)}
              placeholder="e.g. Frontend Software Engineer"
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prioritize-job-textarea" className="sr-only">
            Job Posting Text
          </label>
          <textarea
            id="prioritize-job-textarea"
            className="w-full min-h-[190px] p-4 border border-input bg-background rounded-lg focus:outline-none focus:ring-2 focus:ring-ring font-mono text-sm text-foreground"
            placeholder="Paste job posting here..."
            value={jobDescription}
            onChange={(e) => {
              setJobDescription(e.target.value);
              if (error) setError(null);
            }}
            disabled={isLoading}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="p-4 text-destructive bg-destructive/10 border border-destructive/30 rounded-lg"
          >
            <p className="text-sm">{error}</p>
            <button
              type="button"
              onClick={handleSubmit}
              className="mt-2 text-sm font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <button
            type="submit"
            disabled={isLoading || !jobDescription.trim()}
            className="px-6 py-2.5 bg-primary text-primary-foreground rounded-lg hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed font-medium text-sm"
          >
            {isLoading ? 'Analyzing...' : 'Analyze opportunity'}
          </button>
          <span className="text-xs text-muted-foreground">
            Missing profile details are treated as UNKNOWN, never false negative evidence.
          </span>
        </div>
      </form>

      {result && (
        <div className="border border-border rounded-xl overflow-hidden bg-card shadow-sm">
          <div
            className={`px-6 py-4 border-b ${getRecommendationBadgeStyle(result.recommendation)} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
          >
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-2xl font-bold">
                Recommendation: {result.recommendation}
              </h2>
              {result.isDemo !== undefined && (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded border border-current/30">
                  {result.isDemo
                    ? 'Deterministic Policy Engine (Demo Mode)'
                    : `AI + Policy Verified (${result.provider || 'live'})`}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleSaveToTracker}
              disabled={savedToTracker}
              className="px-3.5 py-1.5 rounded-lg bg-card text-foreground border border-border text-xs font-semibold hover:bg-muted disabled:opacity-60"
            >
              {savedToTracker ? 'Saved to Tracker' : 'Save to Job Tracker'}
            </button>
          </div>

          <div className="p-6 space-y-6">
            <section>
              <h3 className="text-base font-semibold text-foreground mb-1.5">
                Decision Rationale
              </h3>
              <p className="text-sm sm:text-base text-card-foreground leading-relaxed">
                {result.reason}
              </p>
            </section>

            <div className="grid md:grid-cols-2 gap-6">
              <section className="rounded-lg border border-border p-4 bg-muted/30">
                <h3 className="text-sm font-semibold text-foreground mb-2">
                  Confirmed Matches
                </h3>
                {result.confirmedMatches.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1 text-sm">
                    {result.confirmedMatches.map((match, i) => (
                      <li key={i} className="text-card-foreground">
                        {match}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground italic">
                    None verified yet
                  </p>
                )}

                {result.supportingEvidence && result.supportingEvidence.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-border">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                      Supporting Evidence Citations
                    </h4>
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {result.supportingEvidence.map((ev, idx) => (
                        <li key={idx}>• {ev}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-border p-4 bg-muted/30 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-2">
                    Gaps, Mismatches & Unknowns
                  </h3>
                  {result.gapsOrUnknowns.length > 0 ? (
                    <ul className="list-disc pl-5 space-y-1 text-sm">
                      {result.gapsOrUnknowns.map((gap, i) => (
                        <li key={i} className="text-card-foreground">
                          {gap}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">
                      No gaps or contradictions identified
                    </p>
                  )}
                </div>

                {result.clarificationRequests &&
                  result.clarificationRequests.length > 0 && (
                    <div className="pt-3 border-t border-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                        Clarification Questions
                      </h4>
                      <ul className="list-disc pl-5 space-y-1 text-xs text-foreground">
                        {result.clarificationRequests.map((q, idx) => (
                          <li key={idx}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </section>
            </div>

            {result.requirementEvaluations &&
              result.requirementEvaluations.length > 0 && (
                <section className="pt-4 border-t border-border">
                  <h3 className="text-sm font-semibold text-foreground mb-3">
                    Structured Requirement Matrix
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {result.requirementEvaluations.map((req, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-border bg-background flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {req.requirement}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              {req.importance}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${getStateBadge(req.state)}`}
                            >
                              {req.state}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {req.evidence}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

            {result.nextActions.length > 0 && (
              <section className="pt-4 border-t border-border">
                <h3 className="text-sm font-semibold text-foreground mb-2">
                  Actionable Next Steps
                </h3>
                <ol className="list-decimal pl-5 space-y-1 text-sm">
                  {result.nextActions.map((action, i) => (
                    <li key={i} className="text-card-foreground">
                      {action}
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
