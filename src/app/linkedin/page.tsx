'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { analyzeLinkedInAction } from '@/app/actions/career-actions';
import {
  CAREER_ACTION_LIMITS,
  fitTextToLimitPreservingLines,
  formatCareerActionValidationError,
  linkedInInputSchema,
} from '@/lib/ai/career-action-schemas';
import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import type { LinkedInOptimizationResult } from '@/lib/features/career-features';
import {
  DEMO_FIXTURE_PROFILE,
  useWorkspaceStore,
} from '@/lib/storage/use-workspace-store';

interface LinkedInFormValues {
  targetRole: string;
  headline: string;
  summary: string;
  experienceText: string;
  skillsText: string;
  projectsText: string;
}

function buildLinkedInPrefill(prof: CandidateProfileInput | null): {
  values: LinkedInFormValues;
  warnings: string[];
} {
  if (!prof) {
    return {
      values: {
        targetRole: '',
        headline: '',
        summary: '',
        experienceText: '',
        skillsText: '',
        projectsText: '',
      },
      warnings: [],
    };
  }

  const warnings: string[] = [];
  const rawSkillsText = (prof.skills || []).join(', ');
  const skillsText = fitTextToLimitPreservingLines(
    rawSkillsText,
    CAREER_ACTION_LIMITS.linkedInSkills
  );
  if (rawSkillsText.length > CAREER_ACTION_LIMITS.linkedInSkills) {
    warnings.push(
      `Auto-filled skills text was shortened from ${rawSkillsText.length.toLocaleString('en-US')} to ${skillsText.length.toLocaleString('en-US')} characters to fit the ${CAREER_ACTION_LIMITS.linkedInSkills.toLocaleString('en-US')}-character LinkedIn analyzer limit. Your saved profile was not modified.`
    );
  }

  const rawProjectsText =
    prof.projects
      ?.map((p) => `${p.name || 'Project'}: ${p.evidence || ''}`)
      .join('\n') || '';
  const projectsText = fitTextToLimitPreservingLines(
    rawProjectsText,
    CAREER_ACTION_LIMITS.linkedInProjects
  );
  if (rawProjectsText.length > CAREER_ACTION_LIMITS.linkedInProjects) {
    warnings.push(
      `Auto-filled projects text was shortened from ${rawProjectsText.length.toLocaleString('en-US')} to ${projectsText.length.toLocaleString('en-US')} characters to fit the ${CAREER_ACTION_LIMITS.linkedInProjects.toLocaleString('en-US')}-character LinkedIn analyzer limit. Your saved profile was not modified.`
    );
  }

  return {
    values: {
      targetRole: prof.targetRole || '',
      headline: '',
      summary: prof.summary || '',
      experienceText: '',
      skillsText,
      projectsText,
    },
    warnings,
  };
}

