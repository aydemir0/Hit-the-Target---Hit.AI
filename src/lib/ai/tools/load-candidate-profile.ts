import { z } from 'zod';
import { tool } from 'ai';
import { promises as fs } from 'fs';
import path from 'path';
import type { CandidateProfileInput } from '../decision-engine';

/**
 * Loads the static demo/test candidate profile fixture (`data/candidate-profile.json`),
 * or returns an injected immutable profile override without mutating files on disk.
 */
export interface LoadedCandidateProfile extends CandidateProfileInput {
  skills: string[];
  projects: NonNullable<CandidateProfileInput['projects']>;
}

export async function execute(options?: {
  overrideProfile?: CandidateProfileInput;
}): Promise<LoadedCandidateProfile> {
  if (options?.overrideProfile) {
    const cloned = structuredClone(options.overrideProfile);
    return {
      ...cloned,
      skills: cloned.skills ?? [],
      projects: cloned.projects ?? [],
    };
  }

  const filePath = path.join(process.cwd(), 'data', 'candidate-profile.json');
  const fileContents = await fs.readFile(filePath, 'utf-8');
  const parsed = JSON.parse(fileContents) as CandidateProfileInput;
  return {
    ...parsed,
    skills: parsed.skills ?? [],
    projects: parsed.projects ?? [],
    isDemoFixture: true,
  };
}

export const loadCandidateProfileTool = tool({
  description:
    'Loads the candidate profile data from the server (or demo fixture when unauthenticated). Requires no arguments.',
  inputSchema: z.object({}),
  execute: async () => execute(),
});
