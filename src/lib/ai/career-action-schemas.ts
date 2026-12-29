import { z } from 'zod';
import {
  CANDIDATE_PROFILE_LIMITS,
  candidateProfileInputSchema,
  formatCandidateProfileValidationError,
  ragChunksSchema,
} from '@/lib/ai/candidate-input-schema';

export const CAREER_ACTION_LIMITS = {
  targetRole: CANDIDATE_PROFILE_LIMITS.targetRole,
  coverLetterCompanyName: 140,
  coverLetterJobTitle: 140,
  jobDescription: 20000,
  interviewQuestion: 2000,
  interviewFocusSkill: 120,
  interviewAnswerMin: 5,
  interviewAnswerMax: 8000,
  linkedInHeadline: 400,
  linkedInSummary: CANDIDATE_PROFILE_LIMITS.summary,
  linkedInExperience: 10000,
  linkedInSkills: 3000,
  linkedInProjects: 6000,
} as const;

export const coverLetterInputSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, 'Company Name is required.')
    .max(CAREER_ACTION_LIMITS.coverLetterCompanyName),
  jobTitle: z
    .string()
    .trim()
    .min(1, 'Target Job Title is required.')
    .max(CAREER_ACTION_LIMITS.coverLetterJobTitle),
  jobDescription: z
    .string()
    .trim()
    .min(15, 'Job Description must be at least 15 characters.')
    .max(CAREER_ACTION_LIMITS.jobDescription),
  tone: z.enum(['professional', 'confident', 'concise']),
  length: z.enum(['short', 'standard', 'detailed']),
  candidate: candidateProfileInputSchema.optional(),
  ragChunks: ragChunksSchema.optional(),
  allowAiProcessing: z.boolean().optional(),
});

export const interviewStartSchema = z.object({
  targetRole: z
    .string()
    .trim()
    .min(2, 'Target Role is required (at least 2 characters).')
    .max(CAREER_ACTION_LIMITS.targetRole),
  jobDescription: z
    .string()
    .max(CAREER_ACTION_LIMITS.jobDescription)
    .default(''),
  count: z.number().int().min(2).max(8).default(4),
  candidate: candidateProfileInputSchema.optional(),
  allowAiProcessing: z.boolean().optional(),
});

export const interviewEvalSchema = z.object({
  question: z
    .string()
    .trim()
    .min(5)
    .max(CAREER_ACTION_LIMITS.interviewQuestion),
  category: z.enum(['technical', 'behavioral']),
  focusSkill: z
    .string()
    .trim()
    .min(1)
    .max(CAREER_ACTION_LIMITS.interviewFocusSkill),
  candidateAnswer: z
    .string()
    .trim()
    .min(
      CAREER_ACTION_LIMITS.interviewAnswerMin,
      'Write your response (at least 5 characters) before requesting feedback.'
    )
    .max(CAREER_ACTION_LIMITS.interviewAnswerMax),
  targetRole: z
    .string()
    .trim()
    .min(2, 'Target Role is required (at least 2 characters).')
    .max(CAREER_ACTION_LIMITS.targetRole),
  allowAiProcessing: z.boolean().optional(),
});

export const linkedInInputSchema = z.object({
  targetRole: z
    .string()
    .trim()
    .min(2, 'Target Role is required (at least 2 characters).')
    .max(CAREER_ACTION_LIMITS.targetRole),
  headline: z.string().max(CAREER_ACTION_LIMITS.linkedInHeadline).default(''),
  summary: z.string().max(CAREER_ACTION_LIMITS.linkedInSummary).default(''),
  experienceText: z
    .string()
    .max(CAREER_ACTION_LIMITS.linkedInExperience)
    .default(''),
  skillsText: z.string().max(CAREER_ACTION_LIMITS.linkedInSkills).default(''),
  projectsText: z
    .string()
    .max(CAREER_ACTION_LIMITS.linkedInProjects)
    .default(''),
  candidate: candidateProfileInputSchema.optional(),
  allowAiProcessing: z.boolean().optional(),
});

export type CareerValidationContext =
  | 'cover-letter'
  | 'interview-start'
  | 'interview-eval'
  | 'linkedin';

