import { z } from 'zod';

export const MAX_RAG_CHUNKS = 12;
export const MAX_RAG_CHUNK_CONTENT_CHARS = 4000;
export const MAX_RAG_CHUNKS_TOTAL_CHARS = 16000;
export const MAX_CANDIDATE_PROFILE_TOTAL_CHARS = 32000;

export const candidateResumeChunkSchema = z.object({
  id: z.string().trim().min(1).max(128),
  source: z.string().max(300).optional(),
  content: z.string().min(1).max(MAX_RAG_CHUNK_CONTENT_CHARS),
  similarity: z.number().min(-1).max(1).optional(),
});

export const ragChunksSchema = z
  .array(candidateResumeChunkSchema)
  .max(MAX_RAG_CHUNKS, `At most ${MAX_RAG_CHUNKS} resume chunks are allowed.`)
  .refine(
    (chunks) =>
      chunks.reduce(
        (sum, chunk) => sum + chunk.content.length + (chunk.source?.length ?? 0),
        0
      ) <= MAX_RAG_CHUNKS_TOTAL_CHARS,
    {
      message: `Total resume chunk size exceeds maximum of ${MAX_RAG_CHUNKS_TOTAL_CHARS} characters.`,
    }
  );

const candidateExperienceSchema = z.object({
  company: z.string().max(160).optional(),
  role: z.string().max(160).optional(),
  duration: z.string().max(100).optional(),
  description: z.string().max(2000).optional(),
});

const candidateProjectSchema = z.object({
  name: z.string().max(160).optional(),
  evidence: z.string().max(2000).optional(),
  description: z.string().max(2000).optional(),
  technologies: z.array(z.string().max(100)).max(30).optional(),
});

const candidateEducationSchema = z.object({
  institution: z.string().max(200).optional(),
  degree: z.string().max(200).optional(),
  year: z.string().max(40).optional(),
});

export const candidateProfileInputSchema = z
  .object({
    fullName: z.string().max(160).optional(),
    targetRole: z.string().max(160).optional(),
    summary: z.string().max(4000).optional(),
    experienceLevel: z.string().max(64).optional(),
    yearsOfExperience: z.number().min(0).max(60).optional(),
    skills: z.array(z.string().max(100)).max(60).optional(),
    excludedSkills: z.array(z.string().max(100)).max(40).optional(),
    constraints: z.array(z.string().max(300)).max(20).optional(),
    workModePreference: z
      .enum(['remote-only', 'hybrid', 'onsite', 'flexible'])
      .optional(),
    experiences: z.array(candidateExperienceSchema).max(20).optional(),
    projects: z.array(candidateProjectSchema).max(20).optional(),
    education: z.array(candidateEducationSchema).max(10).optional(),
    resumeChunks: ragChunksSchema.optional(),
    isDemoFixture: z.boolean().optional(),
  })
  .refine(
    (profile) => JSON.stringify(profile).length <= MAX_CANDIDATE_PROFILE_TOTAL_CHARS,
    {
      message: `Candidate profile exceeds maximum total size of ${MAX_CANDIDATE_PROFILE_TOTAL_CHARS} characters.`,
    }
  );
