'use server';

import { headers } from 'next/headers';
import {
  mapUnexpectedActionError,
  type ActionResult,
} from '@/lib/actions/action-result';
import {
  checkDistributedRateLimit,
  withConcurrencyGuard,
} from '@/lib/ai/ai-request-guard';
import {
  coverLetterInputSchema,
  formatCareerActionValidationError,
  interviewEvalSchema,
  interviewStartSchema,
  linkedInInputSchema,
} from '@/lib/ai/career-action-schemas';
import type {
  CandidateProfileInput,
  CandidateResumeChunk,
} from '@/lib/ai/decision-engine';
import { execute as loadDefaultProfile } from '@/lib/ai/tools/load-candidate-profile';
import {
  CoverLetterLength,
  CoverLetterResult,
  CoverLetterTone,
  InterviewAnswerEvaluation,
  InterviewQuestionItem,
  LinkedInOptimizationResult,
  evaluateCandidateInterviewAnswer,
  generateInterviewQuestionSet,
  generateTailoredCoverLetter,
  optimizeLinkedInProfileContent,
} from '@/lib/features/career-features';

async function resolveClientIdentity(): Promise<string> {
  try {
    const h = await headers();
    const xff = h.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (xff && xff.length <= 64) return xff;
    const real = h.get('x-real-ip')?.trim();
    if (real && real.length <= 64) return real;
  } catch {
    // Outside request context (tests)
  }
  return 'local-feature-client';
}

async function resolveCandidate(
  override?: CandidateProfileInput
): Promise<CandidateProfileInput> {
  if (override) return override;
  return loadDefaultProfile();
}

export async function createCoverLetterAction(input: {
  companyName: string;
  jobTitle: string;
  jobDescription: string;
  tone: CoverLetterTone;
  length: CoverLetterLength;
  candidate?: CandidateProfileInput;
  ragChunks?: CandidateResumeChunk[];
  allowAiProcessing?: boolean;
}): Promise<ActionResult<CoverLetterResult>> {
  const validation = coverLetterInputSchema.safeParse(input);
  if (!validation.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: formatCareerActionValidationError(
        'cover-letter',
        validation.error
      ),
    };
  }
  const parsed = validation.data;
  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'cover-letter', 15);
  if (!rl.allowed) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Please wait a moment and try again.',
    };
  }

  try {
    const data = await withConcurrencyGuard(clientId, async () => {
      const candidate = await resolveCandidate(parsed.candidate);
      return generateTailoredCoverLetter({
        companyName: parsed.companyName,
        jobTitle: parsed.jobTitle,
        jobDescription: parsed.jobDescription,
        tone: parsed.tone,
        length: parsed.length,
        candidate,
        ragChunks: parsed.ragChunks,
        allowAiProcessing: parsed.allowAiProcessing === true,
      });
    });
    return { ok: true, data };
  } catch (err) {
    return mapUnexpectedActionError(err);
  }
}

export async function startInterviewSessionAction(input: {
  targetRole: string;
  jobDescription?: string;
  count?: number;
  candidate?: CandidateProfileInput;
  allowAiProcessing?: boolean;
}): Promise<
  ActionResult<{
    questions: InterviewQuestionItem[];
    isDemo: boolean;
    provider: string;
  }>
> {
  const validation = interviewStartSchema.safeParse(input);
  if (!validation.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: formatCareerActionValidationError(
        'interview-start',
        validation.error
      ),
    };
  }
  const parsed = validation.data;
  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'interview-start', 15);
  if (!rl.allowed) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Please wait a moment and try again.',
    };
  }

  try {
    const data = await withConcurrencyGuard(clientId, async () => {
      const candidate = await resolveCandidate(parsed.candidate);
      return generateInterviewQuestionSet({
        targetRole: parsed.targetRole,
        jobDescription: parsed.jobDescription,
        count: parsed.count,
        candidate,
        allowAiProcessing: parsed.allowAiProcessing === true,
      });
    });
    return { ok: true, data };
  } catch (err) {
    return mapUnexpectedActionError(err);
  }
}

export async function evaluateInterviewAnswerAction(input: {
  question: string;
  category: 'technical' | 'behavioral';
  focusSkill: string;
  candidateAnswer: string;
  targetRole: string;
  allowAiProcessing?: boolean;
}): Promise<ActionResult<InterviewAnswerEvaluation>> {
  const validation = interviewEvalSchema.safeParse(input);
  if (!validation.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: formatCareerActionValidationError(
        'interview-eval',
        validation.error
      ),
    };
  }
  const parsed = validation.data;
  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'interview-eval', 20);
  if (!rl.allowed) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Please wait a moment and try again.',
    };
  }

  try {
    const data = await withConcurrencyGuard(clientId, async () =>
      evaluateCandidateInterviewAnswer({
        question: parsed.question,
        category: parsed.category,
        focusSkill: parsed.focusSkill,
        candidateAnswer: parsed.candidateAnswer,
        targetRole: parsed.targetRole,
        allowAiProcessing: parsed.allowAiProcessing === true,
      })
    );
    return { ok: true, data };
  } catch (err) {
    return mapUnexpectedActionError(err);
  }
}

export async function analyzeLinkedInAction(input: {
  targetRole: string;
  headline: string;
  summary: string;
  experienceText: string;
  skillsText: string;
  projectsText: string;
  candidate?: CandidateProfileInput;
  allowAiProcessing?: boolean;
}): Promise<ActionResult<LinkedInOptimizationResult>> {
  const validation = linkedInInputSchema.safeParse(input);
  if (!validation.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: formatCareerActionValidationError('linkedin', validation.error),
    };
  }
  const parsed = validation.data;
  if (
    !parsed.headline.trim() &&
    !parsed.summary.trim() &&
    !parsed.experienceText.trim() &&
    !parsed.skillsText.trim() &&
    !parsed.projectsText.trim()
  ) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message:
        'Please paste at least your LinkedIn headline, summary, experience, or skills/projects content.',
    };
  }

  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'linkedin-audit', 15);
  if (!rl.allowed) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Please wait a moment and try again.',
    };
  }

  try {
    const data = await withConcurrencyGuard(clientId, async () => {
      const candidate = await resolveCandidate(parsed.candidate);
      return optimizeLinkedInProfileContent({
        targetRole: parsed.targetRole,
        headline: parsed.headline,
        summary: parsed.summary,
        experienceText: parsed.experienceText,
        skillsText: parsed.skillsText,
        projectsText: parsed.projectsText,
        candidate,
        allowAiProcessing: parsed.allowAiProcessing === true,
      });
    });
    return { ok: true, data };
  } catch (err) {
    return mapUnexpectedActionError(err);
  }
}
