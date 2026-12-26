'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import {
  checkDistributedRateLimit,
  withConcurrencyGuard,
} from '@/lib/ai/ai-request-guard';
import {
  candidateProfileInputSchema,
  ragChunksSchema,
} from '@/lib/ai/candidate-input-schema';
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

const coverLetterInputSchema = z.object({
  companyName: z.string().trim().min(1, 'Company name is required').max(140),
  jobTitle: z.string().trim().min(1, 'Job title is required').max(140),
  jobDescription: z
    .string()
    .trim()
    .min(15, 'Job description must be at least 15 characters')
    .max(20000),
  tone: z.enum(['professional', 'confident', 'concise']),
  length: z.enum(['short', 'standard', 'detailed']),
  candidate: candidateProfileInputSchema.optional(),
  ragChunks: ragChunksSchema.optional(),
  allowAiProcessing: z.boolean().optional(),
});

export async function createCoverLetterAction(input: {
  companyName: string;
  jobTitle: string;
  jobDescription: string;
  tone: CoverLetterTone;
  length: CoverLetterLength;
  candidate?: CandidateProfileInput;
  ragChunks?: CandidateResumeChunk[];
  allowAiProcessing?: boolean;
}): Promise<CoverLetterResult> {
  const parsed = coverLetterInputSchema.parse(input);
  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'cover-letter', 15);
  if (!rl.allowed) {
    throw new Error('Rate limit exceeded. Please wait a moment and try again.');
  }

  return withConcurrencyGuard(clientId, async () => {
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
}

const interviewStartSchema = z.object({
  targetRole: z.string().trim().min(2, 'Target role is required').max(140),
  jobDescription: z.string().max(20000).default(''),
  count: z.number().int().min(2).max(8).default(4),
  candidate: candidateProfileInputSchema.optional(),
  allowAiProcessing: z.boolean().optional(),
});

export async function startInterviewSessionAction(input: {
  targetRole: string;
  jobDescription?: string;
  count?: number;
  candidate?: CandidateProfileInput;
  allowAiProcessing?: boolean;
}): Promise<{
  questions: InterviewQuestionItem[];
  isDemo: boolean;
  provider: string;
}> {
  const parsed = interviewStartSchema.parse(input);
  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'interview-start', 15);
  if (!rl.allowed) {
    throw new Error('Rate limit exceeded. Please wait a moment and try again.');
  }

  return withConcurrencyGuard(clientId, async () => {
    const candidate = await resolveCandidate(parsed.candidate);
    return generateInterviewQuestionSet({
      targetRole: parsed.targetRole,
      jobDescription: parsed.jobDescription,
      count: parsed.count,
      candidate,
      allowAiProcessing: parsed.allowAiProcessing === true,
    });
  });
}

const interviewEvalSchema = z.object({
  question: z.string().trim().min(5).max(2000),
  category: z.enum(['technical', 'behavioral']),
  focusSkill: z.string().trim().min(1).max(120),
  candidateAnswer: z
    .string()
    .trim()
    .min(5, 'Please write your answer first')
    .max(8000),
  targetRole: z.string().trim().min(2).max(140),
  allowAiProcessing: z.boolean().optional(),
});

export async function evaluateInterviewAnswerAction(input: {
  question: string;
  category: 'technical' | 'behavioral';
  focusSkill: string;
  candidateAnswer: string;
  targetRole: string;
  allowAiProcessing?: boolean;
}): Promise<InterviewAnswerEvaluation> {
  const parsed = interviewEvalSchema.parse(input);
  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'interview-eval', 20);
  if (!rl.allowed) {
    throw new Error('Rate limit exceeded. Please wait a moment and try again.');
  }

  return withConcurrencyGuard(clientId, async () =>
    evaluateCandidateInterviewAnswer({
      question: parsed.question,
      category: parsed.category,
      focusSkill: parsed.focusSkill,
      candidateAnswer: parsed.candidateAnswer,
      targetRole: parsed.targetRole,
      allowAiProcessing: parsed.allowAiProcessing === true,
    })
  );
}

const linkedInInputSchema = z.object({
  targetRole: z.string().trim().min(2, 'Target role is required').max(140),
  headline: z.string().max(400).default(''),
  summary: z.string().max(4000).default(''),
  experienceText: z.string().max(10000).default(''),
  skillsText: z.string().max(3000).default(''),
  projectsText: z.string().max(6000).default(''),
  candidate: candidateProfileInputSchema.optional(),
  allowAiProcessing: z.boolean().optional(),
});

export async function analyzeLinkedInAction(input: {
  targetRole: string;
  headline: string;
  summary: string;
  experienceText: string;
  skillsText: string;
  projectsText: string;
  candidate?: CandidateProfileInput;
  allowAiProcessing?: boolean;
}): Promise<LinkedInOptimizationResult> {
  const parsed = linkedInInputSchema.parse(input);
  if (
    !parsed.headline.trim() &&
    !parsed.summary.trim() &&
    !parsed.experienceText.trim() &&
    !parsed.skillsText.trim()
  ) {
    throw new Error(
      'Please paste at least your LinkedIn headline, summary, or experience content.'
    );
  }

  const clientId = await resolveClientIdentity();
  const rl = await checkDistributedRateLimit(clientId, 'linkedin-audit', 15);
  if (!rl.allowed) {
    throw new Error('Rate limit exceeded. Please wait a moment and try again.');
  }

  return withConcurrencyGuard(clientId, async () => {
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
}
