'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  evaluateInterviewAnswerAction,
  startInterviewSessionAction,
} from '@/app/actions/career-actions';
import {
  formatCareerActionValidationError,
  interviewEvalSchema,
  interviewStartSchema,
} from '@/lib/ai/career-action-schemas';
import type {
  InterviewAnswerEvaluation,
  InterviewQuestionItem,
} from '@/lib/features/career-features';
import {
  DEMO_FIXTURE_PROFILE,
  useWorkspaceStore,
} from '@/lib/storage/use-workspace-store';

export default function InterviewPage() {
  const {
    account,
    customProfile,
    interviewHistory,
    recordInterviewSession,
  } = useWorkspaceStore();

  const currentProfileKey = JSON.stringify(customProfile ?? null);
  const [roleDraft, setRoleDraft] = useState<{
    accountId: string;
    profileKey: string;
    dirty: boolean;
    value: string;
  } | null>(null);

  const targetRole =
    roleDraft &&
    roleDraft.accountId === account.userId &&
    (roleDraft.dirty || roleDraft.profileKey === currentProfileKey)
      ? roleDraft.value
      : customProfile?.targetRole || '';

  const setTargetRole = (value: string) => {
    setRoleDraft({
      accountId: account.userId,
      profileKey: currentProfileKey,
      dirty: true,
      value,
    });
  };

  const [jobDescription, setJobDescription] = useState('');
  const [questionCount, setQuestionCount] = useState(4);

  const [questions, setQuestions] = useState<InterviewQuestionItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [evaluations, setEvaluations] = useState<
    Record<string, InterviewAnswerEvaluation>
  >({});

  const [isStarting, setIsStarting] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [sessionModeLabel, setSessionModeLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!targetRole.trim()) {
      setError('Target Role is required.');
      return;
    }

    const validationPayload = {
      targetRole: targetRole.trim(),
      jobDescription: jobDescription.trim(),
      count: questionCount,
      candidate: customProfile ?? {},
      allowAiProcessing: account.allowAiProcessing,
    };
    const validation = interviewStartSchema.safeParse(validationPayload);
    if (!validation.success) {
      setError(
        formatCareerActionValidationError('interview-start', validation.error)
      );
      return;
    }

    if (!customProfile) {
      setError(
        'No personal candidate profile saved yet. Please set up your profile on /profile first, or use the separate "Try Sample Interview (Demo Candidate)" button.'
      );
      return;
    }

    setIsStarting(true);
    try {
      const res = await startInterviewSessionAction({
        ...validationPayload,
        candidate: customProfile,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      const data = res.data;
      setQuestions(data.questions);
      setActiveIndex(0);
      setAnswers({});
      setEvaluations({});
      setSessionModeLabel(
        data.isDemo
          ? 'Deterministic Rubric Engine (Demo Mode)'
          : `Live AI (${data.provider})`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to start interview session.'
      );
    } finally {
      setIsStarting(false);
    }
  };

  const handleStartSampleSession = async () => {
    setError(null);
    const sampleRole =
      targetRole.trim() ||
      DEMO_FIXTURE_PROFILE.targetRole ||
      'Junior Full-Stack Software Engineer';

    setIsStarting(true);
    try {
      const res = await startInterviewSessionAction({
        targetRole: sampleRole,
        jobDescription: jobDescription.trim(),
        count: questionCount,
        candidate: DEMO_FIXTURE_PROFILE,
        allowAiProcessing: false,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      if (!targetRole.trim()) {
        setTargetRole(sampleRole);
      }
      setQuestions(res.data.questions);
      setActiveIndex(0);
      setAnswers({});
      setEvaluations({});
      setSessionModeLabel('Sample Session — Demo Candidate (Fixture)');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to start sample interview session.'
      );
    } finally {
      setIsStarting(false);
    }
  };

  const currentQuestion = questions[activeIndex];

  const handleEvaluateCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentQuestion) return;
    setError(null);

    const answerText = (answers[currentQuestion.id] || '').trim();
    if (answerText.length < 5) {
      setError('Write your response (at least 5 characters) before requesting feedback.');
      return;
    }

    const payload = {
      question: currentQuestion.question,
      category: currentQuestion.category,
      focusSkill: currentQuestion.focusArea,
      candidateAnswer: answerText,
      targetRole,
      allowAiProcessing: account.allowAiProcessing,
    };
    const validation = interviewEvalSchema.safeParse(payload);
    if (!validation.success) {
      setError(
        formatCareerActionValidationError('interview-eval', validation.error)
      );
      return;
    }

    setIsEvaluating(true);
    try {
      const res = await evaluateInterviewAnswerAction(payload);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      const evalResult = res.data;

      const nextEvaluations = {
        ...evaluations,
        [currentQuestion.id]: evalResult,
      };
      setEvaluations(nextEvaluations);

      // Log completed session milestone once all questions are evaluated
      const evaluatedValues = Object.values(nextEvaluations);
      if (evaluatedValues.length === questions.length) {
        const avg =
          evaluatedValues.reduce((s, v) => s + v.overallScoreOutOf20, 0) /
          evaluatedValues.length;
        recordInterviewSession({
          targetRole,
          questionCount: questions.length,
          answeredCount: evaluatedValues.length,
          averageScoreOutOf20: Number(avg.toFixed(1)),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate answer.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const currentEval = currentQuestion ? evaluations[currentQuestion.id] : undefined;

  return (
    <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Interview Simulator
        </h1>
        <p className="mt-1 text-muted-foreground">
          Practice role-specific technical and behavioral questions, receive 4-axis rubric evaluations, and drill targeted follow-up prompts.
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
              Save your verified CV or profile before generating personalized interview questions, or preview a sample session below.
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
              disabled={isStarting}
              onClick={handleStartSampleSession}
              className="px-3.5 py-2 rounded-lg border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted disabled:opacity-50"
            >
              Try Sample Interview (Demo Candidate)
            </button>
          </div>
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-destructive/40 bg-destructive/10 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Session Config & History */}
        <aside className="lg:col-span-4 space-y-6">
          <form
            onSubmit={handleStartSession}
            className="bg-card border border-border rounded-xl p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-foreground">
              Configure Mock Interview
            </h2>

            <div>
              <label
                htmlFor="iv-role"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Target Role
              </label>
              <input
                id="iv-role"
                type="text"
                required
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Full-Stack Software Engineer"
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="iv-count"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Number of Questions
              </label>
              <select
                id="iv-count"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              >
                <option value={2}>2 Questions (Quick Drill)</option>
                <option value={4}>4 Questions (Balanced)</option>
                <option value={6}>6 Questions (Full Loop)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="iv-jd"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Job Posting Context (optional)
              </label>
              <textarea
                id="iv-jd"
                rows={4}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste target job requirements to tailor technical focus..."
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              />
            </div>

            <button
              type="submit"
              disabled={isStarting}
              className="w-full px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95 disabled:opacity-50"
            >
              {isStarting ? 'Preparing Questions...' : 'Generate Question Set'}
            </button>
          </form>

          <section className="bg-card border border-border rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Preparation Progress ({interviewHistory.length})
            </h2>
            {interviewHistory.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Complete a question set to track your rubric scores over time.
              </p>
            ) : (
              <ul className="space-y-2">
                {interviewHistory.slice(0, 5).map((item) => (
                  <li
                    key={item.id}
                    className="p-2.5 rounded-lg border border-border bg-muted/40 flex items-center justify-between text-xs"
                  >
                    <div className="truncate pr-2">
                      <div className="font-semibold text-foreground truncate">
                        {item.targetRole}
                      </div>
                      <div className="text-muted-foreground">
                        {item.answeredCount}/{item.questionCount} answered
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-semibold px-2 py-0.5 rounded bg-card border border-border">
                      {item.averageScoreOutOf20}/20
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>

        {/* Active Practice Arena */}
        <section className="lg:col-span-8 bg-card border border-border rounded-xl p-6 space-y-6">
          {!currentQuestion ? (
            <div className="p-12 text-center border border-dashed border-border rounded-xl text-sm text-muted-foreground">
              Configure your target role on the left and click{' '}
              <strong>Generate Question Set</strong> to start practicing.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border">
                <div className="flex flex-wrap gap-1.5">
                  {questions.map((q, idx) => {
                    const done = Boolean(evaluations[q.id]);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setActiveIndex(idx)}
                        className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors ${
                          idx === activeIndex
                            ? 'bg-primary text-primary-foreground border-primary'
                            : done
                              ? 'bg-emerald-500/15 text-foreground border-emerald-500/30'
                              : 'bg-muted text-muted-foreground border-border'
                        }`}
                      >
                        Q{idx + 1} {done ? '✓' : ''}
                      </button>
                    );
                  })}
                </div>
                {sessionModeLabel && (
                  <span className="text-xs text-muted-foreground">
                    {sessionModeLabel}
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase px-2 py-0.5 rounded bg-muted text-foreground border border-border">
                    {currentQuestion.category}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Focus: <strong>{currentQuestion.focusArea}</strong>
                  </span>
                </div>
                <h2 className="text-lg font-semibold text-foreground leading-snug">
                  {currentQuestion.question}
                </h2>
                <div className="text-xs text-muted-foreground">
                  Rubric targets: {currentQuestion.rubricChecklist.join(' · ')}
                </div>
              </div>

              <form onSubmit={handleEvaluateCurrent} className="space-y-3">
                <label
                  htmlFor="iv-candidate-answer"
                  className="block text-sm font-medium text-foreground"
                >
                  Your Answer
                </label>
                <textarea
                  id="iv-candidate-answer"
                  rows={6}
                  value={answers[currentQuestion.id] || ''}
                  onChange={(e) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [currentQuestion.id]: e.target.value,
                    }))
                  }
                  placeholder="Structure your answer using concrete engineering actions, trade-offs, and verified outcomes..."
                  className="w-full p-3.5 rounded-lg border border-input bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <div className="flex items-center justify-between">
                  <button
                    type="submit"
                    disabled={isEvaluating}
                    className="px-5 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95 disabled:opacity-50"
                  >
                    {isEvaluating ? 'Evaluating...' : 'Evaluate Answer'}
                  </button>

                  {activeIndex + 1 < questions.length && (
                    <button
                      type="button"
                      onClick={() => setActiveIndex((i) => i + 1)}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Next Question →
                    </button>
                  )}
                </div>
              </form>

              {currentEval && (
                <div className="rounded-xl border border-border bg-muted/30 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-foreground">
                      Rubric Feedback
                    </h3>
                    <span className="font-mono text-sm font-bold px-3 py-1 rounded-lg bg-card border border-border">
                      Score: {currentEval.overallScoreOutOf20} / 20
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-lg bg-card border border-border">
                      <div className="text-muted-foreground">Relevance</div>
                      <div className="font-bold text-sm">
                        {currentEval.rubricScores.relevance}/5
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-card border border-border">
                      <div className="text-muted-foreground">Depth</div>
                      <div className="font-bold text-sm">
                        {currentEval.rubricScores.technicalOrBehavioralDepth}/5
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-card border border-border">
                      <div className="text-muted-foreground">Evidence</div>
                      <div className="font-bold text-sm">
                        {currentEval.rubricScores.concreteEvidence}/5
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-card border border-border">
                      <div className="text-muted-foreground">Clarity</div>
                      <div className="font-bold text-sm">
                        {currentEval.rubricScores.clarityAndStructure}/5
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <h4 className="font-semibold text-foreground mb-1">
                        Strengths
                      </h4>
                      <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                        {currentEval.strengths.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="font-semibold text-foreground mb-1">
                        Weaknesses & How to Improve
                      </h4>
                      <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                        {currentEval.weaknessesAndImprovements.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-border">
                    <div className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
                      Targeted Follow-Up Question
                    </div>
                    <p className="text-sm text-foreground">
                      {currentEval.followUpQuestion}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
