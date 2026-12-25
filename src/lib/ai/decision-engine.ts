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
  if (/\bless\s+than\s+(?:one|1)\s+year\b/i.test(combined)) {
    return 0.5;
  }
  const monthsMatch = combined.match(/\b(\d{1,2})\s*(?:months?|aylık|ay)\b/i);
  if (monthsMatch?.[1]) {
    const months = Number.parseInt(monthsMatch[1], 10);
    if (!Number.isNaN(months) && months < 24) {
      return Number((months / 12).toFixed(2));
    }
  }
  if (/\b(?:first[-\s]+year\s+student|undergraduate\s+student|yeni\s+mezun|recent\s+graduate)\b/i.test(combined)) {
    return 0.5;
  }

  const yearsMatch = combined.match(/\b(\d{1,2})\+?\s*(?:years?|yrs?|yıl)\b/i);
  if (yearsMatch?.[1]) {
    const yrs = Number.parseInt(yearsMatch[1], 10);
    if (!Number.isNaN(yrs)) return yrs;
  }

  const seniority = normalizeCandidateSeniority(profile);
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
    .replace(/\b\d{1,3}(?:\.\d+)?\s*%\s*(?:ats\s*)?(?:match|fit|compatible|compatibility|score|uyum|uyumlu)\b/gi, 'qualitative evidence alignment')
    .replace(/\b\d{1,3}(?:\.\d+)?\s*%\s*(?:chance|probability|likelihood)\s+of\s+(?:interview|hiring|getting\s+hired|being\s+hired)\b/gi, 'uncertain outcome')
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

  const gapsOrUnknowns = [...explicitMismatches, ...unknownRequirements];

  const parsedResult = prioritizationResultSchema.parse({
    recommendation,
    reason: scrubProhibitedClaims(reason),
    confirmedMatches,
    supportingEvidence,
    explicitMismatches,
    unknownRequirements,
    clarificationRequests: clarificationRequests.slice(0, 5),
    gapsOrUnknowns,
    nextActions: nextActions.slice(0, 3),
    requirementEvaluations: evaluations,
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

/**
 * Reconciles LLM structured output with deterministic policy invariants so the LLM
 * can enrich explanations without ever violating P0 safety & fairness guarantees:
 * 1. Missing candidate evidence cannot cause a false Skip (must have verified contradiction).
 * 2. Verified mandatory contradiction (e.g., Junior vs 6+ yr Senior) must remain Skip.
 * 3. Prompt-injection or requirement-free inputs cannot be coerced into Apply.
 * 4. Hallucinated skills not grounded in candidate corpus are filtered out of confirmedMatches.
 * 5. Fabricated ATS percentages / hiring probabilities are scrubbed.
 */
export function reconcileAIWithPolicy(
  aiRaw: Partial<PrioritizationResult>,
  baseline: PrioritizationResult,
  candidate: CandidateProfileInput
): EnrichedPrioritizationResult {
  const corpus = collectCandidateEvidenceCorpus(candidate);
  const fullCandidateText = [
    ...(candidate.skills || []),
    candidate.experienceLevel || '',
    candidate.targetRole || '',
    candidate.summary || '',
    ...corpus.map((c) => c.text),
  ]
    .join(' ')
    .toLowerCase();

  const baselineEvals = baseline.requirementEvaluations ?? [];
  const hasMandatoryContradiction = baselineEvals.some(
    (r) => r.importance === 'mandatory' && r.state === 'CONTRADICTED'
  );
  const mandatoryReqs = baselineEvals.filter(
    (r) => r.importance === 'mandatory' && r.state !== 'NOT_APPLICABLE'
  );
  const matchedMandatoryCount = mandatoryReqs.filter((r) => r.state === 'MATCHED').length;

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

  // Invariant 3: Never allow Apply when 0 mandatory requirements were matched!
  if (
    finalRecommendation === 'Apply' &&
    matchedMandatoryCount === 0 &&
    baseline.recommendation !== 'Apply'
  ) {
    finalRecommendation = 'Maybe';
    policyOverrodeRecommendation = true;
  }

  // Filter confirmedMatches against known taxonomy hallucinations
  const rawMatches = Array.isArray(aiRaw.confirmedMatches)
    ? aiRaw.confirmedMatches
    : baseline.confirmedMatches;

  const verifiedMatches = rawMatches.filter((item) => {
    for (const tax of TECH_TAXONOMY) {
      if (tax.patterns.some((rx) => rx.test(item))) {
        return tax.patterns.some((rx) => rx.test(fullCandidateText));
      }
    }
    return true;
  });

  const mergedMatches =
    verifiedMatches.length > 0 ? verifiedMatches : baseline.confirmedMatches;

  const rawReason =
    policyOverrodeRecommendation || !aiRaw.reason?.trim()
      ? baseline.reason
      : scrubProhibitedClaims(aiRaw.reason);

  const rawNextActions =
    Array.isArray(aiRaw.nextActions) && aiRaw.nextActions.length > 0
      ? aiRaw.nextActions.slice(0, 3)
      : baseline.nextActions;

  const explicitMismatches =
    Array.isArray(aiRaw.explicitMismatches) && aiRaw.explicitMismatches.length > 0
      ? aiRaw.explicitMismatches
      : (baseline.explicitMismatches ?? []);

  const unknownRequirements =
    Array.isArray(aiRaw.unknownRequirements) && aiRaw.unknownRequirements.length > 0
      ? aiRaw.unknownRequirements
      : (baseline.unknownRequirements ?? []);

  const gapsOrUnknowns =
    Array.isArray(aiRaw.gapsOrUnknowns) &&
    aiRaw.gapsOrUnknowns.length > 0 &&
    !policyOverrodeRecommendation
      ? aiRaw.gapsOrUnknowns
      : [...explicitMismatches, ...unknownRequirements];

  const parsed = prioritizationResultSchema.parse({
    recommendation: finalRecommendation,
    reason: rawReason,
    confirmedMatches: mergedMatches,
    supportingEvidence:
      Array.isArray(aiRaw.supportingEvidence) && aiRaw.supportingEvidence.length > 0
        ? aiRaw.supportingEvidence
        : (baseline.supportingEvidence ?? []),
    explicitMismatches,
    unknownRequirements,
    clarificationRequests:
      Array.isArray(aiRaw.clarificationRequests) && aiRaw.clarificationRequests.length > 0
        ? aiRaw.clarificationRequests
        : (baseline.clarificationRequests ?? []),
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
