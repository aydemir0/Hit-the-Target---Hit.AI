import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import {
  CANDIDATE_PROFILE_LIMITS,
  deriveShortTitle,
  normalizeCandidateProfileWithReport,
  truncateTextOnWordBoundary,
} from '@/lib/ai/candidate-input-schema';
import {
  detectSeniorityLevel,
  extractMatchingTechnologies,
  extractMinYearsExperience,
} from '@/lib/ai/tools/inspect-job-posting';
import type { ResumeReviewStatus } from '@/types';

export interface ExtractedResumeProfileResult {
  profile: CandidateProfileInput;
  reviewStatus: ResumeReviewStatus;
  extractionNotes: string[];
  truncationWarnings: string[];
}

const SECTION_HEADER_MAP: Array<{
  key: 'summary' | 'skills' | 'experience' | 'projects' | 'education';
  rx: RegExp;
}> = [
  { key: 'summary', rx: /^(?:professional\s+)?(?:summary|profile|about(?:\s+me)?|özet|hakkımda)\s*:?$/i },
  { key: 'skills', rx: /^(?:technical\s+)?(?:skills|technologies|core\s+competencies|tech\s+stack|yetenekler|beceriler)\s*:?$/i },
  { key: 'experience', rx: /^(?:work\s+|professional\s+)?(?:experience|employment(?:\s+history)?|deneyim|iş\s+deneyimi)\s*:?$/i },
  { key: 'projects', rx: /^(?:selected\s+|personal\s+)?(?:projects|portfolio|projeler)\s*:?$/i },
  { key: 'education', rx: /^(?:education|academic\s+background|eğitim)\s*:?$/i },
];

/**
 * Deterministically extracts structured candidate profile fields strictly from
 * verified text inside the supplied CV without hallucinating absent skills or history.
 * Always emits `reviewStatus: 'pending_review'` for human-in-the-loop verification
 * and explicitly reports any fields shortened to fit structured profile limits.
 */
