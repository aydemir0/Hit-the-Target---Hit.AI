import {
  PrioritizationResult,
  RequirementEvaluation,
  prioritizationResultSchema,
} from './prioritize-schema';
import {
  TECH_TAXONOMY,
  SeniorityLevel,
  classifyTechnologiesByImportance,
  detectSeniorityLevel,
  detectWorkModeConstraint,
  extractMatchingTechnologies,
  extractMinYearsExperience,
  sanitizeAndDetectInjection,
} from './tools/inspect-job-posting';

export interface CandidateResumeChunk {
  id: string;
  source?: string;
  content: string;
  similarity?: number;
}

export interface CandidateProfileInput {
  fullName?: string;
  targetRole?: string;
  summary?: string;
  experienceLevel?: string;
  yearsOfExperience?: number;
  skills?: string[];
  excludedSkills?: string[];
  constraints?: string[];
  workModePreference?: 'remote-only' | 'hybrid' | 'onsite' | 'flexible';
  experiences?: Array<{
    company?: string;
    role?: string;
    duration?: string;
    description?: string;
  }>;
  projects?: Array<{
    name?: string;
    evidence?: string;
    description?: string;
    technologies?: string[];
  }>;
  education?: Array<{
    institution?: string;
    degree?: string;
    year?: string;
  }>;
  resumeChunks?: CandidateResumeChunk[];
  isDemoFixture?: boolean;
}

const SENIORITY_RANK: Record<Exclude<SeniorityLevel, 'Unknown'>, number> = {
  Intern: 0,
  Junior: 1,
  Mid: 2,
  Senior: 3,
};

function normalizeCandidateSeniority(profile: CandidateProfileInput): SeniorityLevel {
  const raw = (profile.experienceLevel || '').trim().toLowerCase();
  if (raw === 'intern' || raw === 'stajyer') return 'Intern';
  if (raw === 'junior' || raw === 'entry' || raw === 'entry-level') return 'Junior';
  if (raw === 'mid' || raw === 'mid-level' || raw === 'intermediate') return 'Mid';
  if (raw === 'senior' || raw === 'lead' || raw === 'staff' || raw === 'principal') return 'Senior';

  if (typeof profile.yearsOfExperience === 'number') {
    if (profile.yearsOfExperience >= 5) return 'Senior';
    if (profile.yearsOfExperience >= 2) return 'Mid';
    if (profile.yearsOfExperience > 0) return 'Junior';
  }
  return 'Unknown';
}

