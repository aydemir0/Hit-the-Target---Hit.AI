'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ENGINEERING_ROLE_TRACKS,
  buildCareerDevelopmentPlan,
} from '@/lib/features/career-features';
import {
  DEMO_FIXTURE_PROFILE,
  useWorkspaceStore,
} from '@/lib/storage/use-workspace-store';

export default function CareerDevelopmentPage() {
  const {
    customProfile,
    completedMilestones,
    toggleRoadmapMilestone,
  } = useWorkspaceStore();

  const [selectedTrackId, setSelectedTrackId] = useState('fullstack-engineer');
  const [customJobText, setCustomJobText] = useState('');
  const [showSamplePlan, setShowSamplePlan] = useState(false);

  const effectiveCandidate =
    customProfile ?? (showSamplePlan ? DEMO_FIXTURE_PROFILE : null);

  const plan = useMemo(
    () =>
      effectiveCandidate
        ? buildCareerDevelopmentPlan({
            candidate: effectiveCandidate,
            targetTrackId: selectedTrackId,
            customTargetJobDescription: customJobText,
          })
        : null,
    [effectiveCandidate, selectedTrackId, customJobText]
  );

  if (!plan) {
    return (
      <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Career Development & Skill Gap Intelligence
          </h1>
          <p className="mt-1 text-muted-foreground">
            Compare your verified CV skills against transparent engineering track requirements, track learning milestones, and strengthen weak CV evidence.
          </p>
        </div>

        <section
          data-testid="profile-required-banner"
          aria-label="Candidate profile required"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              Personal Candidate Profile Required
            </h2>
            <p className="text-sm text-muted-foreground">
              Upload your CV or save your candidate profile on /profile to compute accurate skill gaps, or preview a labeled sample career plan below.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link
              href="/profile"
              className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95"
            >
              Set Up Profile (/profile)
            </Link>
            <button
              type="button"
              onClick={() => setShowSamplePlan(true)}
              className="px-4 py-2 rounded-lg border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted"
            >
              Preview Sample Career Plan (Demo Candidate)
            </button>
          </div>
        </section>
      </div>
    );
  }

  const allMilestones = plan.roadmapPhases.flatMap((p) => p.milestones);
  const completedCount = allMilestones.filter((m) =>
    completedMilestones.includes(m.id)
  ).length;

  return (
    <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Career Development & Skill Gap Intelligence
        </h1>
        <p className="mt-1 text-muted-foreground">
          Compare your{' '}
          {!customProfile ? 'sample demo fixture profile' : 'verified CV skills'}{' '}
          against transparent engineering track requirements, track learning milestones, and strengthen weak CV evidence. No fabricated salary or market statistics.
        </p>
      </div>

      {!customProfile && (
        <section
          aria-label="Sample preview notice"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-xs sm:text-sm font-medium text-foreground">
            Sample Output — Demo Candidate (Fixture)
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/profile"
              className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95"
            >
              Set Up Profile (/profile)
            </Link>
            <button
              type="button"
              onClick={() => setShowSamplePlan(false)}
              className="px-3 py-1.5 rounded-lg border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted"
            >
              Exit Sample Preview
            </button>
          </div>
        </section>
      )}

      {/* Track Selection */}
      <section className="bg-card border border-border rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="career-track-select"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Target Engineering Track
            </label>
            <select
              id="career-track-select"
              value={selectedTrackId}
              onChange={(e) => setSelectedTrackId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            >
              {ENGINEERING_ROLE_TRACKS.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="career-custom-jd"
              className="block text-sm font-medium text-foreground mb-1"
            >
              Or Derive Gaps from a Specific Target Job Posting (optional)
            </label>
            <input
              id="career-custom-jd"
              type="text"
              value={customJobText}
              onChange={(e) => setCustomJobText(e.target.value)}
              placeholder="Paste target job requirements to compute custom skill gaps..."
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
            />
          </div>
        </div>
      </section>

      {/* Skill Gap Breakdown */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-card border border-border rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-foreground">
            Verified Core Skills ({plan.skillGapAnalysis.matchedCoreSkills.length}/
            {plan.selectedTrack.coreSkills.length})
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {plan.skillGapAnalysis.matchedCoreSkills.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                No core track skills verified in profile yet.
              </span>
            ) : (
              plan.skillGapAnalysis.matchedCoreSkills.map((sk) => (
                <span
                  key={sk}
                  className="px-2.5 py-1 rounded text-xs font-medium bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border border-emerald-500/30"
                >
                  {sk}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-foreground">
            Missing Core Track Skills ({plan.skillGapAnalysis.missingCoreSkills.length})
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {plan.skillGapAnalysis.missingCoreSkills.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                All core track skills verified!
              </span>
            ) : (
              plan.skillGapAnalysis.missingCoreSkills.map((sk) => (
                <span
                  key={sk}
                  className="px-2.5 py-1 rounded text-xs font-medium bg-amber-500/15 text-amber-950 dark:text-amber-300 border border-amber-500/30"
                >
                  {sk}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-foreground">
            Adjacent Growth Skills ({plan.skillGapAnalysis.missingAdjacentSkills.length})
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {plan.skillGapAnalysis.missingAdjacentSkills.map((sk) => (
              <span
                key={sk}
                className="px-2.5 py-1 rounded text-xs font-medium bg-muted text-foreground border border-border"
              >
                {sk}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive Roadmap & Resume Suggestions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <section className="lg:col-span-7 bg-card border border-border rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">
              3-Phase Development Roadmap
            </h2>
            <span className="text-xs font-semibold px-2.5 py-1 rounded bg-muted text-foreground">
              {completedCount} / {allMilestones.length} Milestones Completed
            </span>
          </div>

          <div className="space-y-5">
            {plan.roadmapPhases.map((phase) => (
              <div
                key={phase.id}
                className="rounded-lg border border-border p-4 space-y-3 bg-muted/20"
              >
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    {phase.phaseTitle}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {phase.objective}
                  </p>
                </div>

                <ul className="space-y-2">
                  {phase.milestones.map((ms) => {
                    const checked = completedMilestones.includes(ms.id);
                    return (
                      <li key={ms.id} className="flex items-start gap-2.5">
                        <input
                          id={ms.id}
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRoadmapMilestone(ms.id)}
                          className="mt-0.5 rounded border-input"
                        />
                        <label
                          htmlFor={ms.id}
                          className={`text-xs leading-relaxed cursor-pointer ${
                            checked
                              ? 'line-through text-muted-foreground'
                              : 'text-foreground'
                          }`}
                        >
                          <strong className="font-semibold">
                            [{ms.skillTarget}]
                          </strong>{' '}
                          {ms.label}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <div className="lg:col-span-5 space-y-6">
          <section className="bg-card border border-border rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-foreground">
              Evidence-Based Resume Improvements
            </h2>
            <ul className="list-disc pl-5 space-y-2 text-xs text-foreground leading-relaxed">
              {plan.resumeImprovements.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </section>

          <section className="bg-card border border-border rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-foreground">
              Cross-Role Track Comparison
            </h2>
            <div className="space-y-2.5">
              {plan.roleComparisons.map((rc) => (
                <div
                  key={rc.trackId}
                  className="p-3 rounded-lg border border-border bg-background space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">
                      {rc.title}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {rc.matchedCoreCount}/{rc.totalCoreCount} core skills
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {rc.missingSkills.length > 0
                      ? `Unverified: ${rc.missingSkills.join(', ')}`
                      : 'All core track skills verified'}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
