import { z } from 'zod';
import type { CandidateProfileInput } from '@/lib/ai/decision-engine';

export const MAX_RAG_CHUNKS = 12;
export const MAX_RAG_CHUNK_CONTENT_CHARS = 4000;
export const MAX_RAG_CHUNKS_TOTAL_CHARS = 16000;
export const MAX_CANDIDATE_PROFILE_TOTAL_CHARS = 32000;

export const CANDIDATE_PROFILE_LIMITS = {
  fullName: 160,
  targetRole: 160,
  summary: 4000,
  experienceLevel: 64,
  yearsOfExperienceMin: 0,
  yearsOfExperienceMax: 60,
  skillItem: 100,
  skillsMaxItems: 60,
  excludedSkillsMaxItems: 40,
  constraintItem: 300,
  constraintsMaxItems: 20,
  experienceCompany: 160,
  experienceRole: 160,
  experienceDuration: 100,
  experienceDescription: 2000,
  experiencesMaxItems: 20,
  projectName: 160,
  projectEvidence: 2000,
  projectDescription: 2000,
  projectTechnologyItem: 100,
  projectTechnologiesMaxItems: 30,
  projectsMaxItems: 20,
  educationInstitution: 200,
  educationDegree: 200,
  educationYear: 40,
  educationMaxItems: 10,
} as const;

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
  company: z.string().max(CANDIDATE_PROFILE_LIMITS.experienceCompany).optional(),
  role: z.string().max(CANDIDATE_PROFILE_LIMITS.experienceRole).optional(),
  duration: z.string().max(CANDIDATE_PROFILE_LIMITS.experienceDuration).optional(),
  description: z.string().max(CANDIDATE_PROFILE_LIMITS.experienceDescription).optional(),
});

const candidateProjectSchema = z.object({
  name: z.string().max(CANDIDATE_PROFILE_LIMITS.projectName).optional(),
  evidence: z.string().max(CANDIDATE_PROFILE_LIMITS.projectEvidence).optional(),
  description: z.string().max(CANDIDATE_PROFILE_LIMITS.projectDescription).optional(),
  technologies: z
    .array(z.string().max(CANDIDATE_PROFILE_LIMITS.projectTechnologyItem))
    .max(CANDIDATE_PROFILE_LIMITS.projectTechnologiesMaxItems)
    .optional(),
});

const candidateEducationSchema = z.object({
  institution: z.string().max(CANDIDATE_PROFILE_LIMITS.educationInstitution).optional(),
  degree: z.string().max(CANDIDATE_PROFILE_LIMITS.educationDegree).optional(),
  year: z.string().max(CANDIDATE_PROFILE_LIMITS.educationYear).optional(),
});

export const candidateProfileInputSchema = z
  .object({
    fullName: z.string().max(CANDIDATE_PROFILE_LIMITS.fullName).optional(),
    targetRole: z.string().max(CANDIDATE_PROFILE_LIMITS.targetRole).optional(),
    summary: z.string().max(CANDIDATE_PROFILE_LIMITS.summary).optional(),
    experienceLevel: z.string().max(CANDIDATE_PROFILE_LIMITS.experienceLevel).optional(),
    yearsOfExperience: z
      .number()
      .min(CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMin)
      .max(CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMax)
      .optional(),
    skills: z
      .array(z.string().max(CANDIDATE_PROFILE_LIMITS.skillItem))
      .max(CANDIDATE_PROFILE_LIMITS.skillsMaxItems)
      .optional(),
    excludedSkills: z
      .array(z.string().max(CANDIDATE_PROFILE_LIMITS.skillItem))
      .max(CANDIDATE_PROFILE_LIMITS.excludedSkillsMaxItems)
      .optional(),
    constraints: z
      .array(z.string().max(CANDIDATE_PROFILE_LIMITS.constraintItem))
      .max(CANDIDATE_PROFILE_LIMITS.constraintsMaxItems)
      .optional(),
    workModePreference: z
      .enum(['remote-only', 'hybrid', 'onsite', 'flexible'])
      .optional(),
    experiences: z
      .array(candidateExperienceSchema)
      .max(CANDIDATE_PROFILE_LIMITS.experiencesMaxItems)
      .optional(),
    projects: z
      .array(candidateProjectSchema)
      .max(CANDIDATE_PROFILE_LIMITS.projectsMaxItems)
      .optional(),
    education: z
      .array(candidateEducationSchema)
      .max(CANDIDATE_PROFILE_LIMITS.educationMaxItems)
      .optional(),
    resumeChunks: ragChunksSchema.optional(),
    isDemoFixture: z.boolean().optional(),
  })
  .refine(
    (profile) => JSON.stringify(profile).length <= MAX_CANDIDATE_PROFILE_TOTAL_CHARS,
    {
      message: `Candidate profile exceeds maximum total size of ${MAX_CANDIDATE_PROFILE_TOTAL_CHARS} characters.`,
    }
  );

