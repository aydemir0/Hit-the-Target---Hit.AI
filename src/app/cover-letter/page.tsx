'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { createCoverLetterAction } from '@/app/actions/career-actions';
import type {
  CoverLetterLength,
  CoverLetterResult,
  CoverLetterTone,
} from '@/lib/features/career-features';
import {
  DEMO_FIXTURE_PROFILE,
  useWorkspaceStore,
} from '@/lib/storage/use-workspace-store';

export default function CoverLetterPage() {
  const {
    account,
    customProfile,
    applications,
    retrieveRagEvidence,
    recordSavedAnalysis,
  } = useWorkspaceStore();

  const [selectedAppId, setSelectedAppId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [tone, setTone] = useState<CoverLetterTone>('professional');
  const [length, setLength] = useState<CoverLetterLength>('standard');

  const [result, setResult] = useState<CoverLetterResult | null>(null);
  const [isSampleOutput, setIsSampleOutput] = useState(false);
  const [editableText, setEditableText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSelectSavedJob = (appId: string) => {
    setSelectedAppId(appId);
    const found = applications.find((a) => a.id === appId);
    if (found) {
      setCompanyName(found.companyName);
      setJobTitle(found.jobTitle);
      if (found.jobDescription) {
        setJobDescription(found.jobDescription);
      } else if (found.notes) {
        setJobDescription(`${found.jobTitle} at ${found.companyName}\n${found.notes}`);
      }
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCopied(false);

    if (!companyName.trim() || !jobTitle.trim() || jobDescription.trim().length < 15) {
      setError(
        'Enter company name, job title, and at least 15 characters of job description.'
      );
      return;
    }

    if (!customProfile) {
      setError(
        'No personal candidate profile saved yet. Please set up your profile on /profile first, or use the separate "Generate Sample Cover Letter (Demo Candidate)" button to preview an example.'
      );
      return;
    }

    setIsLoading(true);
    try {
      const ragChunks = retrieveRagEvidence(jobDescription, 3);
      const res = await createCoverLetterAction({
        companyName: companyName.trim(),
        jobTitle: jobTitle.trim(),
        jobDescription: jobDescription.trim(),
        tone,
        length,
        candidate: customProfile,
        ragChunks,
        allowAiProcessing: account.allowAiProcessing,
      });

      if (!res.ok) {
        setError(res.message);
        return;
      }

      const generated = res.data;
      setResult(generated);
      setIsSampleOutput(false);
      setEditableText(generated.coverLetter);
      recordSavedAnalysis({
        analysisType: 'cover_letter',
        title: `Cover Letter — ${jobTitle.trim()} @ ${companyName.trim()}`,
        provider: generated.provider,
        isDemo: generated.isDemo,
        payload: { tone, length },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not generate cover letter.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleGenerateSample = async () => {
    setError(null);
    setCopied(false);

    const sampleCompany = companyName.trim() || 'Example Corp';
    const sampleRole =
      jobTitle.trim() ||
      DEMO_FIXTURE_PROFILE.targetRole ||
      'Junior Full-Stack Software Engineer';
    const sampleJd =
      jobDescription.trim().length >= 15
        ? jobDescription.trim()
        : 'Sample role seeking a Junior Full-Stack Software Engineer experienced with TypeScript, React, Next.js, Git, and REST APIs.';

    setIsLoading(true);
    try {
      const res = await createCoverLetterAction({
        companyName: sampleCompany,
        jobTitle: sampleRole,
        jobDescription: sampleJd,
        tone,
        length,
        candidate: DEMO_FIXTURE_PROFILE,
        ragChunks: [],
        allowAiProcessing: false,
      });

      if (!res.ok) {
        setError(res.message);
        return;
      }

      const generated = res.data;
      setResult(generated);
      setIsSampleOutput(true);
      setEditableText(generated.coverLetter);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not generate sample cover letter.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!editableText) return;
    await navigator.clipboard?.writeText(editableText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = (ext: 'txt' | 'md') => {
    if (!editableText) return;
    const blob = new Blob([editableText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cover-letter-${(companyName.trim() || 'sample')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Cover Letter Generator
        </h1>
        <p className="mt-1 text-muted-foreground">
          Generate tailored, fact-verified cover letters grounded strictly in your verified CV & RAG evidence. Unverified qualifications and demo fixtures are never mixed into your real cover letters.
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
              Upload your CV or save your verified profile before generating a personal cover letter, or preview an explicitly labeled sample below.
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
              onClick={handleGenerateSample}
              className="px-3.5 py-2 rounded-lg border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted disabled:opacity-50"
            >
              Generate Sample (Demo Candidate)
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 bg-card border border-border rounded-xl p-6 space-y-4 h-fit"
        >
          <h2 className="text-lg font-semibold text-foreground">
            Role & Style Settings
          </h2>

          {applications.length > 0 && (
            <div>
              <label
                htmlFor="cl-saved-job"
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                Load from Saved Job Tracker
              </label>
              <select
                id="cl-saved-job"
                value={selectedAppId}
                onChange={(e) => handleSelectSavedJob(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              >
                <option value="">-- Select a saved job application --</option>
                {applications.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.jobTitle} — {app.companyName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="cl-company"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Company Name
            </label>
            <input
              id="cl-company"
              type="text"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Linear"
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          <div>
            <label
              htmlFor="cl-title"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Target Job Title
            </label>
            <input
              id="cl-title"
              type="text"
              required
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="e.g. Full-Stack Product Engineer"
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cl-tone"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Tone
              </label>
              <select
                id="cl-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value as CoverLetterTone)}
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              >
                <option value="professional">Professional</option>
                <option value="confident">Confident</option>
                <option value="concise">Concise</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="cl-length"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Length
              </label>
              <select
                id="cl-length"
                value={length}
                onChange={(e) => setLength(e.target.value as CoverLetterLength)}
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              >
                <option value="short">Short (~150 words)</option>
                <option value="standard">Standard (~230 words)</option>
                <option value="detailed">Detailed (~330 words)</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="cl-description"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Job Description
            </label>
            <textarea
              id="cl-description"
              rows={6}
              required
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the job posting requirements and responsibilities..."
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
            {isLoading ? 'Generating Grounded Draft...' : 'Generate Cover Letter'}
          </button>
        </form>

        <section className="lg:col-span-7 bg-card border border-border rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Tailored Editor & Fact Audit
              </h2>
              {result && (
                <p className="text-xs text-muted-foreground">
                  {isSampleOutput
                    ? 'Sample Output — Demo Candidate (Fixture)'
                    : result.isDemo
                      ? 'Deterministic Evidence Composer (Demo Mode)'
                      : `Generated via ${result.provider}`}
                </p>
              )}
            </div>

            {editableText && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold hover:bg-muted"
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('txt')}
                  className="px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold hover:bg-muted"
                >
                  Export .txt
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('md')}
                  className="px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold hover:bg-muted"
                >
                  Export .md
                </button>
              </div>
            )}
          </div>

          {!result ? (
            <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              Select a saved job or paste a job description on the left to generate an editable, fact-checked cover letter.
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="cl-editor" className="sr-only">
                  Editable Cover Letter
                </label>
                <textarea
                  id="cl-editor"
                  rows={14}
                  value={editableText}
                  onChange={(e) => setEditableText(e.target.value)}
                  className="w-full p-4 rounded-lg border border-input bg-background text-sm leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-border bg-muted/40 p-3.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground mb-2">
                    Verified Evidence Used
                  </h3>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {result.groundedEvidenceUsed.map((ev, i) => (
                      <li key={i}>• {ev}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-border bg-muted/40 p-3.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground mb-2">
                    Unverified Job Skills Safely Omitted
                  </h3>
                  {result.unverifiedJobSkillsOmitted.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      All detected job technologies matched your verified profile.
                    </p>
                  ) : (
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {result.unverifiedJobSkillsOmitted.map((sk, i) => (
                        <li key={i}>• {sk} (omitted — not in verified CV)</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
