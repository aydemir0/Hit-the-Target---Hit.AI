'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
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
): Promise<PrioritizationResult> {
  if (!jobDescription || jobDescription.trim().length === 0) {
    throw new Error('Job description is required.');
  }

  if (jobDescription.length > 20000) {
    throw new Error('Job description exceeds maximum length of 20,000 characters.');
  }

  const parsedOptions = prioritizeOptionsSchema.parse(options);

  const clientIdentity = await resolveActionClientIdentity();
  const rl = await checkDistributedRateLimit(clientIdentity, 'prioritize', 15);
  if (!rl.allowed) {
    throw new Error(
      'Rate limit exceeded. Please wait a moment before analyzing another job posting.'
    );
  }

  return withConcurrencyGuard(clientIdentity, () =>
    runPrioritizeJobPosting(jobDescription, {
      candidateOverride: parsedOptions?.candidateOverride,
      ragChunks: parsedOptions?.ragChunks,
      allowAiProcessing: parsedOptions?.allowAiProcessing === true,
    })
  );
}
