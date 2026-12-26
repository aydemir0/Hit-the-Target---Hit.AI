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

function buildCombinedPreservedText(
  preservedParts: Array<string | undefined>,
  existingDetail: string | undefined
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
  return combined || undefined;
}

export interface ProfileNormalizationReport {
  profile: CandidateProfileInput;
  wasModified: boolean;
  /** True when text was shortened or items were dropped (not merely split from a long title into evidence/description). */
  wasTruncated: boolean;
  adjustments: string[];
}

const VALID_WORK_MODES = new Set([
  'remote-only',
  'hybrid',
  'onsite',
  'flexible',
]);

/**
 * Normalizes a candidate profile so it satisfies `candidateProfileInputSchema`
 * and returns a structured report detailing every shortened or adjusted field.
 * Valid profiles are returned unchanged with `wasModified: false`.
 */
export function normalizeCandidateProfileWithReport(
  profile: CandidateProfileInput
): ProfileNormalizationReport {
  if (candidateProfileInputSchema.safeParse(profile).success) {
    return {
      profile,
      wasModified: false,
      wasTruncated: false,
      adjustments: [],
    };
  }

  const adjustments: string[] = [];
  let wasTruncated = false;

  const rawFullName = profile.fullName?.replace(/\s+/g, ' ').trim();
  const fullName =
    profile.fullName !== undefined
      ? deriveShortTitle(profile.fullName, CANDIDATE_PROFILE_LIMITS.fullName)
      : undefined;
  if (rawFullName && fullName && rawFullName.length > CANDIDATE_PROFILE_LIMITS.fullName) {
    wasTruncated = true;
    adjustments.push(
      `Full Name shortened from ${rawFullName.length} to ${fullName.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.fullName}).`
    );
  }

  const rawTargetRole = profile.targetRole?.replace(/\s+/g, ' ').trim();
  const targetRole =
    profile.targetRole !== undefined
      ? deriveShortTitle(profile.targetRole, CANDIDATE_PROFILE_LIMITS.targetRole)
      : undefined;
  if (
    rawTargetRole &&
    targetRole &&
    rawTargetRole.length > CANDIDATE_PROFILE_LIMITS.targetRole
  ) {
    wasTruncated = true;
    adjustments.push(
      `Target Role shortened from ${rawTargetRole.length} to ${targetRole.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.targetRole}).`
    );
  }

  const rawSummary = profile.summary?.replace(/\s+/g, ' ').trim();
  const summary =
    profile.summary !== undefined
      ? truncateTextOnWordBoundary(profile.summary, CANDIDATE_PROFILE_LIMITS.summary)
      : undefined;
  if (rawSummary && summary && rawSummary.length > CANDIDATE_PROFILE_LIMITS.summary) {
    wasTruncated = true;
    adjustments.push(
      `Professional Summary shortened from ${rawSummary.length} to ${summary.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.summary}).`
    );
  }

  const rawExperienceLevel = profile.experienceLevel?.replace(/\s+/g, ' ').trim();
  const experienceLevel =
    profile.experienceLevel !== undefined
      ? truncateTextOnWordBoundary(
          profile.experienceLevel,
          CANDIDATE_PROFILE_LIMITS.experienceLevel
        )
      : undefined;
  if (
    rawExperienceLevel &&
    experienceLevel &&
    rawExperienceLevel.length > CANDIDATE_PROFILE_LIMITS.experienceLevel
  ) {
    wasTruncated = true;
    adjustments.push(
      `Seniority Level shortened from ${rawExperienceLevel.length} to ${experienceLevel.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.experienceLevel}).`
    );
  }

  let yearsOfExperience: number | undefined;
  if (
    typeof profile.yearsOfExperience === 'number' &&
    Number.isFinite(profile.yearsOfExperience)
  ) {
    yearsOfExperience = Math.min(
      CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMax,
      Math.max(
        CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMin,
        profile.yearsOfExperience
      )
    );
    if (yearsOfExperience !== profile.yearsOfExperience) {
      wasTruncated = true;
      adjustments.push(
        `Verified Years of Experience clamped from ${profile.yearsOfExperience} to ${yearsOfExperience} (allowed: ${CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMin}–${CANDIDATE_PROFILE_LIMITS.yearsOfExperienceMax}).`
      );
    }
  }

  let skills: string[] | undefined;
  if (Array.isArray(profile.skills)) {
    let shortenedSkillCount = 0;
    const cleaned = profile.skills
      .map((s) => {
        const raw = String(s).replace(/\s+/g, ' ').trim();
        if (raw.length > CANDIDATE_PROFILE_LIMITS.skillItem) {
          shortenedSkillCount += 1;
        }
        return truncateTextOnWordBoundary(raw, CANDIDATE_PROFILE_LIMITS.skillItem);
      })
      .filter(Boolean);
    if (shortenedSkillCount > 0) {
      wasTruncated = true;
      adjustments.push(
        `${shortenedSkillCount} skill item(s) shortened to ${CANDIDATE_PROFILE_LIMITS.skillItem} characters.`
      );
    }
    if (cleaned.length > CANDIDATE_PROFILE_LIMITS.skillsMaxItems) {
      wasTruncated = true;
      adjustments.push(
        `Verified Skills trimmed from ${cleaned.length} to ${CANDIDATE_PROFILE_LIMITS.skillsMaxItems} items (limit: ${CANDIDATE_PROFILE_LIMITS.skillsMaxItems}).`
      );
    }
    skills = cleaned.slice(0, CANDIDATE_PROFILE_LIMITS.skillsMaxItems);
  }

  let excludedSkills: string[] | undefined;
  if (Array.isArray(profile.excludedSkills)) {
    let shortenedCount = 0;
    const cleaned = profile.excludedSkills
      .map((s) => {
        const raw = String(s).replace(/\s+/g, ' ').trim();
        if (raw.length > CANDIDATE_PROFILE_LIMITS.skillItem) shortenedCount += 1;
        return truncateTextOnWordBoundary(raw, CANDIDATE_PROFILE_LIMITS.skillItem);
      })
      .filter(Boolean);
    if (shortenedCount > 0) {
      wasTruncated = true;
      adjustments.push(
        `${shortenedCount} excluded skill item(s) shortened to ${CANDIDATE_PROFILE_LIMITS.skillItem} characters.`
      );
    }
    if (cleaned.length > CANDIDATE_PROFILE_LIMITS.excludedSkillsMaxItems) {
      wasTruncated = true;
      adjustments.push(
        `Excluded Skills trimmed from ${cleaned.length} to ${CANDIDATE_PROFILE_LIMITS.excludedSkillsMaxItems} items (limit: ${CANDIDATE_PROFILE_LIMITS.excludedSkillsMaxItems}).`
      );
    }
    excludedSkills = cleaned.slice(0, CANDIDATE_PROFILE_LIMITS.excludedSkillsMaxItems);
  }

  let constraints: string[] | undefined;
  if (Array.isArray(profile.constraints)) {
    let shortenedCount = 0;
    const cleaned = profile.constraints
      .map((c) => {
        const raw = String(c).replace(/\s+/g, ' ').trim();
        if (raw.length > CANDIDATE_PROFILE_LIMITS.constraintItem) shortenedCount += 1;
        return truncateTextOnWordBoundary(raw, CANDIDATE_PROFILE_LIMITS.constraintItem);
      })
      .filter(Boolean);
    if (shortenedCount > 0) {
      wasTruncated = true;
      adjustments.push(
        `${shortenedCount} constraint item(s) shortened to ${CANDIDATE_PROFILE_LIMITS.constraintItem} characters.`
      );
    }
    if (cleaned.length > CANDIDATE_PROFILE_LIMITS.constraintsMaxItems) {
      wasTruncated = true;
      adjustments.push(
        `Constraints trimmed from ${cleaned.length} to ${CANDIDATE_PROFILE_LIMITS.constraintsMaxItems} items (limit: ${CANDIDATE_PROFILE_LIMITS.constraintsMaxItems}).`
      );
    }
    constraints = cleaned.slice(0, CANDIDATE_PROFILE_LIMITS.constraintsMaxItems);
  }

  const workModePreference =
    profile.workModePreference && VALID_WORK_MODES.has(profile.workModePreference)
      ? profile.workModePreference
      : undefined;
  if (profile.workModePreference !== undefined && workModePreference === undefined) {
    adjustments.push('Unsupported work mode preference value was cleared.');
  }

  let experiences: CandidateProfileInput['experiences'];
  if (Array.isArray(profile.experiences)) {
    if (profile.experiences.length > CANDIDATE_PROFILE_LIMITS.experiencesMaxItems) {
      wasTruncated = true;
      adjustments.push(
        `Experiences trimmed from ${profile.experiences.length} to ${CANDIDATE_PROFILE_LIMITS.experiencesMaxItems} entries (limit: ${CANDIDATE_PROFILE_LIMITS.experiencesMaxItems}).`
      );
    }
    experiences = profile.experiences
      .slice(0, CANDIDATE_PROFILE_LIMITS.experiencesMaxItems)
      .map((exp, idx) => {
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

        const combinedDesc = buildCombinedPreservedText(overflowParts, exp.description);
        const description = combinedDesc
          ? truncateTextOnWordBoundary(
              combinedDesc,
              CANDIDATE_PROFILE_LIMITS.experienceDescription
            )
          : undefined;

        if (
          combinedDesc &&
          description &&
          combinedDesc.length > CANDIDATE_PROFILE_LIMITS.experienceDescription
        ) {
          wasTruncated = true;
          adjustments.push(
            `Experience #${idx + 1} description shortened from ${combinedDesc.length} to ${description.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.experienceDescription}).`
          );
        } else if (overflowParts.length > 0) {
          adjustments.push(
            `Experience #${idx + 1} header shortened to fit title limits (full text preserved in description).`
          );
        }

        return {
          ...exp,
          role: role || undefined,
          company: company || undefined,
          duration: duration || undefined,
          description,
        };
      });
  }

  let projects: CandidateProfileInput['projects'];
  if (Array.isArray(profile.projects)) {
    if (profile.projects.length > CANDIDATE_PROFILE_LIMITS.projectsMaxItems) {
      wasTruncated = true;
      adjustments.push(
        `Projects trimmed from ${profile.projects.length} to ${CANDIDATE_PROFILE_LIMITS.projectsMaxItems} entries (limit: ${CANDIDATE_PROFILE_LIMITS.projectsMaxItems}).`
      );
    }
    projects = profile.projects
      .slice(0, CANDIDATE_PROFILE_LIMITS.projectsMaxItems)
      .map((proj, idx) => {
        const rawName = proj.name?.replace(/\s+/g, ' ').trim();
        const isNameLong =
          Boolean(rawName) &&
          (rawName?.length ?? 0) > CANDIDATE_PROFILE_LIMITS.projectName;

        const name = isNameLong
          ? deriveShortTitle(rawName!, CANDIDATE_PROFILE_LIMITS.projectName)
          : rawName;

        const combinedEvidence = buildCombinedPreservedText(
          isNameLong ? [rawName] : [],
          proj.evidence
        );
        const evidence = combinedEvidence
          ? truncateTextOnWordBoundary(
              combinedEvidence,
              CANDIDATE_PROFILE_LIMITS.projectEvidence
            )
          : undefined;

        if (
          combinedEvidence &&
          evidence &&
          combinedEvidence.length > CANDIDATE_PROFILE_LIMITS.projectEvidence
        ) {
          wasTruncated = true;
          adjustments.push(
            `Project #${idx + 1} evidence shortened from ${combinedEvidence.length} to ${evidence.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.projectEvidence}).`
          );
        } else if (isNameLong && rawName && name) {
          adjustments.push(
            `Project #${idx + 1} title shortened from ${rawName.length} to ${name.length} characters (full text preserved in evidence).`
          );
        }

        const rawDesc = proj.description?.replace(/\s+/g, ' ').trim();
        const description =
          proj.description !== undefined
            ? truncateTextOnWordBoundary(
                proj.description,
                CANDIDATE_PROFILE_LIMITS.projectDescription
              )
            : undefined;
        if (rawDesc && description && rawDesc.length > CANDIDATE_PROFILE_LIMITS.projectDescription) {
          wasTruncated = true;
          adjustments.push(
            `Project #${idx + 1} description shortened from ${rawDesc.length} to ${description.length} characters (limit: ${CANDIDATE_PROFILE_LIMITS.projectDescription}).`
          );
        }

        let technologies: string[] | undefined;
        if (Array.isArray(proj.technologies)) {
          let shortenedTechs = 0;
          const cleanedTechs = proj.technologies
            .map((t) => {
              const rawTech = String(t).replace(/\s+/g, ' ').trim();
              if (rawTech.length > CANDIDATE_PROFILE_LIMITS.projectTechnologyItem) {
                shortenedTechs += 1;
              }
              return truncateTextOnWordBoundary(
                rawTech,
                CANDIDATE_PROFILE_LIMITS.projectTechnologyItem
              );
            })
            .filter(Boolean);
          if (
            shortenedTechs > 0 ||
            cleanedTechs.length > CANDIDATE_PROFILE_LIMITS.projectTechnologiesMaxItems
          ) {
            wasTruncated = true;
            adjustments.push(
              `Project #${idx + 1} technologies trimmed to fit schema limits.`
            );
          }
          technologies = cleanedTechs.slice(
            0,
            CANDIDATE_PROFILE_LIMITS.projectTechnologiesMaxItems
          );
        }

        return {
          ...proj,
          name: name || undefined,
          evidence,
          description,
          technologies,
        };
      });
  }

  let education: CandidateProfileInput['education'];
  if (Array.isArray(profile.education)) {
    if (profile.education.length > CANDIDATE_PROFILE_LIMITS.educationMaxItems) {
      wasTruncated = true;
      adjustments.push(
        `Education trimmed from ${profile.education.length} to ${CANDIDATE_PROFILE_LIMITS.educationMaxItems} entries (limit: ${CANDIDATE_PROFILE_LIMITS.educationMaxItems}).`
      );
    }
    education = profile.education
      .slice(0, CANDIDATE_PROFILE_LIMITS.educationMaxItems)
      .map((edu, idx) => {
        const rawDegree = edu.degree?.replace(/\s+/g, ' ').trim();
        const rawInst = edu.institution?.replace(/\s+/g, ' ').trim();
        const rawYear = edu.year?.replace(/\s+/g, ' ').trim();

        const degree = edu.degree
          ? deriveShortTitle(edu.degree, CANDIDATE_PROFILE_LIMITS.educationDegree)
          : undefined;
        const institution = edu.institution
          ? deriveShortTitle(
              edu.institution,
              CANDIDATE_PROFILE_LIMITS.educationInstitution
            )
          : undefined;
        const year = edu.year
          ? truncateTextOnWordBoundary(edu.year, CANDIDATE_PROFILE_LIMITS.educationYear)
          : undefined;

        if (
          (rawDegree && rawDegree.length > CANDIDATE_PROFILE_LIMITS.educationDegree) ||
          (rawInst && rawInst.length > CANDIDATE_PROFILE_LIMITS.educationInstitution) ||
          (rawYear && rawYear.length > CANDIDATE_PROFILE_LIMITS.educationYear)
        ) {
          wasTruncated = true;
          adjustments.push(
            `Education #${idx + 1} fields shortened to fit schema limits.`
          );
        }

        return {
          ...edu,
          degree,
          institution,
          year,
        };
      });
  }

  const normalized: CandidateProfileInput = {
    ...profile,
    fullName,
    targetRole,
    summary,
    experienceLevel,
    yearsOfExperience,
    skills,
    excludedSkills,
    constraints,
    workModePreference,
    experiences,
    projects,
    education,
  };

  if (Array.isArray(profile.resumeChunks)) {
    const fittedChunks: NonNullable<CandidateProfileInput['resumeChunks']> = [];
    let totalChars = 0;
    let chunksAdjusted = profile.resumeChunks.length > MAX_RAG_CHUNKS;
    for (const chunk of profile.resumeChunks.slice(0, MAX_RAG_CHUNKS)) {
      const id = truncateTextOnWordBoundary(String(chunk.id || 'chunk'), 128) || 'chunk';
      const source = chunk.source
        ? truncateTextOnWordBoundary(String(chunk.source), 300)
        : undefined;
      const remaining = MAX_RAG_CHUNKS_TOTAL_CHARS - totalChars - (source?.length ?? 0);
      if (remaining <= 0) {
        chunksAdjusted = true;
        break;
      }
      const rawContent = String(chunk.content || '').replace(/\s+/g, ' ').trim();
      const maxChunkLen = Math.min(MAX_RAG_CHUNK_CONTENT_CHARS, remaining);
      if (rawContent.length > maxChunkLen) {
        chunksAdjusted = true;
      }
      const content = truncateTextOnWordBoundary(rawContent, maxChunkLen);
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
    if (chunksAdjusted) {
      wasTruncated = true;
      adjustments.push(
        `Embedded resume chunks trimmed to fit ${MAX_RAG_CHUNKS}-chunk / ${MAX_RAG_CHUNKS_TOTAL_CHARS}-character limit.`
      );
    }
    normalized.resumeChunks = fittedChunks;
  }

  // Enforce total serialized profile size cap if still exceeded
  let totalCapTriggered = false;
  if (JSON.stringify(normalized).length > MAX_CANDIDATE_PROFILE_TOTAL_CHARS) {
    if (normalized.resumeChunks && normalized.resumeChunks.length > 0) {
      normalized.resumeChunks = [];
      totalCapTriggered = true;
    }
  }
  const caps = [1200, 800, 400, 200];
  for (const cap of caps) {
    if (JSON.stringify(normalized).length <= MAX_CANDIDATE_PROFILE_TOTAL_CHARS) {
      break;
    }
    totalCapTriggered = true;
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
    totalCapTriggered = true;
    if ((normalized.projects?.length ?? 0) > (normalized.experiences?.length ?? 0)) {
      normalized.projects = normalized.projects?.slice(0, -1);
    } else {
      normalized.experiences = normalized.experiences?.slice(0, -1);
    }
  }

  if (totalCapTriggered) {
    wasTruncated = true;
    adjustments.push(
      `Profile fields were further condensed to fit the ${MAX_CANDIDATE_PROFILE_TOTAL_CHARS}-character total profile size limit.`
    );
  }

  if (adjustments.length === 0) {
    adjustments.push('Profile structure was normalized to match current validation rules.');
  }

  return {
    profile: normalized,
    wasModified: true,
    wasTruncated,
    adjustments,
  };
}

/**
 * Normalizes a candidate profile so it satisfies `candidateProfileInputSchema`
 * while preserving full text from oversized title fields in `evidence` or `description`.
 * Valid profiles are returned unchanged.
 */
export function normalizeCandidateProfileForSchema(
  profile: CandidateProfileInput
): CandidateProfileInput {
  return normalizeCandidateProfileWithReport(profile).profile;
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