export default function LinkedInPage() {
  const { account, customProfile, recordSavedAnalysis } = useWorkspaceStore();

  const currentProfileKey = JSON.stringify(customProfile ?? null);
  const prefill = buildLinkedInPrefill(customProfile);
  const [draft, setDraft] = useState<{
    accountId: string;
    profileKey: string;
    dirty: boolean;
    values: LinkedInFormValues;
  } | null>(null);

  const formValues =
    draft &&
    draft.accountId === account.userId &&
    (draft.dirty || draft.profileKey === currentProfileKey)
      ? draft.values
      : prefill.values;

  const {
    targetRole,
    headline,
    summary,
    experienceText,
    skillsText,
    projectsText,
  } = formValues;

  const updateFields = (patch: Partial<LinkedInFormValues>) => {
    setDraft({
      accountId: account.userId,
      profileKey: currentProfileKey,
      dirty: true,
      values: {
        ...formValues,
        ...patch,
      },
    });
  };

  const [result, setResult] = useState<LinkedInOptimizationResult | null>(null);
  const [isSampleOutput, setIsSampleOutput] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validationPayload = {
      targetRole,
      headline,
      summary,
      experienceText,
      skillsText,
      projectsText,
      candidate: customProfile ?? undefined,
      allowAiProcessing: account.allowAiProcessing,
    };
    const validation = linkedInInputSchema.safeParse(validationPayload);
    if (!validation.success) {
      setError(formatCareerActionValidationError('linkedin', validation.error));
      return;
    }

    if (!customProfile) {
      setError(
        'No personal candidate profile saved yet. Please set up your profile on /profile first, or use the separate "Run Sample LinkedIn Audit (Demo Candidate)" button.'
      );
      return;
    }

    setIsLoading(true);
    try {
      const res = await analyzeLinkedInAction({
        ...validationPayload,
        candidate: customProfile,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      const data = res.data;
      setResult(data);
      setIsSampleOutput(false);
      recordSavedAnalysis({
        analysisType: 'linkedin',
        title: `LinkedIn Audit — ${targetRole}`,
        provider: data.provider,
        isDemo: data.isDemo,
        payload: { suggestedHeadline: data.suggestedHeadline },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to analyze LinkedIn content.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleAnalyzeSample = async () => {
    setError(null);
    const samplePrefill = buildLinkedInPrefill(DEMO_FIXTURE_PROFILE).values;
    setIsLoading(true);
    try {
      const res = await analyzeLinkedInAction({
        targetRole:
          targetRole.trim() ||
          samplePrefill.targetRole ||
          'Junior Full-Stack Software Engineer',
        headline: headline.trim() || samplePrefill.headline,
        summary: summary.trim() || samplePrefill.summary,
        experienceText: experienceText.trim() || samplePrefill.experienceText,
        skillsText: skillsText.trim() || samplePrefill.skillsText,
        projectsText: projectsText.trim() || samplePrefill.projectsText,
        candidate: DEMO_FIXTURE_PROFILE,
        allowAiProcessing: false,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setResult(res.data);
      setIsSampleOutput(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to generate sample LinkedIn audit.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard?.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1800);
  };

  return (
    <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          LinkedIn Profile Optimizer
        </h1>
        <p className="mt-1 text-muted-foreground">
          Paste your own LinkedIn sections for factual, recruiter-scannable rewrites. HIT.AI never scrapes LinkedIn URLs or invents employment claims.
        </p>
      </div>

      {!customProfile && (
        <section
          data-testid="profile-required-banner"
          aria-label="Candidate profile required"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              Personal Candidate Profile Required
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Save your verified CV or profile before running a personalized LinkedIn audit, or preview a labeled sample below.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link
              href="/profile"
              className="inline-flex items-center justify-center px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95"
            >
              Set Up Profile (/profile)
            </Link>
            <button
              type="button"
              disabled={isLoading}
              onClick={handleAnalyzeSample}
              className="px-3.5 py-2 rounded-lg border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted disabled:opacity-50"
            >
              Run Sample LinkedIn Audit (Demo Candidate)
            </button>
          </div>
        </section>
      )}

      {prefill.warnings.length > 0 && (
        <div
          data-testid="linkedin-prefill-truncation-notice"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground space-y-1"
        >
          <p className="font-semibold">
            Auto-filled LinkedIn fields were shortened to fit analyzer limits (your saved profile is unchanged):
          </p>
          <ul className="list-disc pl-5 space-y-0.5">
            {prefill.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form
          onSubmit={handleAnalyze}
          className="lg:col-span-5 bg-card border border-border rounded-xl p-6 space-y-4 h-fit"
        >
          <h2 className="text-lg font-semibold text-foreground">
            Your Profile Content
          </h2>

          <div>
            <label
              htmlFor="li-target-role"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Target Role
            </label>
            <input
              id="li-target-role"
              type="text"
              required
              value={targetRole}
              onChange={(e) => updateFields({ targetRole: e.target.value })}
              placeholder="e.g. Full-Stack Software Engineer"
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          <div>
            <label
              htmlFor="li-headline"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Current Headline
            </label>
            <input
              id="li-headline"
              type="text"
              value={headline}
              onChange={(e) => updateFields({ headline: e.target.value })}
              placeholder="e.g. Software Developer"
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          <div>
            <label
              htmlFor="li-summary"
              className="block text-sm font-medium text-foreground mb-1"
            >
              About / Summary Section
            </label>
            <textarea
              id="li-summary"
              rows={3}
              value={summary}
              onChange={(e) => updateFields({ summary: e.target.value })}
              placeholder="Paste your LinkedIn About text..."
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          <div>
            <label
              htmlFor="li-experience"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Experience Bullets
            </label>
            <textarea
              id="li-experience"
              rows={3}
              value={experienceText}
              onChange={(e) => updateFields({ experienceText: e.target.value })}
              placeholder="Paste your role titles and bullet points..."
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          <div>
            <label
              htmlFor="li-skills"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Skills & Featured Projects
            </label>
            <textarea
              id="li-skills"
              rows={3}
              value={`${skillsText}${projectsText ? `\n${projectsText}` : ''}`}
              onChange={(e) => {
                const val = e.target.value;
                const firstNewline = val.indexOf('\n');
                if (
                  firstNewline !== -1 &&
                  firstNewline <= CAREER_ACTION_LIMITS.linkedInSkills
                ) {
                  updateFields({
                    skillsText: val.slice(0, firstNewline),
                    projectsText: val.slice(firstNewline + 1),
                  });
                } else {
                  updateFields({
                    skillsText: val,
                    projectsText: '',
                  });
                }
              }}
              placeholder="List your skills and featured portfolio projects..."
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95 disabled:opacity-50"
          >
            {isLoading ? 'Analyzing Profile...' : 'Analyze & Optimize Sections'}
          </button>
        </form>

        <section className="lg:col-span-7 bg-card border border-border rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">
              Fact-Preserving Recommendations
            </h2>
            {result && (
              <span className="text-xs text-muted-foreground">
                {isSampleOutput
                  ? 'Sample Output — Demo Candidate (Fixture)'
                  : result.isDemo
                    ? 'Deterministic Audit Engine (Demo Mode)'
                    : `Live AI (${result.provider})`}
              </span>
            )}
          </div>

          {!result ? (
            <div className="p-10 text-center border border-dashed border-border rounded-xl text-sm text-muted-foreground">
              Paste your LinkedIn sections on the left to generate tailored headline and summary rewrites plus section-by-section diagnostics.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="p-4 rounded-xl border border-border bg-muted/40 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    Suggested Headline
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      copyText('headline', result.suggestedHeadline)
                    }
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {copiedField === 'headline' ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <p className="text-sm font-medium text-foreground">
                  {result.suggestedHeadline}
                </p>
              </div>

              <div className="p-4 rounded-xl border border-border bg-muted/40 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    Suggested About Summary
                  </h3>
                  <button
                    type="button"
                    onClick={() => copyText('summary', result.suggestedSummary)}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {copiedField === 'summary' ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <p className="text-sm text-foreground leading-relaxed">
                  {result.suggestedSummary}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-border bg-background">
                  <div className="font-semibold text-foreground mb-1">
                    Headline Diagnostics
                  </div>
                  <p className="text-muted-foreground">
                    {result.sectionFeedback.headline}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-border bg-background">
                  <div className="font-semibold text-foreground mb-1">
                    Summary Diagnostics
                  </div>
                  <p className="text-muted-foreground">
                    {result.sectionFeedback.summary}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-border bg-background">
                  <div className="font-semibold text-foreground mb-1">
                    Experience Diagnostics
                  </div>
                  <p className="text-muted-foreground">
                    {result.sectionFeedback.experience}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-border bg-background">
                  <div className="font-semibold text-foreground mb-1">
                    Skills & Projects Diagnostics
                  </div>
                  <p className="text-muted-foreground">
                    {result.sectionFeedback.skillsAndProjects}
                  </p>
                </div>
              </div>

              {result.verifiedKeywordsToHighlight.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Verified Keywords Detected in Your Content
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {result.verifiedKeywordsToHighlight.map((kw) => (
                      <span
                        key={kw}
                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-muted border border-border text-foreground"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-border">
                <h3 className="text-sm font-semibold text-foreground mb-2">
                  Action Checklist
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs text-foreground">
                  {result.actionableImprovements.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