function describeCareerFieldIssue(
  context: CareerValidationContext,
  issue: z.ZodIssue
): string {
  const root = issue.path[0];

  if (root === 'candidate') {
    const subError = new z.ZodError([
      {
        ...issue,
        path: issue.path.slice(1),
      },
    ]);
    return formatCandidateProfileValidationError(subError);
  }

  if (root === 'ragChunks') {
    return 'Retrieved resume evidence chunks exceed the allowed size limit.';
  }

  if (root === 'targetRole') {
    if (issue.code === 'too_small') {
      return 'Target Role is required (at least 2 characters).';
    }
    return `Target Role exceeds the maximum length of ${CAREER_ACTION_LIMITS.targetRole} characters.`;
  }

  if (root === 'companyName') {
    if (issue.code === 'too_small') return 'Company Name is required.';
    return `Company Name exceeds the maximum length of ${CAREER_ACTION_LIMITS.coverLetterCompanyName} characters.`;
  }

  if (root === 'jobTitle') {
    if (issue.code === 'too_small') return 'Target Job Title is required.';
    return `Target Job Title exceeds the maximum length of ${CAREER_ACTION_LIMITS.coverLetterJobTitle} characters.`;
  }

  if (root === 'jobDescription') {
    const label =
      context === 'interview-start' ? 'Job Posting Context' : 'Job Description';
    if (issue.code === 'too_small') {
      return `${label} must be at least 15 characters.`;
    }
    return `${label} exceeds the maximum length of ${CAREER_ACTION_LIMITS.jobDescription.toLocaleString('en-US')} characters.`;
  }

  if (root === 'candidateAnswer') {
    if (issue.code === 'too_small') {
      return 'Write your response (at least 5 characters) before requesting feedback.';
    }
    return `Your Answer exceeds the maximum length of ${CAREER_ACTION_LIMITS.interviewAnswerMax.toLocaleString('en-US')} characters.`;
  }

  if (root === 'question') {
    return `Interview Question exceeds the maximum length of ${CAREER_ACTION_LIMITS.interviewQuestion.toLocaleString('en-US')} characters.`;
  }

  if (root === 'focusSkill') {
    return `Focus Skill exceeds the maximum length of ${CAREER_ACTION_LIMITS.interviewFocusSkill} characters.`;
  }

  if (root === 'count') {
    return 'Number of Questions must be between 2 and 8.';
  }

  if (root === 'headline') {
    return `Current Headline exceeds the maximum length of ${CAREER_ACTION_LIMITS.linkedInHeadline} characters.`;
  }

  if (root === 'summary') {
    return `About / Summary Section exceeds the maximum length of ${CAREER_ACTION_LIMITS.linkedInSummary.toLocaleString('en-US')} characters.`;
  }

  if (root === 'experienceText') {
    return `Experience Bullets exceeds the maximum length of ${CAREER_ACTION_LIMITS.linkedInExperience.toLocaleString('en-US')} characters.`;
  }

  if (root === 'skillsText') {
    return `Skills & Featured Projects (skills) exceeds the maximum length of ${CAREER_ACTION_LIMITS.linkedInSkills.toLocaleString('en-US')} characters.`;
  }

  if (root === 'projectsText') {
    return `Skills & Featured Projects (projects) exceeds the maximum length of ${CAREER_ACTION_LIMITS.linkedInProjects.toLocaleString('en-US')} characters.`;
  }

  return 'One or more fields exceed the allowed input limits.';
}

export function formatCareerActionValidationError(
  context: CareerValidationContext,
  error: z.ZodError
): string {
  const seen = new Set<string>();
  for (const issue of error.issues) {
    seen.add(describeCareerFieldIssue(context, issue));
  }
  const messages = Array.from(seen);
  return (
    messages.join(' ') || 'One or more fields exceed the allowed input limits.'
  );
}

/**
 * Truncates single-line or multiline text cleanly on a newline/comma/word boundary
 * without collapsing deliberate line breaks.
 */
export function fitTextToLimitPreservingLines(
  text: string,
  maxLength: number
): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  if (maxLength <= 1) return trimmed.slice(0, Math.max(0, maxLength));

  const slice = trimmed.slice(0, maxLength - 1);
  const lastNewline = slice.lastIndexOf('\n');
  const lastSpace = slice.lastIndexOf(' ');
  const splitIdx =
    lastNewline >= Math.floor(maxLength * 0.6)
      ? lastNewline
      : lastSpace >= Math.floor(maxLength * 0.5)
        ? lastSpace
        : slice.length;

  return `${slice.slice(0, splitIdx).replace(/[,;:\-—–\s]+$/, '')}…`;
}
