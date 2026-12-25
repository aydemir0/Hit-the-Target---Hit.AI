'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  CheckCircle2,
  Clock,
  Compass,
  FileText,
  MessageSquare,
  Mic,
  Target,
  UserCheck,
} from 'lucide-react';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';
import { computeFollowUpAlerts } from '@/lib/features/tracker-utils';

export default function Home() {
  const {
    account,
    activeProfile,
    isUsingDemoFixture,
    resumes,
    applications,
    analyses,
    interviewHistory,
  } = useWorkspaceStore();

  const totalApps = applications.length;
  const appliedCount = applications.filter((a) => a.status === 'Applied').length;
  const interviewCount = applications.filter((a) => a.status === 'Interview').length;
  const offerCount = applications.filter((a) => a.status === 'Offer').length;
  const alerts = computeFollowUpAlerts(applications);

  return (
    <div className="w-full max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      {/* Workspace Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Career Intelligence Dashboard
          </h1>
          <p className="mt-1 text-sm sm:text-base text-muted-foreground">
            Evidence-based application decisions, verified CV retrieval, and structured career preparation for{' '}
            <span className="font-medium text-foreground">{account.displayName}</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/profile"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card text-foreground text-sm font-medium hover:bg-muted transition-colors"
          >
            <UserCheck className="w-4 h-4" aria-hidden="true" />
            <span>{isUsingDemoFixture ? 'Upload Your CV' : 'Manage CV & RAG'}</span>
          </Link>
          <Link
            href="/prioritize"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95 transition-opacity"
          >
            <Target className="w-4 h-4" aria-hidden="true" />
            <span>Evaluate Job Posting</span>
          </Link>
        </div>
      </div>

      {/* Profile Source Banner */}
      {isUsingDemoFixture && (
        <section
          aria-label="Profile status notice"
          className="rounded-xl border border-border bg-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              Demo Candidate Fixture Active
            </h2>
            <p className="text-sm text-muted-foreground">
              You are currently previewing HIT.AI with the labeled demo fixture (
              {activeProfile.targetRole}). Upload a PDF/DOCX resume or paste your CV text to run personalized, RAG-grounded analyses.
            </p>
          </div>
          <Link
            href="/profile"
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            <span>Configure Profile</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </section>
      )}

      {/* Key Application & Readiness Metrics */}
      <section aria-label="Application pipeline metrics">
        <h2 className="sr-only">Pipeline Metrics</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Tracked Roles
            </div>
            <div className="mt-2 text-3xl font-bold text-foreground">{totalApps}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {appliedCount} active applied
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Interviews & Offers
            </div>
            <div className="mt-2 text-3xl font-bold text-foreground">
              {interviewCount}{' '}
              <span className="text-base font-normal text-muted-foreground">
                / {offerCount} offer{offerCount === 1 ? '' : 's'}
              </span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {interviewHistory.length} simulator practice session(s)
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Verified CV Versions
            </div>
            <div className="mt-2 text-3xl font-bold text-foreground">
              {resumes.length}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {(activeProfile.skills || []).length} verified skills indexed
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Action Reminders
            </div>
            <div className="mt-2 text-3xl font-bold text-foreground">
              {alerts.length}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              Upcoming deadlines & follow-ups
            </div>
          </div>
        </div>
      </section>

      {/* Reminders & Recent Activity */}
      {(alerts.length > 0 || analyses.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                <Clock className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                <span>Upcoming Deadlines & Follow-Ups</span>
              </h2>
              <Link
                href="/applications"
                className="text-xs font-medium text-primary hover:underline"
              >
                Open Tracker
              </Link>
            </div>
            {alerts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No urgent deadlines or follow-ups due within the next 7 days.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {alerts.slice(0, 4).map((alert) => (
                  <li
                    key={`${alert.applicationId}-${alert.type}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div>
                      <div className="font-medium text-foreground">
                        {alert.jobTitle} — {alert.companyName}
                      </div>
                      <div className="text-xs text-muted-foreground">{alert.label}</div>
                    </div>
                    <Link
                      href="/applications"
                      className="text-xs font-medium px-2.5 py-1 rounded border border-border hover:bg-muted"
                    >
                      Review
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                <span>Recent AI Analyses</span>
              </h2>
              <Link
                href="/prioritize"
                className="text-xs font-medium text-primary hover:underline"
              >
                New Evaluation
              </Link>
            </div>
            {analyses.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Run a Job Prioritizer evaluation or Cover Letter draft to log verified analysis artifacts here.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {analyses.slice(0, 4).map((an) => (
                  <li
                    key={an.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-foreground truncate">
                        {an.title}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {an.analysisType.replace('_', ' ')} ·{' '}
                        {an.isDemo ? 'Deterministic Engine' : `Live (${an.provider})`}
                      </div>
                    </div>
                    {an.prioritization && (
                      <span className="shrink-0 text-xs font-semibold px-2.5 py-0.5 rounded border border-border bg-muted text-foreground">
                        {an.prioritization.recommendation}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Workspace Modules */}
      <section aria-label="Career intelligence tools">
        <h2 className="text-lg font-semibold text-foreground mb-4">
          Workspace Tools
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            prefetch={false}
            href="/profile"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <UserCheck className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                CV & RAG Intelligence
              </h3>
              <p className="text-sm text-muted-foreground">
                Parse PDF/DOCX resumes, review extracted facts, manage versions, and retrieve cited evidence.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Manage CV →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/prioritize"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <Target className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                Job Prioritizer
              </h3>
              <p className="text-sm text-muted-foreground">
                Decide Apply, Maybe, or Skip using mandatory vs preferred requirement evidence states.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Evaluate Posting →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/applications"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <Briefcase className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                Job Application Tracker
              </h3>
              <p className="text-sm text-muted-foreground">
                Track statuses, deadlines, interviews, follow-up reminders, saved descriptions, and safe JSON exports.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Open Tracker →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/cover-letter"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <FileText className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                Cover Letter Generator
              </h3>
              <p className="text-sm text-muted-foreground">
                Draft tone-controlled cover letters grounded strictly in verified profile & CV evidence.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Draft Letter →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/interview"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <Mic className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                Interview Simulator
              </h3>
              <p className="text-sm text-muted-foreground">
                Practice role-specific technical and behavioral questions with 4-axis rubric feedback.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Start Session →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/linkedin"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <BadgeCheck className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                LinkedIn Optimizer
              </h3>
              <p className="text-sm text-muted-foreground">
                Refine user-provided headlines, summaries, and experience bullets while preserving facts.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Optimize Profile →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/career"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <Compass className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                Career Development
              </h3>
              <p className="text-sm text-muted-foreground">
                Inspect verified skill gaps, compare engineering role tracks, and track roadmap milestones.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              View Roadmap →
            </span>
          </Link>

          <Link
            prefetch={false}
            href="/analysis"
            className="group flex flex-col justify-between p-5 bg-card border border-border rounded-xl hover:border-primary transition-colors"
          >
            <div>
              <MessageSquare className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
              <h3 className="text-base font-semibold text-foreground mb-1">
                Career Analysis Chat
              </h3>
              <p className="text-sm text-muted-foreground">
                Stream interactive career guidance and run structured job-posting inspections in real time.
              </p>
            </div>
            <span className="mt-4 text-xs font-semibold text-primary">
              Open Chat →
            </span>
          </Link>
        </div>
      </section>
    </div>
  );
}