export function extractStructuredProfileFromText(
  cleanText: string
): ExtractedResumeProfileResult {
  const truncationWarnings: string[] = [];

  const lines = cleanText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const sections: Record<
    'header' | 'summary' | 'skills' | 'experience' | 'projects' | 'education',
    string[]
  > = {
    header: [],
    summary: [],
    skills: [],
    experience: [],
    projects: [],
    education: [],
  };

  let currentSection: keyof typeof sections = 'header';
  for (const line of lines) {
    const matchedHeader = SECTION_HEADER_MAP.find((h) => h.rx.test(line));
    if (matchedHeader) {
      currentSection = matchedHeader.key;
      continue;
    }
    sections[currentSection].push(line);
  }

  const fullNameCandidate = sections.header[0] || '';
  const fullName =
    fullNameCandidate &&
    fullNameCandidate.length <= 60 &&
    !/@|http|skills?:/i.test(fullNameCandidate)
      ? fullNameCandidate
      : undefined;

  const targetRoleCandidate = sections.header[1] || '';
  const targetRole =
    targetRoleCandidate &&
    targetRoleCandidate.length <= 80 &&
    !/@|http|\+?\d{7,}/i.test(targetRoleCandidate)
      ? targetRoleCandidate
      : undefined;

  const yearsFromJobStyle = extractMinYearsExperience(cleanText);
  const cvYearsMatch = cleanText.match(
    /\b(\d{1,2})\+?\s*(?:years?|yrs?|yıl)\s+(?:of\s+)?(?:professional\s+|software\s+|relevant\s+)?(?:experience|deneyim)\b/i
  );
  const yearsFromText =
    yearsFromJobStyle ??
    (cvYearsMatch?.[1] ? Number.parseInt(cvYearsMatch[1], 10) : null);
  const seniority = detectSeniorityLevel(cleanText, yearsFromText);

  const rawSkills = extractMatchingTechnologies(cleanText, {
    includeExtended: true,
  });
  if (rawSkills.length > CANDIDATE_PROFILE_LIMITS.skillsMaxItems) {
    truncationWarnings.push(
      `Detected ${rawSkills.length} skills; structured profile keeps the first ${CANDIDATE_PROFILE_LIMITS.skillsMaxItems} skills (limit: ${CANDIDATE_PROFILE_LIMITS.skillsMaxItems}). Full CV text remains stored with the saved resume version.`
    );
  }
  const skills = rawSkills.slice(0, CANDIDATE_PROFILE_LIMITS.skillsMaxItems);

  const rawSummary = sections.summary.join(' ').replace(/\s+/g, ' ').trim();
  let summary: string | undefined;
  if (rawSummary.length > 0) {
    summary = truncateTextOnWordBoundary(
      rawSummary,
      CANDIDATE_PROFILE_LIMITS.summary
    );
    if (rawSummary.length > CANDIDATE_PROFILE_LIMITS.summary) {
      truncationWarnings.push(
        `Professional Summary exceeded ${CANDIDATE_PROFILE_LIMITS.summary} characters (${rawSummary.length} chars) and was shortened to ${summary.length} characters in the structured profile. Full CV text remains stored with the saved resume version.`
      );
    }
  }

  const experiences: NonNullable<CandidateProfileInput['experiences']> = [];
  let rawExperienceCount = 0;
  if (sections.experience.length > 0) {
    let activeRole: {
      role?: string;
      company?: string;
      duration?: string;
      bullets: string[];
    } | null = null;

    const pushActiveExperience = (
      entry: NonNullable<typeof activeRole>
    ) => {
      rawExperienceCount += 1;
      if (experiences.length >= CANDIDATE_PROFILE_LIMITS.experiencesMaxItems) {
        return;
      }

      const rawRole = entry.role?.trim();
      const rawCompany = entry.company?.trim();
      const rawDuration = entry.duration?.trim();
      const overflow: string[] = [];

      const role =
        rawRole && rawRole.length > CANDIDATE_PROFILE_LIMITS.experienceRole
          ? (overflow.push(rawRole),
            deriveShortTitle(rawRole, CANDIDATE_PROFILE_LIMITS.experienceRole))
          : rawRole;
      const company =
        rawCompany && rawCompany.length > CANDIDATE_PROFILE_LIMITS.experienceCompany
          ? (overflow.push(rawCompany),
            deriveShortTitle(rawCompany, CANDIDATE_PROFILE_LIMITS.experienceCompany))
          : rawCompany;
      const duration =
        rawDuration && rawDuration.length > CANDIDATE_PROFILE_LIMITS.experienceDuration
          ? (overflow.push(rawDuration),
            truncateTextOnWordBoundary(
              rawDuration,
              CANDIDATE_PROFILE_LIMITS.experienceDuration
            ))
          : rawDuration;

      const bulletsText = entry.bullets.join(' ').trim();
      const combinedDescription = [...overflow, ...(bulletsText ? [bulletsText] : [])]
        .join(' — ')
        .replace(/\s+/g, ' ')
        .trim();

      const description = combinedDescription
        ? truncateTextOnWordBoundary(
            combinedDescription,
            CANDIDATE_PROFILE_LIMITS.experienceDescription
          )
        : '';

      if (combinedDescription.length > CANDIDATE_PROFILE_LIMITS.experienceDescription) {
        const label = role ? ` ("${role}")` : '';
        truncationWarnings.push(
          `Experience #${experiences.length + 1}${label} description exceeded ${CANDIDATE_PROFILE_LIMITS.experienceDescription} characters (${combinedDescription.length} chars) and was shortened to ${description.length} characters in the structured profile. Full CV text remains stored with the saved resume version.`
        );
      }

      experiences.push({
        role,
        company,
        duration,
        description,
      });
    };

    for (const line of sections.experience) {
      if (/^[-•*]/.test(line)) {
        if (!activeRole) {
          activeRole = { role: 'Experience', bullets: [] };
        }
        activeRole.bullets.push(line.replace(/^[-•*]\s*/, ''));
      } else {
        if (activeRole) {
          pushActiveExperience(activeRole);
        }
        const parts = line.split(/\s*[—–|]\s*/);
        activeRole = {
          role: parts[0]?.trim() || line,
          company: parts[1]?.replace(/\(.*?\)/, '').trim(),
          duration: line.match(/\(([^)]+)\)/)?.[1],
          bullets: [],
        };
      }
    }
    if (activeRole) {
      pushActiveExperience(activeRole);
    }
    if (rawExperienceCount > CANDIDATE_PROFILE_LIMITS.experiencesMaxItems) {
      truncationWarnings.push(
        `Detected ${rawExperienceCount} experience entries; structured profile keeps the first ${CANDIDATE_PROFILE_LIMITS.experiencesMaxItems} entries. Full CV text remains stored with the saved resume version.`
      );
    }
  }

  const projects: NonNullable<CandidateProfileInput['projects']> = [];
  let rawProjectCount = 0;
  if (sections.projects.length > 0) {
    let activeProj: { name: string; bullets: string[] } | null = null;

    const pushActiveProject = (entry: NonNullable<typeof activeProj>) => {
      rawProjectCount += 1;
      if (projects.length >= CANDIDATE_PROFILE_LIMITS.projectsMaxItems) {
        return;
      }

      const rawName = entry.name.trim();
      const bulletsText = entry.bullets.join(' ').trim();
      const isLongName = rawName.length > CANDIDATE_PROFILE_LIMITS.projectName;
      const shortName = isLongName
        ? deriveShortTitle(rawName, CANDIDATE_PROFILE_LIMITS.projectName)
        : rawName;

      const rawEvidence = (
        isLongName
          ? bulletsText
            ? `${rawName} — ${bulletsText}`
            : rawName
          : bulletsText || rawName
      )
        .replace(/\s+/g, ' ')
        .trim();

      const evidence = truncateTextOnWordBoundary(
        rawEvidence,
        CANDIDATE_PROFILE_LIMITS.projectEvidence
      );

      if (rawEvidence.length > CANDIDATE_PROFILE_LIMITS.projectEvidence) {
        const label = shortName ? ` ("${shortName}")` : '';
        truncationWarnings.push(
          `Project #${projects.length + 1}${label} evidence exceeded ${CANDIDATE_PROFILE_LIMITS.projectEvidence} characters (${rawEvidence.length} chars) and was shortened to ${evidence.length} characters in the structured profile. Full CV text remains stored with the saved resume version.`
        );
      }

      projects.push({
        name: shortName,
        evidence,
      });
    };

    for (const line of sections.projects) {
      if (/^[-•*]/.test(line)) {
        if (!activeProj) {
          activeProj = { name: 'Portfolio Project', bullets: [] };
        }
        activeProj.bullets.push(line.replace(/^[-•*]\s*/, ''));
      } else {
        if (activeProj) {
          pushActiveProject(activeProj);
        }
        activeProj = { name: line, bullets: [] };
      }
    }
    if (activeProj) {
      pushActiveProject(activeProj);
    }
    if (rawProjectCount > CANDIDATE_PROFILE_LIMITS.projectsMaxItems) {
      truncationWarnings.push(
        `Detected ${rawProjectCount} project entries; structured profile keeps the first ${CANDIDATE_PROFILE_LIMITS.projectsMaxItems} entries. Full CV text remains stored with the saved resume version.`
      );
    }
  } else if (experiences.length > 0) {
    // Also mirror concrete experience evidence so decision engine inspects verified work achievements
    for (const exp of experiences) {
      if (exp.description && projects.length < CANDIDATE_PROFILE_LIMITS.projectsMaxItems) {
        const rawProjectName = [exp.role, exp.company].filter(Boolean).join(' @ ');
        projects.push({
          name: deriveShortTitle(
            rawProjectName,
            CANDIDATE_PROFILE_LIMITS.projectName
          ),
          evidence: truncateTextOnWordBoundary(
            exp.description,
            CANDIDATE_PROFILE_LIMITS.projectEvidence
          ),
        });
      }
    }
  }

  if (sections.education.length > CANDIDATE_PROFILE_LIMITS.educationMaxItems) {
    truncationWarnings.push(
      `Detected ${sections.education.length} education entries; structured profile keeps the first ${CANDIDATE_PROFILE_LIMITS.educationMaxItems} entries. Full CV text remains stored with the saved resume version.`
    );
  }
  const education: NonNullable<CandidateProfileInput['education']> = sections.education
    .slice(0, CANDIDATE_PROFILE_LIMITS.educationMaxItems)
    .map((line, idx) => {
      const parts = line.split(/\s*[—–|]\s*/);
      const rawDegree = (parts[0]?.trim() || line).replace(/\s+/g, ' ').trim();
      const rawInst = parts[1]?.replace(/\(.*?\)/, '').replace(/\s+/g, ' ').trim();
      const rawYear = line.match(/\((\d{4}[^)]*)\)/)?.[1]?.replace(/\s+/g, ' ').trim();

      const degree = deriveShortTitle(
        rawDegree,
        CANDIDATE_PROFILE_LIMITS.educationDegree
      );
      const institution = rawInst
        ? deriveShortTitle(rawInst, CANDIDATE_PROFILE_LIMITS.educationInstitution)
        : undefined;
      const year = rawYear
        ? truncateTextOnWordBoundary(rawYear, CANDIDATE_PROFILE_LIMITS.educationYear)
        : undefined;

      if (
        rawDegree.length > CANDIDATE_PROFILE_LIMITS.educationDegree ||
        (rawInst && rawInst.length > CANDIDATE_PROFILE_LIMITS.educationInstitution) ||
        (rawYear && rawYear.length > CANDIDATE_PROFILE_LIMITS.educationYear)
      ) {
        truncationWarnings.push(
          `Education #${idx + 1} fields exceeded structured profile character limits and were shortened. Full CV text remains stored with the saved resume version.`
        );
      }

      return {
        degree,
        institution,
        year,
      };
    });

  const normalizationReport = normalizeCandidateProfileWithReport({
    fullName,
    targetRole,
    summary,
    experienceLevel: seniority,
    yearsOfExperience: yearsFromText ?? undefined,
    skills,
    experiences,
    projects,
    education,
    isDemoFixture: false,
  });

  if (normalizationReport.wasTruncated) {
    for (const adj of normalizationReport.adjustments) {
      if (!truncationWarnings.includes(adj)) {
        truncationWarnings.push(
          `${adj} Full CV text remains stored with the saved resume version.`
        );
      }
    }
  }

  const extractionNotes: string[] = [...truncationWarnings];
  if (skills.length === 0) {
    extractionNotes.push(
      'No known technical keywords were automatically detected. Review and add your core skills manually.'
    );
  }
  if (seniority === 'Unknown') {
    extractionNotes.push(
      'Seniority level was not explicitly stated in the resume; please confirm your experience level.'
    );
  }
  extractionNotes.push(
    'Please review all extracted fields and correct any formatting nuances before activating this profile.'
  );

  return {
    profile: normalizationReport.profile,
    reviewStatus: 'pending_review',
    extractionNotes,
    truncationWarnings,
  };
}
