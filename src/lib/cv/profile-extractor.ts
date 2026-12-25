import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import {
  CANDIDATE_PROFILE_LIMITS,
  deriveShortTitle,
  normalizeCandidateProfileForSchema,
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
 * Always emits `reviewStatus: 'pending_review'` for human-in-the-loop verification.
 */
export function extractStructuredProfileFromText(
  cleanText: string
): ExtractedResumeProfileResult {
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

  const skills = extractMatchingTechnologies(cleanText, {
    includeExtended: true,
  });

  const summary =
    sections.summary.length > 0
      ? truncateTextOnWordBoundary(
          sections.summary.join(' '),
          CANDIDATE_PROFILE_LIMITS.summary
        )
      : undefined;

  const experiences: NonNullable<CandidateProfileInput['experiences']> = [];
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
      const combinedDescription = [...overflow, ...(bulletsText ? [bulletsText] : [])].join(
        ' — '
      );

      experiences.push({
        role,
        company,
        duration,
        description: combinedDescription
          ? truncateTextOnWordBoundary(
              combinedDescription,
              CANDIDATE_PROFILE_LIMITS.experienceDescription
            )
          : '',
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
  }

  const projects: NonNullable<CandidateProfileInput['projects']> = [];
  if (sections.projects.length > 0) {
    let activeProj: { name: string; bullets: string[] } | null = null;

    const pushActiveProject = (entry: NonNullable<typeof activeProj>) => {
      const rawName = entry.name.trim();
      const bulletsText = entry.bullets.join(' ').trim();
      const isLongName = rawName.length > CANDIDATE_PROFILE_LIMITS.projectName;
      const shortName = isLongName
        ? deriveShortTitle(rawName, CANDIDATE_PROFILE_LIMITS.projectName)
        : rawName;

      const rawEvidence = isLongName
        ? bulletsText
          ? `${rawName} — ${bulletsText}`
          : rawName
        : bulletsText || rawName;

      projects.push({
        name: shortName,
        evidence: truncateTextOnWordBoundary(
          rawEvidence,
          CANDIDATE_PROFILE_LIMITS.projectEvidence
        ),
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
  } else if (experiences.length > 0) {
    // Also mirror concrete experience evidence so decision engine inspects verified work achievements
    for (const exp of experiences) {
      if (exp.description) {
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

  const education: NonNullable<CandidateProfileInput['education']> =
    sections.education.map((line) => {
      const parts = line.split(/\s*[—–|]\s*/);
      return {
        degree: deriveShortTitle(
          parts[0]?.trim() || line,
          CANDIDATE_PROFILE_LIMITS.educationDegree
        ),
        institution: parts[1]
          ? deriveShortTitle(
              parts[1].replace(/\(.*?\)/, '').trim(),
              CANDIDATE_PROFILE_LIMITS.educationInstitution
            )
          : undefined,
        year: line.match(/\((\d{4}[^)]*)\)/)?.[1]
          ? truncateTextOnWordBoundary(
              line.match(/\((\d{4}[^)]*)\)/)![1],
              CANDIDATE_PROFILE_LIMITS.educationYear
            )
          : undefined,
      };
    });

  const extractionNotes: string[] = [];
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

  const normalizedProfile = normalizeCandidateProfileForSchema({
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

  return {
    profile: normalizedProfile,
    reviewStatus: 'pending_review',
    extractionNotes,
  };
}