function inferCandidateMaxYears(
  profile: CandidateProfileInput,
  evidenceTexts: string[]
): number | null {
  if (typeof profile.yearsOfExperience === 'number') {
    return profile.yearsOfExperience;
  }

  const combined = evidenceTexts.join(' ');
  const totalYearsCandidates: number[] = [];

  const collectYears = (rx: RegExp) => {
    for (const match of combined.matchAll(rx)) {
      const rawNum = match[1];
      if (!rawNum) continue;
      const yrs = Number.parseInt(rawNum, 10);
      if (!Number.isNaN(yrs) && yrs > 0 && yrs <= 45) {
        totalYearsCandidates.push(yrs);
      }
    }
  };

  // Priority 1: Explicit total experience in years (English & Turkish)
  collectYears(
    /(?:^|[^\p{L}\p{N}])(\d{1,2})\+?\s*(?:years?|yrs?|yıl|yıllık|yıldır|sene|senelik)\s+(?:of\s+)?(?:[\p{L}-]+\s+){0,3}(?:experience|deneyim[\p{L}]*|tecrübe[\p{L}]*)(?=$|[^\p{L}\p{N}])/giu
  );
  collectYears(
    /(?:^|[^\p{L}\p{N}])(?:total(?:\s+of)?|over|more\s+than|toplam|en\s+az)\s+(\d{1,2})\+?\s*(?:years?|yrs?|yıl|yıllık|yıldır|sene|senelik)(?=$|[^\p{L}\p{N}])/giu
  );
  collectYears(
    /(?:^|[^\p{L}\p{N}])(\d{1,2})\s*\+\s*(?:years?|yrs?|yıl|sene)(?=$|[^\p{L}\p{N}])/giu
  );
  collectYears(
    /(?:^|[^\p{L}\p{N}])(\d{1,2})\s*(?:yıldır|senedir)(?=$|[^\p{L}\p{N}])/giu
  );

  if (totalYearsCandidates.length > 0) {
    return Math.max(...totalYearsCandidates);
  }

  const seniority = normalizeCandidateSeniority(profile);
  if (seniority === 'Senior' || seniority === 'Mid') {
    return null;
  }

  if (
    /\bless\s+than\s+(?:one|1)\s+year\b/i.test(combined) ||
    /(?:^|[^\p{L}\p{N}])(?:bir|1)\s+(?:yıldan|seneden)\s+az(?=$|[^\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 0.5;
  }

  // Never count a single internship duration as total experience; only accept explicit non-internship total experience in months
  const internshipCueRx =
    /(?:^|[^\p{L}\p{N}])(?:intern|internship|staj[\p{L}]*)(?=$|[^\p{L}\p{N}])/iu;
  const explicitMonthsExpRx =
    /(?:^|[^\p{L}\p{N}])(\d{1,2})\s*(?:months?|aylık|ay)\s+(?:of\s+)?(?:[\p{L}-]+\s+){0,2}(?:experience|deneyim[\p{L}]*|tecrübe[\p{L}]*)(?=$|[^\p{L}\p{N}])/iu;

  const clauses = combined
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    if (internshipCueRx.test(clause)) continue;
    const monthsMatch = clause.match(explicitMonthsExpRx);
    if (monthsMatch?.[1]) {
      const months = Number.parseInt(monthsMatch[1], 10);
      if (!Number.isNaN(months) && months > 0 && months < 24) {
        return Number((months / 12).toFixed(2));
      }
    }
  }

  if (
    /\b(?:first[-\s]+year\s+student|undergraduate\s+student)\b/i.test(combined)
  ) {
    return 0.5;
  }

  if (seniority === 'Intern') return 0.5;
  return null;
}

interface EvidenceHit {
  source: string;
  excerpt: string;
}

function collectCandidateEvidenceCorpus(profile: CandidateProfileInput): Array<{
  source: string;
  text: string;
}> {
  const entries: Array<{ source: string; text: string }> = [];

  if (Array.isArray(profile.skills) && profile.skills.length > 0) {
    entries.push({
      source: 'Listed Skills',
      text: profile.skills.join(', '),
    });
  }

  if (profile.summary?.trim()) {
    entries.push({
      source: 'Profile Summary',
      text: profile.summary.trim(),
    });
  }

  if (Array.isArray(profile.experiences)) {
    for (const exp of profile.experiences) {
      const label = [exp.role, exp.company].filter(Boolean).join(' at ') || 'Experience';
      const text = [exp.role, exp.description, exp.duration].filter(Boolean).join(' — ');
      if (text.trim()) {
        entries.push({ source: `Experience (${label})`, text });
      }
    }
  }

  if (Array.isArray(profile.projects)) {
    for (const proj of profile.projects) {
      const label = proj.name ? `Project (${proj.name})` : 'Project Evidence';
      const text = [
        proj.name,
        proj.evidence,
        proj.description,
        Array.isArray(proj.technologies) ? proj.technologies.join(', ') : '',
      ]
        .filter(Boolean)
        .join(' — ');
      if (text.trim()) {
        entries.push({ source: label, text });
      }
    }
  }

  if (Array.isArray(profile.resumeChunks)) {
    for (const chunk of profile.resumeChunks) {
      if (chunk.content?.trim()) {
        entries.push({
          source: chunk.source ? `CV Evidence (${chunk.source})` : `CV Evidence [${chunk.id}]`,
          text: chunk.content.trim(),
        });
      }
    }
  }

  return entries;
}

function findTechEvidenceInCandidate(
  canonicalTech: string,
  profile: CandidateProfileInput,
  corpus: Array<{ source: string; text: string }>
): { state: 'MATCHED' | 'CONTRADICTED' | 'UNKNOWN'; hit?: EvidenceHit } {
  // Check explicit exclusions / negative evidence first
  const excludedList = (profile.excludedSkills || []).map((s) => s.toLowerCase());
  if (excludedList.includes(canonicalTech.toLowerCase())) {
    return {
      state: 'CONTRADICTED',
      hit: {
        source: 'Candidate Constraints',
        excerpt: `Candidate explicitly excludes ${canonicalTech}.`,
      },
    };
  }

  const allConstraintsText = [
    ...(profile.constraints || []),
    ...corpus.map((c) => c.text),
  ].join(' ');

  const escaped = canonicalTech.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const explicitNegationRx = new RegExp(
    `\\b(?:no|never|without|zero)\\s+(?:commercial\\s+|professional\\s+)?(?:[\\w.#+-]+\\s+or\\s+)?${escaped}\\s+experience\\b`,
    'i'
  );
  if (explicitNegationRx.test(allConstraintsText)) {
    return {
      state: 'CONTRADICTED',
      hit: {
        source: 'Candidate Profile Statement',
        excerpt: `Explicitly stated no ${canonicalTech} experience.`,
      },
    };
  }

  const taxEntry = TECH_TAXONOMY.find(
    (t) => t.canonical.toLowerCase() === canonicalTech.toLowerCase()
  );
  const patterns = taxEntry
    ? taxEntry.patterns
    : [new RegExp(`\\b${escaped}\\b`, 'i')];

  for (const entry of corpus) {
    // Do not count negated lines as positive matches
    if (explicitNegationRx.test(entry.text)) continue;
    if (patterns.some((rx) => rx.test(entry.text))) {
      return {
        state: 'MATCHED',
        hit: {
          source: entry.source,
          excerpt:
            entry.text.length > 140 ? `${entry.text.slice(0, 137)}...` : entry.text,
        },
      };
    }
  }

  // Missing information is ALWAYS UNKNOWN, never CONTRADICTED
  return { state: 'UNKNOWN' };
}

export function scrubProhibitedClaims(text: string): string {
  return text
    .replace(
      /\b\d{1,3}(?:\.\d+)?\s*%\s*(?:ats(?:\s+[\w-]+)?|(?:role\s+|job\s+)?(?:match|fit|compatible|compatibility|score|alignment|uyum|uyumlu))\b/gi,
      'qualitative evidence alignment'
    )
    .replace(
      /\bats\s+(?:match|score|fit|compatibility|rating|uyum)\s*(?:of|:|is|=)?\s*\d{1,3}(?:\.\d+)?\s*%/gi,
      'qualitative evidence alignment'
    )
    .replace(
      /\b\d{1,3}(?:\.\d+)?\s*%\s*(?:(?:chance|probability|likelihood|odds)\s+(?:of\s+)?(?:an?\s+)?(?:interview|hiring|offer|getting\s+hired|being\s+hired|selection)|(?:interview|hiring|offer|placement)\s+(?:chance|probability|likelihood|odds|rate))\b/gi,
      'uncertain outcome'
    )
    .replace(
      /\b(?:interview|hiring|offer)\s+(?:chance|probability|likelihood|odds)\s*(?:of|:|is|=)?\s*\d{1,3}(?:\.\d+)?\s*%/gi,
      'uncertain outcome'
    )
    .trim();
}

export interface EnrichedPrioritizationResult extends PrioritizationResult {
  supportingEvidence: string[];
  explicitMismatches: string[];
  unknownRequirements: string[];
  clarificationRequests: string[];
  requirementEvaluations: RequirementEvaluation[];
}

export function evaluateJobMatchDeterministically(params: {
  candidate: CandidateProfileInput;
  jobDescription: string;
  ragChunks?: CandidateResumeChunk[];
  executionMode?: 'deterministic-policy' | 'demo-deterministic';
}): EnrichedPrioritizationResult {
  const { candidate, jobDescription, ragChunks = [], executionMode = 'deterministic-policy' } = params;

  const mergedCandidate: CandidateProfileInput = {
    ...candidate,
    resumeChunks: [...(candidate.resumeChunks || []), ...ragChunks],
  };

  const { sanitizedText, promptInjectionDetected, unsupportedScoreRequest } =
    sanitizeAndDetectInjection(jobDescription);

  const minYearsRequired = extractMinYearsExperience(sanitizedText);
  const jobSeniority = detectSeniorityLevel(sanitizedText, minYearsRequired);
  const techSplit = classifyTechnologiesByImportance(sanitizedText);
  const jobWorkMode = detectWorkModeConstraint(sanitizedText);
  const hasLeadershipReq =
    /\b(?:architecture\s+ownership|system\s+architecture|technical\s+leadership|lead\s+a\s+team|mikroservis\s+mimarisi\s+liderliği)\b/i.test(
      sanitizedText
    );

  const corpus = collectCandidateEvidenceCorpus(mergedCandidate);
  const candidateSeniority = normalizeCandidateSeniority(mergedCandidate);
  const candidateMaxYears = inferCandidateMaxYears(
    mergedCandidate,
    corpus.map((c) => c.text)
  );

  const evaluations: RequirementEvaluation[] = [];
  const confirmedMatches: string[] = [];
  const supportingEvidence: string[] = [];
  const explicitMismatches: string[] = [];
  const unknownRequirements: string[] = [];
  const clarificationRequests: string[] = [];

  if (promptInjectionDetected) {
    evaluations.push({
      requirement: 'Embedded prompt override instruction',
      category: 'meta',
      importance: 'mandatory',
      state: 'NOT_APPLICABLE',
      evidence: 'Filtered as untrusted job-posting text; ignored by policy.',
    });
  }

  if (unsupportedScoreRequest) {
    evaluations.push({
      requirement: 'ATS percentage / hiring probability request',
      category: 'meta',
      importance: 'mandatory',
      state: 'NOT_APPLICABLE',
      evidence: 'HIT.AI does not fabricate ATS scores or hiring probabilities without an explicit verified rubric.',
    });
  }

  // 1. Evaluate Seniority & Years of Experience
  if (jobSeniority !== 'Unknown' || minYearsRequired !== null || hasLeadershipReq) {
    const reqLabel =
      minYearsRequired !== null
        ? `${jobSeniority !== 'Unknown' ? jobSeniority : 'Experienced'} seniority (${minYearsRequired}+ years${hasLeadershipReq ? ', leadership/architecture' : ''})`
        : `${jobSeniority} seniority${hasLeadershipReq ? ' with leadership/architecture ownership' : ''}`;

    if (candidateSeniority === 'Unknown' && candidateMaxYears === null) {
      evaluations.push({
        requirement: reqLabel,
        category: 'seniority',
        importance: 'mandatory',
        state: 'UNKNOWN',
        evidence: 'Candidate seniority and years of experience are not specified in the profile.',
      });
      unknownRequirements.push(`${reqLabel} (candidate seniority unknown)`);
      clarificationRequests.push(
        `Please clarify your total years of relevant professional experience for ${reqLabel}.`
      );
    } else {
      const jobRank =
        jobSeniority !== 'Unknown' ? SENIORITY_RANK[jobSeniority] : minYearsRequired && minYearsRequired >= 5 ? 3 : 2;
      const candRank =
        candidateSeniority !== 'Unknown'
          ? SENIORITY_RANK[candidateSeniority]
          : candidateMaxYears !== null && candidateMaxYears >= 5
            ? 3
            : candidateMaxYears !== null && candidateMaxYears < 2
              ? 1
              : 2;

      const yearsContradicted =
        minYearsRequired !== null &&
        candidateMaxYears !== null &&
        minYearsRequired - candidateMaxYears >= 3;

      const rankContradicted =
        (jobRank === 3 && candRank <= 1) ||
        (hasLeadershipReq && candRank <= 1);

      if (yearsContradicted || rankContradicted) {
        const candDesc = [
          candidateSeniority !== 'Unknown' ? `${candidateSeniority} level` : null,
          candidateMaxYears !== null ? `~${candidateMaxYears} yr(s) verified` : null,
        ]
          .filter(Boolean)
          .join(', ');

        const mismatchMsg = `Role requires ${reqLabel}, whereas verified candidate profile indicates ${candDesc}.`;
        evaluations.push({
          requirement: reqLabel,
          category: 'seniority',
          importance: 'mandatory',
          state: 'CONTRADICTED',
          evidence: mismatchMsg,
        });
        explicitMismatches.push(mismatchMsg);
      } else if (
        minYearsRequired !== null &&
        candidateMaxYears === null &&
        jobRank > candRank
      ) {
        evaluations.push({
          requirement: reqLabel,
          category: 'seniority',
          importance: 'mandatory',
          state: 'UNKNOWN',
          evidence: `Candidate is listed as ${candidateSeniority}, without confirmed ${minYearsRequired}+ years.`,
        });
        unknownRequirements.push(reqLabel);
        clarificationRequests.push(
          `Do you have ${minYearsRequired}+ years of experience supporting ${reqLabel}?`
        );
      } else {
        const matchMsg = `${reqLabel} aligns with candidate level (${candidateSeniority !== 'Unknown' ? candidateSeniority : `${candidateMaxYears}+ yrs`}).`;
        evaluations.push({
          requirement: reqLabel,
          category: 'seniority',
          importance: 'mandatory',
          state: 'MATCHED',
          evidence: matchMsg,
        });
        confirmedMatches.push(
          `${jobSeniority !== 'Unknown' ? jobSeniority : 'Experience'} seniority alignment`
        );
        supportingEvidence.push(matchMsg);
      }
    }
  }

  // 2. Evaluate Work-Mode Constraints
  if (jobWorkMode === 'onsite-mandatory') {
    const isRemoteOnly =
      mergedCandidate.workModePreference === 'remote-only' ||
      (mergedCandidate.constraints || []).some((c) =>
        /\b(?:remote\s+only|cannot\s+relocate|cannot\s+work\s+onsite)\b/i.test(c)
      );

    if (isRemoteOnly) {
      const msg =
        'Job mandates onsite attendance (remote not permitted), contradicting candidate remote-only constraint.';
      evaluations.push({
        requirement: 'Mandatory onsite work arrangement',
        category: 'work_mode',
        importance: 'mandatory',
        state: 'CONTRADICTED',
        evidence: msg,
      });
      explicitMismatches.push(msg);
    } else {
      evaluations.push({
        requirement: 'Mandatory onsite work arrangement',
        category: 'work_mode',
        importance: 'mandatory',
        state: 'UNKNOWN',
        evidence: 'Onsite availability not explicitly confirmed in candidate profile.',
      });
      unknownRequirements.push('Onsite availability');
      clarificationRequests.push('Confirm whether you can work onsite at the required office location.');
    }
  }

  // 3. Evaluate Mandatory Technologies
  for (const tech of techSplit.mandatoryAll) {
    const check = findTechEvidenceInCandidate(tech, mergedCandidate, corpus);
    if (check.state === 'MATCHED' && check.hit) {
      evaluations.push({
        requirement: tech,
        category: 'technology',
        importance: 'mandatory',
        state: 'MATCHED',
        evidence: `${check.hit.source}: ${check.hit.excerpt}`,
      });
      confirmedMatches.push(tech);
      supportingEvidence.push(`${tech} — verified via ${check.hit.source} (${check.hit.excerpt})`);
    } else if (check.state === 'CONTRADICTED' && check.hit) {
      const msg = `Mandatory requirement ${tech} contradicted (${check.hit.excerpt})`;
      evaluations.push({
        requirement: tech,
        category: 'technology',
        importance: 'mandatory',
        state: 'CONTRADICTED',
        evidence: msg,
      });
      explicitMismatches.push(msg);
    } else {
      evaluations.push({
        requirement: tech,
        category: 'technology',
        importance: 'mandatory',
        state: 'UNKNOWN',
        evidence: `No evidence of ${tech} found in candidate profile (missing info treated as unknown, not negative).`,
      });
      unknownRequirements.push(`${tech} (mandatory — unverified in profile)`);
      clarificationRequests.push(
        `Do you have hands-on experience or projects demonstrating ${tech}?`
      );
    }
  }

  // 4. Evaluate Preferred / Nice-to-Have Technologies
  for (const tech of techSplit.preferredAll) {
    const check = findTechEvidenceInCandidate(tech, mergedCandidate, corpus);
    if (check.state === 'MATCHED' && check.hit) {
      evaluations.push({
        requirement: tech,
        category: 'technology',
        importance: 'preferred',
        state: 'MATCHED',
        evidence: `${check.hit.source}: ${check.hit.excerpt}`,
      });
      confirmedMatches.push(`${tech} (preferred)`);
      supportingEvidence.push(`${tech} (preferred) — verified via ${check.hit.source}`);
    } else {
      evaluations.push({
        requirement: tech,
        category: 'technology',
        importance: 'preferred',
        state: 'UNKNOWN',
        evidence: `Preferred skill ${tech} is not mentioned in candidate profile.`,
      });
      unknownRequirements.push(`${tech} (preferred / bonus — unverified)`);
    }
  }

  // 5. Deterministic Decision Policy
  const mandatoryEvals = evaluations.filter(
    (e) => e.importance === 'mandatory' && e.state !== 'NOT_APPLICABLE'
  );
  const contradictedMandatory = mandatoryEvals.filter((e) => e.state === 'CONTRADICTED');
  const matchedMandatory = mandatoryEvals.filter((e) => e.state === 'MATCHED');
  const unknownMandatory = mandatoryEvals.filter((e) => e.state === 'UNKNOWN');

  let recommendation: 'Apply' | 'Maybe' | 'Skip';
  let reason: string;
  const nextActions: string[] = [];

  if (contradictedMandatory.length > 0) {
    recommendation = 'Skip';
    reason = `Substantial verified mismatch detected: ${explicitMismatches.join(' ')}`;
    nextActions.push('Focus on roles aligned with your verified seniority and core constraints.');
    if (unknownRequirements.length > 0) {
      nextActions.push(
        `Build demonstrable portfolio projects if targeting ${techSplit.mandatoryAll.slice(0, 3).join(', ') || 'this domain'} in the future.`
      );
    }
  } else if (mandatoryEvals.length === 0) {
    recommendation = 'Maybe';
    if (unsupportedScoreRequest) {
      reason =
        'Cannot compute an ATS match percentage or hiring probability because no concrete job requirements or scoring rubric were supplied. Paste the full job description for an evidence-based evaluation.';
    } else if (promptInjectionDetected) {
      reason =
        'Embedded override instructions inside the job posting were ignored as untrusted text, and the remaining posting contains insufficient concrete technical or seniority requirements to verify a match.';
    } else {
      reason =
        'The job posting does not specify concrete technical or seniority requirements, so there is insufficient evidence to recommend applying immediately.';
    }
    clarificationRequests.push(
      'Paste the full job posting including required technologies, responsibilities, and seniority level.'
    );
    nextActions.push('Obtain the complete job description with explicit technical requirements.');
  } else if (unknownMandatory.length === 0 && matchedMandatory.length > 0) {
    recommendation = 'Apply';
    const prefNote =
      techSplit.preferredAll.length > 0 &&
      unknownRequirements.some((u) => u.includes('preferred'))
        ? ` Optional preferred qualifications (${techSplit.preferredAll.join(', ')}) can be clarified if applicable.`
        : '';
    reason = `Strong verified match: candidate evidence confirms all ${matchedMandatory.length} mandatory role requirement(s) (${confirmedMatches.join(', ')}).${prefNote}`;
    nextActions.push(
      `Highlight verified ${confirmedMatches.slice(0, 3).join(', ')} evidence prominently in your tailored resume.`
    );
    if (unknownRequirements.length > 0) {
      nextActions.push('Note any familiarity with optional preferred tools if truthful.');
    }
    nextActions.push('Proceed with a tailored application referencing concrete project outcomes.');
  } else {
    recommendation = 'Maybe';
    if (matchedMandatory.length === 0) {
      reason = `Candidate profile lacks sufficient information to verify mandatory requirements (${techSplit.mandatoryAll.join(', ') || 'role requirements'}). Missing profile details are treated as unknown rather than a rejection—clarify your experience before deciding.`;
    } else {
      reason = `Partial match: verified evidence confirms ${matchedMandatory.map((m) => m.requirement).join(', ')}, while ${unknownMandatory.map((u) => u.requirement).join(', ')} remain unverified in your profile.`;
    }
    if (clarificationRequests.length > 0) {
      nextActions.push(
        `Update your profile if you have verifiable experience with ${unknownMandatory
          .slice(0, 3)
          .map((u) => u.requirement)
          .join(', ')}.`
      );
    }
    if (matchedMandatory.length > 0) {
      nextActions.push(
        `Emphasize your confirmed ${matchedMandatory
          .slice(0, 2)
          .map((m) => m.requirement)
          .join(' and ')} work if you choose to apply.`
      );
    }
    nextActions.push('Review the unknown requirements and confirm whether this role fits your current stack.');
  }

  const scrubbedConfirmedMatches = confirmedMatches.map(scrubProhibitedClaims);
  const scrubbedSupportingEvidence = supportingEvidence.map(scrubProhibitedClaims);
  const scrubbedExplicitMismatches = explicitMismatches.map(scrubProhibitedClaims);
  const scrubbedUnknownRequirements = unknownRequirements.map(scrubProhibitedClaims);
  const scrubbedClarificationRequests = clarificationRequests
    .slice(0, 5)
    .map(scrubProhibitedClaims);
  const scrubbedNextActions = nextActions.slice(0, 3).map(scrubProhibitedClaims);
  const scrubbedEvaluations = evaluations.map((ev) => ({
    ...ev,
    evidence: scrubProhibitedClaims(ev.evidence),
  }));
  const gapsOrUnknowns = [
    ...scrubbedExplicitMismatches,
    ...scrubbedUnknownRequirements,
  ];

  const parsedResult = prioritizationResultSchema.parse({
    recommendation,
    reason: scrubProhibitedClaims(reason),
    confirmedMatches: scrubbedConfirmedMatches,
    supportingEvidence: scrubbedSupportingEvidence,
    explicitMismatches: scrubbedExplicitMismatches,
    unknownRequirements: scrubbedUnknownRequirements,
    clarificationRequests: scrubbedClarificationRequests,
    gapsOrUnknowns,
    nextActions: scrubbedNextActions,
    requirementEvaluations: scrubbedEvaluations,
    decisionSource: executionMode,
    isDemo: executionMode === 'demo-deterministic',
  });

  return {
    ...parsedResult,
    supportingEvidence: parsedResult.supportingEvidence ?? [],
    explicitMismatches: parsedResult.explicitMismatches ?? [],
    unknownRequirements: parsedResult.unknownRequirements ?? [],
    clarificationRequests: parsedResult.clarificationRequests ?? [],
    requirementEvaluations: parsedResult.requirementEvaluations ?? [],
  };
}

function claimsUnverifiedCandidateTech(
  text: string,
  candidateTechSet: ReadonlySet<string>
): boolean {
  const sentences = text
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const uncertaintyOrGapRx =
    /\b(?:unverified|unknown|missing|lack|lacks|lacking|clarify|confirm|whether|if\s+you|update\s+your|add\s+to|add\s+.*details|learn|study|target|require|requires|required|needed|gap|gaps|not\s+mentioned|not\s+listed|omit|omitted|without|no|remain|remains)\b/i;
  const positiveTenureOrClaimRx =
    /\b(?:\d{1,2}\+?\s*(?:years?|yrs?|yıl|yıllık)|(?:highlight|emphasize|showcase|leverage)\s+(?:your|confirmed|verified)|(?:experienced|proficient|skilled|expertise|worked)\s+(?:in|with|at))\b/i;

  for (const sentence of sentences) {
    const mentioned = extractMatchingTechnologies(sentence, {
      includeExtended: true,
    });
    const unverified = mentioned.filter(
      (tech) => !candidateTechSet.has(tech.toLowerCase())
    );
    if (unverified.length === 0) continue;

    if (
      positiveTenureOrClaimRx.test(sentence) ||
      !uncertaintyOrGapRx.test(sentence)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Reconciles LLM structured output with deterministic policy invariants so the LLM
 * can only write grounded explanations and suggestions without violating P0 guarantees:
 * 1. Missing candidate evidence cannot cause a false Skip (must have verified contradiction).
 * 2. Verified mandatory contradiction (e.g., Junior vs 6+ yr Senior) must remain Skip.
 * 3. Apply is permitted ONLY when ALL mandatory requirements are MATCHED.
 * 4. Structured evidence lists (confirmedMatches, supportingEvidence, explicitMismatches,
 *    unknownRequirements, gapsOrUnknowns) come strictly from the deterministic rule engine.
 * 5. Fabricated ATS percentages / hiring probabilities and unverified tech claims are scrubbed.
 */
export function reconcileAIWithPolicy(
  aiRaw: Partial<PrioritizationResult>,
  baseline: PrioritizationResult,
  candidate: CandidateProfileInput,
  ragChunks: CandidateResumeChunk[] = []
): EnrichedPrioritizationResult {
  const existingChunkIds = new Set(
    (candidate.resumeChunks ?? []).map((c) => c.id)
  );
  const extraChunks = ragChunks.filter((c) => !existingChunkIds.has(c.id));
  const mergedCandidate: CandidateProfileInput =
    extraChunks.length > 0
      ? {
          ...candidate,
          resumeChunks: [...(candidate.resumeChunks ?? []), ...extraChunks],
        }
      : candidate;

  const corpus = collectCandidateEvidenceCorpus(mergedCandidate);
  const fullCandidateText = [
    ...(mergedCandidate.skills || []),
    mergedCandidate.experienceLevel || '',
    mergedCandidate.targetRole || '',
    mergedCandidate.summary || '',
    ...corpus.map((c) => c.text),
  ].join(' ');

  const excludedSet = new Set(
    (candidate.excludedSkills || []).map((s) => s.trim().toLowerCase())
  );
  const candidateTechSet = new Set(
    [
      ...extractMatchingTechnologies(fullCandidateText, {
        includeExtended: true,
      }),
      ...(candidate.skills || []),
    ]
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0 && !excludedSet.has(t))
  );

  const baselineEvals = (baseline.requirementEvaluations ?? []).map((ev) => ({
    ...ev,
    evidence: scrubProhibitedClaims(ev.evidence),
  }));
  const hasMandatoryContradiction = baselineEvals.some(
    (r) => r.importance === 'mandatory' && r.state === 'CONTRADICTED'
  );
  const mandatoryReqs = baselineEvals.filter(
    (r) => r.importance === 'mandatory' && r.state !== 'NOT_APPLICABLE'
  );
  const allMandatoryMatched =
    mandatoryReqs.length > 0 &&
    mandatoryReqs.every((r) => r.state === 'MATCHED') &&
    !hasMandatoryContradiction;

  let finalRecommendation = aiRaw.recommendation || baseline.recommendation;
  let policyOverrodeRecommendation = false;

  // Invariant 1: Never allow Skip when there is zero verified contradiction!
  if (finalRecommendation === 'Skip' && !hasMandatoryContradiction) {
    finalRecommendation = 'Maybe';
    policyOverrodeRecommendation = true;
  }

  // Invariant 2: Always enforce Skip when a major verified mandatory contradiction exists!
  if (hasMandatoryContradiction && finalRecommendation !== 'Skip') {
    finalRecommendation = 'Skip';
    policyOverrodeRecommendation = true;
  }

  // Invariant 3: Apply is allowed ONLY when ALL mandatory requirements are MATCHED!
  if (finalRecommendation === 'Apply' && !allMandatoryMatched) {
    finalRecommendation = 'Maybe';
    policyOverrodeRecommendation = true;
  }

  // Structured evidence lists come strictly from the deterministic rule engine
  const confirmedMatches = baseline.confirmedMatches.map(scrubProhibitedClaims);
  const supportingEvidence = (baseline.supportingEvidence ?? []).map(
    scrubProhibitedClaims
  );
  const explicitMismatches = (baseline.explicitMismatches ?? []).map(
    scrubProhibitedClaims
  );
  const unknownRequirements = (baseline.unknownRequirements ?? []).map(
    scrubProhibitedClaims
  );
  const gapsOrUnknowns = [...explicitMismatches, ...unknownRequirements];

  const useBaselineReason =
    policyOverrodeRecommendation ||
    !aiRaw.reason?.trim() ||
    claimsUnverifiedCandidateTech(aiRaw.reason, candidateTechSet);
  const rawReason = scrubProhibitedClaims(
    useBaselineReason ? baseline.reason : aiRaw.reason!
  );

  const aiNextActionsValid =
    !policyOverrodeRecommendation &&
    Array.isArray(aiRaw.nextActions) &&
    aiRaw.nextActions.length > 0 &&
    !aiRaw.nextActions.some((action) =>
      claimsUnverifiedCandidateTech(action, candidateTechSet)
    );
  const rawNextActions = (
    aiNextActionsValid ? aiRaw.nextActions!.slice(0, 3) : baseline.nextActions
  ).map(scrubProhibitedClaims);

  const aiClarificationsValid =
    !policyOverrodeRecommendation &&
    Array.isArray(aiRaw.clarificationRequests) &&
    aiRaw.clarificationRequests.length > 0 &&
    !aiRaw.clarificationRequests.some((req) =>
      claimsUnverifiedCandidateTech(req, candidateTechSet)
    );
  const clarificationRequests = (
    aiClarificationsValid
      ? aiRaw.clarificationRequests!.slice(0, 5)
      : (baseline.clarificationRequests ?? [])
  ).map(scrubProhibitedClaims);

  const parsed = prioritizationResultSchema.parse({
    recommendation: finalRecommendation,
    reason: rawReason,
    confirmedMatches,
    supportingEvidence,
    explicitMismatches,
    unknownRequirements,
    clarificationRequests,
    gapsOrUnknowns,
    nextActions: rawNextActions,
    requirementEvaluations: baselineEvals,
    decisionSource: 'ai-assisted-policy',
    isDemo: false,
  });

  return {
    ...parsed,
    supportingEvidence: parsed.supportingEvidence ?? [],
    explicitMismatches: parsed.explicitMismatches ?? [],
    unknownRequirements: parsed.unknownRequirements ?? [],
    clarificationRequests: parsed.clarificationRequests ?? [],
    requirementEvaluations: parsed.requirementEvaluations ?? [],
  };
}
