'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import {
  mapUnexpectedActionError,
  type ActionResult,
} from '@/lib/actions/action-result';
import type {
  CandidateProfileInput,
  CandidateResumeChunk,
} from '@/lib/ai/decision-engine';
import type { PrioritizationResult } from '@/lib/ai/prioritize-schema';
import {
  checkDistributedRateLimit,
  withConcurrencyGuard,
} from '@/lib/ai/ai-request-guard';
import {
  candidateProfileInputSchema,
  formatCandidateProfileValidationError,
  ragChunksSchema,
} from '@/lib/ai/candidate-input-schema';
import { runPrioritizeJobPosting } from '@/lib/ai/prioritize-service';

export interface PrioritizeOptions {
  candidateOverride?: CandidateProfileInput;
  ragChunks?: CandidateResumeChunk[];
  allowAiProcessing?: boolean;
}

const prioritizeOptionsSchema = z
  .object({
    candidateOverride: candidateProfileInputSchema.optional(),
    ragChunks: ragChunksSchema.optional(),
    allowAiProcessing: z.boolean().optional(),
  })
  .optional();

function formatPrioritizeOptionsValidationError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'Invalid request options. Please review your profile and CV evidence.';
  }
  if (issue.path[0] === 'candidateOverride') {
    const nested = new z.ZodError(
      error.issues
        .filter((i) => i.path[0] === 'candidateOverride')
        .map((i) => ({ ...i, path: i.path.slice(1) }))
    );
    return formatCandidateProfileValidationError(nested);
  }
  if (issue.path[0] === 'ragChunks') {
    return 'Retrieved CV evidence exceeds allowed size limits.';
  }
  return issue.message || 'Invalid request options.';
}

async function resolveActionClientIdentity(): Promise<string> {
  try {
    const hdrs = await headers();
    const xff = hdrs.get('x-forwarded-for');
    if (xff) {
      const first = xff.split(',')[0]?.trim();
      if (first && first.length <= 64) return first;
    }
    const realIp = hdrs.get('x-real-ip')?.trim();
    if (realIp && realIp.length <= 64) return realIp;
  } catch {
    // Called outside Next.js HTTP request scope (e.g., unit tests)
  }
  return 'local-action-client';
}

export async function prioritizeJobPosting(
  jobDescription: string,
  options?: PrioritizeOptions
): Promise<ActionResult<PrioritizationResult>> {
  if (!jobDescription || jobDescription.trim().length === 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Job description is required.',
    };
  }

  if (jobDescription.length > 20000) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Job description exceeds maximum length of 20,000 characters.',
    };
  }

  const parsedOptionsResult = prioritizeOptionsSchema.safeParse(options);
  if (!parsedOptionsResult.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: formatPrioritizeOptionsValidationError(parsedOptionsResult.error),
    };
  }
  const parsedOptions = parsedOptionsResult.data;

  const clientIdentity = await resolveActionClientIdentity();
  const rl = await checkDistributedRateLimit(clientIdentity, 'prioritize', 15);
  if (!rl.allowed) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      message:
        'Rate limit exceeded. Please wait a moment before analyzing another job posting.',
    };
  }

  try {
    const data = await withConcurrencyGuard(clientIdentity, () =>
      runPrioritizeJobPosting(jobDescription, {
        candidateOverride: parsedOptions?.candidateOverride,
        ragChunks: parsedOptions?.ragChunks,
        allowAiProcessing: parsedOptions?.allowAiProcessing === true,
      })
    );
    return { ok: true, data };
  } catch (err) {
    return mapUnexpectedActionError(err);
  }
}