export function truncateTextOnWordBoundary(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  if (maxLength <= 1) return clean.slice(0, Math.max(0, maxLength));

  const slice = clean.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const base =
    lastSpace >= Math.floor(maxLength * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${base.replace(/[,;:\-—–\s]+$/, '')}…`;
}

export function deriveShortTitle(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;

  // Prefer a natural title separator (colon, dash, pipe, or sentence break) when it yields a concise title
  const separatorMatch = clean.match(/^(.{8,}?)(?:\s*[:—–|]\s+|\s+-\s+|\.\s+)/);
  if (separatorMatch?.[1] && separatorMatch[1].trim().length <= maxLength) {
    return separatorMatch[1].trim();
  }

  return truncateTextOnWordBoundary(clean, maxLength);
}

function mergePreservedText(
  preservedParts: Array<string | undefined>,
  existingDetail: string | undefined,
  maxLength: number
): string | undefined {
  const existing = existingDetail?.replace(/\s+/g, ' ').trim() || '';
  const additions: string[] = [];

  for (const part of preservedParts) {
    const clean = part?.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    if (existing.includes(clean)) continue;
    if (additions.some((a) => a.includes(clean))) continue;
    additions.push(clean);
  }

  const combined = [...additions, ...(existing ? [existing] : [])].join(' — ');
  if (!combined) return undefined;
  return truncateTextOnWordBoundary(combined, maxLength);
}

/**
 * Normalizes a candidate profile so it satisfies `candidateProfileInputSchema`
 * while preserving full text from oversized title fields in `evidence` or `description`.
 * Valid profiles are returned unchanged.
 */
export function normalizeCandidateProfileForSchema(
  profile: CandidateProfileInput
): CandidateProfileInput {
  if (candidateProfileInputSchema.safeParse(profile).success) {
    return profile;
  }

  const normalized: CandidateProfileInput = {
    ...profile,
    fullName:
      profile.fullName !== undefined
        ? deriveShortTitle(profile.fullName, CANDIDATE_PROFILE_LIMITS.fullName)
        : undefined,
    targetRole:
      profile.targetRole !== undefined
        ? deriveShortTitle(profile.targetRole, CANDIDATE_PROFILE_LIMITS.targetRole)
        : undefined,
    summary:
      profile.summary !== undefined
        ? truncateTextOnWordBoundary(profile.summary, CANDIDATE_PROFILE_LIMITS.summary)
        : undefined,
    experienceLevel:
      profile.experienceLevel !== undefined
        ? truncateTextOnWordBoundary(
            profile.experienceLevel,
            CANDIDATE_PROFILE_LIMITS.experienceLevel
          )
        : undefined,
    yearsOfExperience:
      typeof profile.yearsOfExperience === 'number' &&
      Number.isFinite(profile.yearsOfExperience)
        ? Math.min(
            CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMax,
            Math.max(
              CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMin,
              profile.yearsOfExperience
            )
          )
        : undefined,
    skills: Array.isArray(profile.skills)
      ? profile.skills
          .map((s) => truncateTextOnWordBoundary(String(s), CANDIDATE_PROFILE_LIMITS.skillItem))
          .filter(Boolean)
          .slice(0, CANDIDATE_PROFILE_LIMITS.skillsMaxItems)
      : undefined,
    excludedSkills: Array.isArray(profile.excludedSkills)
      ? profile.excludedSkills
          .map((s) => truncateTextOnWordBoundary(String(s), CANDIDATE_PROFILE_LIMITS.skillItem))
          .filter(Boolean)
          .slice(0, CANDIDATE_PROFILE_LIMITS.excludedSkillsMaxItems)
      : undefined,
    constraints: Array.isArray(profile.constraints)
      ? profile.constraints
          .map((c) =>
            truncateTextOnWordBoundary(String(c), CANDIDATE_PROFILE_LIMITS.constraintItem)
          )
          .filter(Boolean)
          .slice(0, CANDIDATE_PROFILE_LIMITS.constraintsMaxItems)
      : undefined,
    experiences: Array.isArray(profile.experiences)
      ? profile.experiences
          .slice(0, CANDIDATE_PROFILE_LIMITS.experiencesMaxItems)
          .map((exp) => {
            const rawRole = exp.role?.replace(/\s+/g, ' ').trim();
            const rawCompany = exp.company?.replace(/\s+/g, ' ').trim();
            const rawDuration = exp.duration?.replace(/\s+/g, ' ').trim();

            const overflowParts: Array<string | undefined> = [];
            const role =
              rawRole && rawRole.length > CANDIDATE_PROFILE_LIMITS.experienceRole
                ? (overflowParts.push(rawRole),
                  deriveShortTitle(rawRole, CANDIDATE_PROFILE_LIMITS.experienceRole))
                : rawRole;
            const company =
              rawCompany && rawCompany.length > CANDIDATE_PROFILE_LIMITS.experienceCompany
                ? (overflowParts.push(rawCompany),
                  deriveShortTitle(rawCompany, CANDIDATE_PROFILE_LIMITS.experienceCompany))
                : rawCompany;
            const duration =
              rawDuration && rawDuration.length > CANDIDATE_PROFILE_LIMITS.experienceDuration
                ? (overflowParts.push(rawDuration),
                  truncateTextOnWordBoundary(
                    rawDuration,
                    CANDIDATE_PROFILE_LIMITS.experienceDuration
                  ))
                : rawDuration;

            const description = mergePreservedText(
              overflowParts,
              exp.description,
              CANDIDATE_PROFILE_LIMITS.experienceDescription
            );

            return {
              ...exp,
              role: role || undefined,
              company: company || undefined,
              duration: duration || undefined,
              description,
            };
          })
      : undefined,
    projects: Array.isArray(profile.projects)
      ? profile.projects
          .slice(0, CANDIDATE_PROFILE_LIMITS.projectsMaxItems)
          .map((proj) => {
            const rawName = proj.name?.replace(/\s+/g, ' ').trim();
            const isNameLong =
              Boolean(rawName) &&
              (rawName?.length ?? 0) > CANDIDATE_PROFILE_LIMITS.projectName;

            const name = isNameLong
              ? deriveShortTitle(rawName!, CANDIDATE_PROFILE_LIMITS.projectName)
              : rawName;

            const evidence = mergePreservedText(
              isNameLong ? [rawName] : [],
              proj.evidence,
              CANDIDATE_PROFILE_LIMITS.projectEvidence
            );

            const description =
              proj.description !== undefined
                ? truncateTextOnWordBoundary(
                    proj.description,
                    CANDIDATE_PROFILE_LIMITS.projectDescription
                  )
                : undefined;

            const technologies = Array.isArray(proj.technologies)
              ? proj.technologies
                  .map((t) =>
                    truncateTextOnWordBoundary(
                      String(t),
                      CANDIDATE_PROFILE_LIMITS.projectTechnologyItem
                    )
                  )
                  .filter(Boolean)
                  .slice(0, CANDIDATE_PROFILE_LIMITS.projectTechnologiesMaxItems)
              : undefined;

            return {
              ...proj,
              name: name || undefined,
              evidence,
              description,
              technologies,
            };
          })
      : undefined,
    education: Array.isArray(profile.education)
      ? profile.education
          .slice(0, CANDIDATE_PROFILE_LIMITS.educationMaxItems)
          .map((edu) => ({
            ...edu,
            degree: edu.degree
              ? deriveShortTitle(edu.degree, CANDIDATE_PROFILE_LIMITS.educationDegree)
              : undefined,
            institution: edu.institution
              ? deriveShortTitle(
                  edu.institution,
                  CANDIDATE_PROFILE_LIMITS.educationInstitution
                )
              : undefined,
            year: edu.year
              ? truncateTextOnWordBoundary(edu.year, CANDIDATE_PROFILE_LIMITS.educationYear)
              : undefined,
          }))
      : undefined,
  };

  if (Array.isArray(profile.resumeChunks)) {
    const fittedChunks: NonNullable<CandidateProfileInput['resumeChunks']> = [];
    let totalChars = 0;
    for (const chunk of profile.resumeChunks.slice(0, MAX_RAG_CHUNKS)) {
      const id = truncateTextOnWordBoundary(String(chunk.id || 'chunk'), 128) || 'chunk';
      const source = chunk.source
        ? truncateTextOnWordBoundary(String(chunk.source), 300)
        : undefined;
      const remaining = MAX_RAG_CHUNKS_TOTAL_CHARS - totalChars - (source?.length ?? 0);
      if (remaining <= 0) break;
      const content = truncateTextOnWordBoundary(
        String(chunk.content || ''),
        Math.min(MAX_RAG_CHUNK_CONTENT_CHARS, remaining)
      );
      if (!content) continue;
      totalChars += content.length + (source?.length ?? 0);
      fittedChunks.push({
        id,
        source,
        content,
        similarity:
          typeof chunk.similarity === 'number' && Number.isFinite(chunk.similarity)
            ? Math.min(1, Math.max(-1, chunk.similarity))
            : undefined,
      });
    }
    normalized.resumeChunks = fittedChunks;
  }

  // Enforce total serialized profile size cap if still exceeded
  if (JSON.stringify(normalized).length > MAX_CANDIDATE_PROFILE_TOTAL_CHARS) {
    if (normalized.resumeChunks && normalized.resumeChunks.length > 0) {
      normalized.resumeChunks = [];
    }
  }
  const caps = [1200, 800, 400, 200];
  for (const cap of caps) {
    if (JSON.stringify(normalized).length <= MAX_CANDIDATE_PROFILE_TOTAL_CHARS) {
      break;
    }
    if (normalized.summary && normalized.summary.length > cap) {
      normalized.summary = truncateTextOnWordBoundary(normalized.summary, cap);
    }
    if (normalized.experiences) {
      normalized.experiences = normalized.experiences.map((exp) => ({
        ...exp,
        description: exp.description
          ? truncateTextOnWordBoundary(exp.description, cap)
          : undefined,
      }));
    }
    if (normalized.projects) {
      normalized.projects = normalized.projects.map((proj) => ({
        ...proj,
        evidence: proj.evidence
          ? truncateTextOnWordBoundary(proj.evidence, cap)
          : undefined,
        description: proj.description
          ? truncateTextOnWordBoundary(proj.description, cap)
          : undefined,
      }));
    }
  }

  while (
    JSON.stringify(normalized).length > MAX_CANDIDATE_PROFILE_TOTAL_CHARS &&
    ((normalized.projects?.length ?? 0) > 1 || (normalized.experiences?.length ?? 0) > 1)
  ) {
    if ((normalized.projects?.length ?? 0) > (normalized.experiences?.length ?? 0)) {
      normalized.projects = normalized.projects?.slice(0, -1);
    } else {
      normalized.experiences = normalized.experiences?.slice(0, -1);
    }
  }

  return normalized;
}

function describeValidationPath(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) {
    return `Candidate profile total size (max ${MAX_CANDIDATE_PROFILE_TOTAL_CHARS} characters)`;
  }
  const [root, second, third] = path;
  if (root === 'fullName') {
    return `Full Name (max ${CANDIDATE_PROFILE_LIMITS.fullName} characters)`;
  }
  if (root === 'targetRole') {
    return `Target Role (max ${CANDIDATE_PROFILE_LIMITS.targetRole} characters)`;
  }
  if (root === 'experienceLevel') {
    return `Seniority Level (max ${CANDIDATE_PROFILE_LIMITS.experienceLevel} characters)`;
  }
  if (root === 'yearsOfExperience') {
    return `Verified Years of Experience (${CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMin}–${CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMax})`;
  }
  if (root === 'summary') {
    return `Professional Summary (max ${CANDIDATE_PROFILE_LIMITS.summary} characters)`;
  }
  if (root === 'skills') {
    return typeof second === 'number'
      ? `Verified Skills item #${second + 1} (max ${CANDIDATE_PROFILE_LIMITS.skillItem} characters)`
      : `Verified Skills (max ${CANDIDATE_PROFILE_LIMITS.skillsMaxItems} skills)`;
  }
  if (root === 'projects') {
    if (third === 'name') {
      return `Key Project / Role Title (max ${CANDIDATE_PROFILE_LIMITS.projectName} characters)`;
    }
    if (third === 'evidence') {
      return `Key Project / Experience Evidence (max ${CANDIDATE_PROFILE_LIMITS.projectEvidence} characters)`;
    }
    if (third === 'description') {
      return `Project Description (max ${CANDIDATE_PROFILE_LIMITS.projectDescription} characters)`;
    }
    return `Projects (max ${CANDIDATE_PROFILE_LIMITS.projectsMaxItems} items)`;
  }
  if (root === 'experiences') {
    if (third === 'role') {
      return `Experience Role (max ${CANDIDATE_PROFILE_LIMITS.experienceRole} characters)`;
    }
    if (third === 'company') {
      return `Experience Company (max ${CANDIDATE_PROFILE_LIMITS.experienceCompany} characters)`;
    }
    if (third === 'duration') {
      return `Experience Duration (max ${CANDIDATE_PROFILE_LIMITS.experienceDuration} characters)`;
    }
    if (third === 'description') {
      return `Experience Description (max ${CANDIDATE_PROFILE_LIMITS.experienceDescription} characters)`;
    }
    return `Experiences (max ${CANDIDATE_PROFILE_LIMITS.experiencesMaxItems} items)`;
  }
  if (root === 'education') {
    if (third === 'degree') {
      return `Education Degree (max ${CANDIDATE_PROFILE_LIMITS.educationDegree} characters)`;
    }
    if (third === 'institution') {
      return `Education Institution (max ${CANDIDATE_PROFILE_LIMITS.educationInstitution} characters)`;
    }
    if (third === 'year') {
      return `Education Year (max ${CANDIDATE_PROFILE_LIMITS.educationYear} characters)`;
    }
    return `Education (max ${CANDIDATE_PROFILE_LIMITS.educationMaxItems} items)`;
  }
  return path.map(String).join('.');
}

export function formatCandidateProfileValidationError(error: z.ZodError): string {
  const uniqueLabels = new Set<string>();
  for (const issue of error.issues) {
    uniqueLabels.add(describeValidationPath(issue.path));
  }
  const fields = Array.from(uniqueLabels);
  if (fields.length === 0) {
    return 'Profile could not be saved because one or more fields exceed the allowed length.';
  }
  return `Profile could not be saved. Please shorten or fix: ${fields.join('; ')}.`;
}
