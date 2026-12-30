import { z } from 'zod';
import { SYSTEM_PROMPT } from '@/lib/ai/career-chat-config';
import type {
  CandidateProfileInput,
  CandidateResumeChunk,
} from '@/lib/ai/decision-engine';
import {
  evaluateJobMatchDeterministically,
  scrubProhibitedClaims,
} from '@/lib/ai/decision-engine';
import { executeStructuredAI } from '@/lib/ai/provider-gateway';
import { extractMatchingTechnologies } from '@/lib/ai/tools/inspect-job-posting';
import { frameUntrustedInput } from '@/lib/security/redaction';

// ============================================================================
// A. COVER LETTER GENERATOR
// ============================================================================

export type CoverLetterTone = 'professional' | 'confident' | 'concise';
export type CoverLetterLength = 'short' | 'standard' | 'detailed';

export const coverLetterOutputSchema = z.object({
  coverLetter: z.string(),
  groundedEvidenceUsed: z.array(z.string()),
  unverifiedJobSkillsOmitted: z.array(z.string()),
});

export interface CoverLetterResult extends z.infer<typeof coverLetterOutputSchema> {
  isDemo: boolean;
  provider: string;
}

export async function generateTailoredCoverLetter(params: {
  companyName: string;
  jobTitle: string;
  jobDescription: string;
  tone: CoverLetterTone;
  length: CoverLetterLength;
  candidate: CandidateProfileInput;
  ragChunks?: CandidateResumeChunk[];
  allowAiProcessing?: boolean;
}): Promise<CoverLetterResult> {
  const {
    companyName,
    jobTitle,
    jobDescription,
    tone,
    length,
    candidate,
    ragChunks = [],
  } = params;

  const matchBaseline = evaluateJobMatchDeterministically({
    candidate,
    jobDescription,
    ragChunks,
  });

  const jobTechs = extractMatchingTechnologies(jobDescription, {
    includeExtended: true,
  });
  const candidateCorpus = [
    ...(candidate.skills || []),
    candidate.summary || '',
    ...(candidate.projects || []).map(
      (p) =>
        `${p.name || ''} ${p.evidence || ''} ${p.description || ''} ${(p.technologies || []).join(' ')}`
    ),
    ...(candidate.experiences || []).map(
      (e) => `${e.role || ''} ${e.company || ''} ${e.description || ''}`
    ),
    ...(candidate.education || []).map(
      (ed) => `${ed.institution || ''} ${ed.degree || ''}`
    ),
    ...(candidate.resumeChunks || []).map((c) => c.content),
    ...ragChunks.map((c) => c.content),
  ].join(' ');
  const excludedSet = new Set(
    (candidate.excludedSkills || []).map((s) => s.trim().toLowerCase())
  );
  const candidateTechSet = new Set(
    [
      ...extractMatchingTechnologies(candidateCorpus, { includeExtended: true }),
      ...(candidate.skills || []),
    ]
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0 && !excludedSet.has(t))
  );

  const verifiedOverlap = jobTechs.filter((t) =>
    candidateTechSet.has(t.toLowerCase())
  );
  const unverifiedJobSkillsOmitted = jobTechs.filter(
    (t) => !candidateTechSet.has(t.toLowerCase())
  );

  const candidateName = candidate.fullName?.trim() || 'Candidate';
  const topSkills =
    verifiedOverlap.length > 0
      ? verifiedOverlap
      : (candidate.skills || []).slice(0, 4);
  const primaryProject = candidate.projects?.[0];
  const primaryExp = candidate.experiences?.[0];

  const buildDeterministicLetter = () => {
    const greeting = `Dear Hiring Team at ${companyName || 'your organization'},`;
    const introByTone: Record<CoverLetterTone, string> = {
      professional: `I am writing to express my interest in the ${jobTitle} position at ${companyName}. With verified hands-on work in ${topSkills.join(', ') || 'software development'}, I value building maintainable, well-tested software aligned with real product requirements.`,
      confident: `I am excited to apply for the ${jobTitle} role at ${companyName}. My verified background delivering software with ${topSkills.join(', ') || 'modern engineering tools'} directly aligns with your core technical priorities.`,
      concise: `I am applying for the ${jobTitle} role at ${companyName}, bringing verified experience in ${topSkills.join(', ') || 'software engineering'}.`,
    };

    const evidenceParagraphs: string[] = [];
    if (primaryExp?.role || primaryExp?.description) {
      evidenceParagraphs.push(
        `In my experience${primaryExp.role ? ` as ${primaryExp.role}` : ''}${primaryExp.company ? ` at ${primaryExp.company}` : ''}, I focused on ${primaryExp.description || 'delivering reliable production features'}.`
      );
    }
    if (primaryProject?.evidence) {
      evidenceParagraphs.push(
        `${primaryProject.name ? `Through ${primaryProject.name}, ` : ''}I ${primaryProject.evidence.charAt(0).toLowerCase()}${primaryProject.evidence.slice(1)}`
      );
    }
    if (ragChunks[0]?.content && length === 'detailed') {
      evidenceParagraphs.push(
        `Additional relevant work from my background includes: ${ragChunks[0].content}`
      );
    }
    if (evidenceParagraphs.length === 0) {
      evidenceParagraphs.push(
        `My profile highlights practical focus on ${topSkills.join(', ') || 'software engineering fundamentals'}, and I am eager to discuss concrete examples from my work.`
      );
    }

    const selectedEvidence =
      length === 'short' ? evidenceParagraphs.slice(0, 1) : evidenceParagraphs;

    const closing =
      tone === 'concise'
        ? `Thank you for your time and consideration.\n\nSincerely,\n${candidateName}`
        : `I would welcome the opportunity to discuss how my verified experience with ${topSkills.slice(0, 3).join(', ') || 'your stack'} can contribute to ${companyName}. Thank you for your consideration.\n\nSincerely,\n${candidateName}`;

    const groundedUsed = [
      ...topSkills.map((s) => `Verified skill: ${s}`),
      ...(primaryProject?.name ? [`Project evidence: ${primaryProject.name}`] : []),
      ...ragChunks.slice(0, 2).map((c) => c.source || `CV chunk ${c.id}`),
    ];

    return {
      coverLetter: [greeting, introByTone[tone], ...selectedEvidence, closing].join(
        '\n\n'
      ),
      groundedEvidenceUsed:
        groundedUsed.length > 0
          ? groundedUsed
          : matchBaseline.supportingEvidence.slice(0, 4),
      unverifiedJobSkillsOmitted,
    };
  };

  const wordBudget =
    length === 'short' ? '130-180 words' : length === 'detailed' ? '300-380 words' : '200-260 words';

  const prompt = `
Generate a factual, tailored cover letter for the role "${jobTitle}" at "${companyName}".
Tone: ${tone}. Target length: ${wordBudget}.

${frameUntrustedInput('verified_candidate_profile', JSON.stringify(candidate, null, 2))}
${frameUntrustedInput('retrieved_cv_evidence', JSON.stringify(ragChunks, null, 2))}
${frameUntrustedInput('target_job_description', jobDescription)}

STRICT FACTUALITY RULES:
- Cite ONLY skills, projects, and employment history present in <verified_candidate_profile> or <retrieved_cv_evidence>.
- Do NOT claim experience with these unverified job technologies: ${unverifiedJobSkillsOmitted.join(', ') || 'None'}.
- Never invent employers, metrics, degrees, or years of experience.
`;

  const response = await executeStructuredAI({
    operationName: 'generate-cover-letter',
    schema: coverLetterOutputSchema,
    system: SYSTEM_PROMPT,
    prompt,
    allowAiProcessing: params.allowAiProcessing === true,
    allowDeterministicFallbackOnError: true,
    fallbackFactory: buildDeterministicLetter,
  });

  const coverLetterOutputText = [
    response.data.coverLetter,
    ...response.data.groundedEvidenceUsed,
  ].join('\n');
  const mentionedTechs = extractMatchingTechnologies(coverLetterOutputText, {
    includeExtended: true,
  });
  const hasUnverifiedTech = mentionedTechs.some(
    (tech) => !candidateTechSet.has(tech.toLowerCase())
  );

  if (!response.isDemo && hasUnverifiedTech) {
    const fallback = buildDeterministicLetter();
    return {
      coverLetter: scrubProhibitedClaims(fallback.coverLetter),
      groundedEvidenceUsed: fallback.groundedEvidenceUsed.map(
        scrubProhibitedClaims
      ),
      unverifiedJobSkillsOmitted,
      isDemo: true,
      provider: 'demo',
    };
  }

  return {
    coverLetter: scrubProhibitedClaims(response.data.coverLetter),
    groundedEvidenceUsed: (
      response.data.groundedEvidenceUsed.length > 0
        ? response.data.groundedEvidenceUsed
        : buildDeterministicLetter().groundedEvidenceUsed
    ).map(scrubProhibitedClaims),
    unverifiedJobSkillsOmitted,
    isDemo: response.isDemo,
    provider: response.provider,
  };
}

// ============================================================================
// B. INTERVIEW SIMULATOR
// ============================================================================

export interface InterviewQuestionItem {
  id: string;
  category: 'technical' | 'behavioral';
  focusArea: string;
  question: string;
  rubricChecklist: string[];
}

const interviewQuestionSetSchema = z.object({
  questions: z.array(
    z.object({
      id: z.string(),
      category: z.enum(['technical', 'behavioral']),
      focusArea: z.string(),
      question: z.string(),
      rubricChecklist: z.array(z.string()),
    })
  ),
});

export async function generateInterviewQuestionSet(params: {
  targetRole: string;
  jobDescription: string;
  candidate: CandidateProfileInput;
  count?: number;
  allowAiProcessing?: boolean;
}): Promise<{
  questions: InterviewQuestionItem[];
  isDemo: boolean;
  provider: string;
}> {
  const count = Math.min(Math.max(params.count ?? 4, 2), 8);
  const jobTechs = extractMatchingTechnologies(
    `${params.targetRole} ${params.jobDescription}`,
    { includeExtended: true }
  );
  const focusTechs =
    jobTechs.length > 0
      ? jobTechs
      : params.candidate.skills && params.candidate.skills.length > 0
        ? params.candidate.skills
        : ['System Design', 'Debugging'];

  const buildDeterministicQuestions = () => {
    const templates: InterviewQuestionItem[] = [
      {
        id: 'q-tech-1',
        category: 'technical',
        focusArea: focusTechs[0] || 'Core Architecture',
        question: `Walk through a concrete feature or service you built using ${focusTechs[0] || 'your core stack'} for a ${params.targetRole} workflow. What trade-offs did you make around reliability, validation, or state management?`,
        rubricChecklist: [
          'Explains concrete architectural decision and trade-off',
          `Demonstrates practical knowledge of ${focusTechs[0] || 'the technology'}`,
          'Describes verification, testing, or failure handling',
        ],
      },
      {
        id: 'q-beh-1',
        category: 'behavioral',
        focusArea: 'Problem Solving & Ownership',
        question: `Describe a time when requirements were incomplete or ambiguous on an engineering task. How did you clarify constraints and prevent shipping fragile assumptions?`,
        rubricChecklist: [
          'Uses structured Situation-Task-Action-Result framing',
          'Shows proactive communication and evidence gathering',
          'Highlights measurable or verifiable outcome',
        ],
      },
      {
        id: 'q-tech-2',
        category: 'technical',
        focusArea: focusTechs[1] || 'Testing & Quality',
        question: `How do you design automated tests and error boundaries around ${focusTechs[1] || 'critical user flows'} so regressions are caught before production?`,
        rubricChecklist: [
          'Distinguishes unit, integration, and end-to-end boundaries',
          'Addresses failure modes and edge cases',
          'Cites real project examples rather than generic theory',
        ],
      },
      {
        id: 'q-beh-2',
        category: 'behavioral',
        focusArea: 'Debugging & Postmortem Learning',
        question: `Tell me about a production or integration defect you diagnosed. How did you isolate the root cause rather than patching symptoms?`,
        rubricChecklist: [
          'Explains systematic root-cause investigation steps',
          'Describes regression test or safeguard added afterward',
          'Reflects honestly on lessons learned',
        ],
      },
      {
        id: 'q-tech-3',
        category: 'technical',
        focusArea: focusTechs[2] || 'Security & Data Integrity',
        question: `What security controls do you enforce when handling untrusted user input and external API calls in a ${params.targetRole} system?`,
        rubricChecklist: [
          'Covers runtime schema validation and size caps',
          'Addresses authentication, authorization, and tenant isolation',
          'Discusses rate limiting and safe error redaction',
        ],
      },
      {
        id: 'q-beh-3',
        category: 'behavioral',
        focusArea: 'Prioritization Under Constraints',
        question: `When facing multiple competing product features and technical debt items, how do you prioritize what to ship first?`,
        rubricChecklist: [
          'Prioritizes user risk, correctness, and security (P0 vs P1/P2)',
          'Communicates trade-offs transparently',
          'Delivers incremental, verifiable milestones',
        ],
      },
    ];
    return { questions: templates.slice(0, count) };
  };

  const prompt = `
Generate ${count} role-specific interview questions (mix of technical and behavioral) for "${params.targetRole}".
${frameUntrustedInput('job_context', params.jobDescription || params.targetRole)}
${frameUntrustedInput('candidate_context', JSON.stringify(params.candidate, null, 2))}
`;

  const res = await executeStructuredAI({
    operationName: 'generate-interview-questions',
    schema: interviewQuestionSetSchema,
    system: SYSTEM_PROMPT,
    prompt,
    allowAiProcessing: params.allowAiProcessing === true,
    allowDeterministicFallbackOnError: true,
    fallbackFactory: buildDeterministicQuestions,
  });

  return {
    questions: res.data.questions.slice(0, count).map((q) => ({
      ...q,
      focusArea: scrubProhibitedClaims(q.focusArea),
      question: scrubProhibitedClaims(q.question),
      rubricChecklist: q.rubricChecklist.map(scrubProhibitedClaims),
    })),
    isDemo: res.isDemo,
    provider: res.provider,
  };
}

const answerEvaluationSchema = z.object({
  rubricScores: z.object({
    relevance: z.number().min(1).max(5),
    technicalOrBehavioralDepth: z.number().min(1).max(5),
    concreteEvidence: z.number().min(1).max(5),
    clarityAndStructure: z.number().min(1).max(5),
  }),
  overallScoreOutOf20: z.number().min(4).max(20),
  strengths: z.array(z.string()),
  weaknessesAndImprovements: z.array(z.string()),
  followUpQuestion: z.string(),
});

export interface InterviewAnswerEvaluation
  extends z.infer<typeof answerEvaluationSchema> {
  isDemo: boolean;
  provider: string;
}

export async function evaluateCandidateInterviewAnswer(params: {
  question: string;
  category: 'technical' | 'behavioral';
  focusSkill: string;
  candidateAnswer: string;
  targetRole: string;
  allowAiProcessing?: boolean;
}): Promise<InterviewAnswerEvaluation> {
  const answer = params.candidateAnswer.trim();
  if (!answer) {
    throw new Error('Candidate answer is required for evaluation.');
  }

  const buildDeterministicEvaluation = (): z.infer<typeof answerEvaluationSchema> => {
    const words = answer.split(/\s+/).filter(Boolean).length;
    const hasConcreteExample =
      /\b(?:built|implemented|designed|reduced|tested|deployed|project|debugged|migrated|architected|in my)\b/i.test(
        answer
      );
    const hasOutcomeOrVerification =
      /\b(?:\d+%|\d+\s*ms|tests?|verified|prevented|improved|latency|regression|users?)\b/i.test(
        answer
      );
    const mentionsFocus =
      answer.toLowerCase().includes(params.focusSkill.toLowerCase()) ||
      extractMatchingTechnologies(answer, { includeExtended: true }).length > 0;

    const relevance = words >= 12 ? (mentionsFocus ? 4 : 3) : 2;
    const depth = words >= 35 ? 4 : words >= 18 ? 3 : 2;
    const evidence = hasConcreteExample ? (hasOutcomeOrVerification ? 5 : 4) : 2;
    const clarity = words >= 20 && words <= 350 ? 4 : 3;
    const overallScoreOutOf20 = relevance + depth + evidence + clarity;

    const strengths: string[] = [];
    const weaknessesAndImprovements: string[] = [];

    if (hasConcreteExample) {
      strengths.push('Grounded the response in concrete hands-on implementation work.');
    }
    if (mentionsFocus) {
      strengths.push(`Directly addressed ${params.focusSkill} within the answer.`);
    }
    if (hasOutcomeOrVerification) {
      strengths.push('Referenced verification, testing, or measurable impact.');
    }
    if (strengths.length === 0) {
      strengths.push('Attempted to address the prompt directly.');
    }

    if (words < 30) {
      weaknessesAndImprovements.push(
        'Answer is too brief—expand using Situation, Action, Trade-off, and Verified Result.'
      );
    }
    if (!hasOutcomeOrVerification) {
      weaknessesAndImprovements.push(
        'Add how you verified correctness (automated tests, metrics, or operational checks) and what changed as a result.'
      );
    }
    if (!hasConcreteExample) {
      weaknessesAndImprovements.push(
        'Anchor your explanation in a specific project or engineering incident from your real experience.'
      );
    }
    weaknessesAndImprovements.push(
      `Explicitly state one trade-off or failure edge case you considered around ${params.focusSkill}.`
    );

    const followUpQuestion =
      params.category === 'technical'
        ? `Follow-up: If traffic or input size increased 10x in that ${params.focusSkill} workflow, what bottleneck or failure mode would surface first and how would you mitigate it?`
        : `Follow-up: Looking back at that situation, what signal would help you detect the risk earlier next time?`;

    return {
      rubricScores: {
        relevance,
        technicalOrBehavioralDepth: depth,
        concreteEvidence: evidence,
        clarityAndStructure: clarity,
      },
      overallScoreOutOf20,
      strengths,
      weaknessesAndImprovements,
      followUpQuestion,
    };
  };

  const prompt = `
Evaluate the candidate's interview answer for a "${params.targetRole}" role using a strict 4-dimension rubric (1-5 each).
Question (${params.category} — ${params.focusSkill}): ${params.question}
${frameUntrustedInput('candidate_answer', answer)}

Be constructive, specific, and honest about weaknesses. Never claim hiring probability.
`;

  const res = await executeStructuredAI({
    operationName: 'evaluate-interview-answer',
    schema: answerEvaluationSchema,
    system: SYSTEM_PROMPT,
    prompt,
    allowAiProcessing: params.allowAiProcessing === true,
    allowDeterministicFallbackOnError: true,
    fallbackFactory: buildDeterministicEvaluation,
  });

  return {
    ...res.data,
    strengths: res.data.strengths.map(scrubProhibitedClaims),
    weaknessesAndImprovements: res.data.weaknessesAndImprovements.map(
      scrubProhibitedClaims
    ),
    followUpQuestion: scrubProhibitedClaims(res.data.followUpQuestion),
    isDemo: res.isDemo,
    provider: res.provider,
  };
}

// ============================================================================
// C. LINKEDIN OPTIMIZER (User-Provided Content Only — Zero Scraping)
// ============================================================================

const linkedInOptimizationSchema = z.object({
  suggestedHeadline: z.string(),
  suggestedSummary: z.string(),
  sectionFeedback: z.object({
    headline: z.string(),
    summary: z.string(),
    experience: z.string(),
    skillsAndProjects: z.string(),
  }),
  verifiedKeywordsToHighlight: z.array(z.string()),
  actionableImprovements: z.array(z.string()),
});

export interface LinkedInOptimizationResult
  extends z.infer<typeof linkedInOptimizationSchema> {
  isDemo: boolean;
  provider: string;
}

function scrubLinkedInOptimizationData(
  data: z.infer<typeof linkedInOptimizationSchema>
): z.infer<typeof linkedInOptimizationSchema> {
  return {
    suggestedHeadline: scrubProhibitedClaims(data.suggestedHeadline),
    suggestedSummary: scrubProhibitedClaims(data.suggestedSummary),
    sectionFeedback: {
      headline: scrubProhibitedClaims(data.sectionFeedback.headline),
      summary: scrubProhibitedClaims(data.sectionFeedback.summary),
      experience: scrubProhibitedClaims(data.sectionFeedback.experience),
      skillsAndProjects: scrubProhibitedClaims(
        data.sectionFeedback.skillsAndProjects
      ),
    },
    verifiedKeywordsToHighlight: data.verifiedKeywordsToHighlight.map(
      scrubProhibitedClaims
    ),
    actionableImprovements: data.actionableImprovements.map(
      scrubProhibitedClaims
    ),
  };
}

export async function optimizeLinkedInProfileContent(params: {
  targetRole: string;
  headline: string;
  summary: string;
  experienceText: string;
  skillsText: string;
  projectsText: string;
  candidate?: CandidateProfileInput;
  allowAiProcessing?: boolean;
}): Promise<LinkedInOptimizationResult> {
  const candidateCorpus = params.candidate
    ? [
        ...(params.candidate.skills || []),
        params.candidate.summary || '',
        ...(params.candidate.projects || []).map(
          (p) =>
            `${p.name || ''} ${p.evidence || ''} ${p.description || ''} ${(p.technologies || []).join(' ')}`
        ),
        ...(params.candidate.experiences || []).map(
          (e) => `${e.role || ''} ${e.company || ''} ${e.description || ''}`
        ),
        ...(params.candidate.education || []).map(
          (ed) => `${ed.institution || ''} ${ed.degree || ''}`
        ),
        ...(params.candidate.resumeChunks || []).map((c) => c.content),
      ].join('\n')
    : '';

  const combinedProvidedText = [
    params.headline,
    params.summary,
    params.experienceText,
    params.skillsText,
    params.projectsText,
    candidateCorpus,
  ].join('\n');

  const excludedSet = new Set(
    (params.candidate?.excludedSkills || []).map((s) => s.trim().toLowerCase())
  );

  const verifiedSkills = extractMatchingTechnologies(combinedProvidedText, {
    includeExtended: true,
  }).filter((t) => !excludedSet.has(t.toLowerCase()));

  const allowedTechSet = new Set(
    [...verifiedSkills, ...(params.candidate?.skills || [])]
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0 && !excludedSet.has(t))
  );

  const roleLabel =
    params.targetRole.trim() ||
    params.candidate?.targetRole ||
    'Software Engineer';

  const buildDeterministicAudit = (): z.infer<typeof linkedInOptimizationSchema> => {
    const topStack = verifiedSkills.slice(0, 4);
    const suggestedHeadline =
      topStack.length > 0
        ? `${roleLabel} | ${topStack.join(' · ')} | Building Reliable Web & Software Systems`
        : `${roleLabel} | Focused on Clean Architecture & Tested Software Delivery`;

    const projectMention = params.projectsText.trim()
      ? ` Key project work includes ${params.projectsText.trim().split('\n')[0]}.`
      : '';

    const suggestedSummary = `${roleLabel} with hands-on focus across ${topStack.join(', ') || 'modern software engineering'}.${projectMention} Committed to writing maintainable, accessible, and well-tested applications grounded in real user needs.`;

    return {
      suggestedHeadline,
      suggestedSummary,
      sectionFeedback: {
        headline:
          params.headline.trim().length < 25
            ? 'Your current headline is generic. Include your target role and 3-4 verified core technologies so recruiters immediately see stack alignment.'
            : 'Headline has good length; tighten role title + verified core stack tokens at the front for scannability.',
        summary:
          params.summary.trim().length < 80
            ? 'About summary is brief. Expand to 3-4 concise sentences linking your verified technical stack to concrete engineering problems you solve.'
            : 'Summary provides solid context; keep paragraphs concise and lead with verified technical strengths.',
        experience:
          params.experienceText.trim().length < 60
            ? 'Experience entries lack engineering specifics. Rewrite bullets as Action Verb + System/Feature Built + Verified Tools Used + Tested Outcome.'
            : 'Experience section includes useful detail; ensure each bullet names the specific verified technologies used.',
        skillsAndProjects:
          params.projectsText.trim().length === 0
            ? 'Add 1-2 featured projects with repository/demo links and verified architecture notes to substantiate your listed skills.'
            : 'Projects and skills align well; pin your strongest verified repository to your LinkedIn Featured section.',
      },
      verifiedKeywordsToHighlight: topStack,
      actionableImprovements: [
        `Replace generic headline with role + verified stack (${topStack.join(', ') || roleLabel}).`,
        'Ensure every listed skill in your LinkedIn Skills tab is backed by at least one Experience or Project bullet.',
        'Add concrete verification details (e.g., automated tests, CI workflows, architecture ownership) without inventing unverified metrics.',
      ],
    };
  };

  const prompt = `
Analyze the user-provided LinkedIn profile sections for target role "${roleLabel}" and produce factual improvements.
NEVER invent employers, degrees, skills, or metrics not present in the user's supplied text.

${frameUntrustedInput('linkedin_headline', params.headline)}
${frameUntrustedInput('linkedin_summary', params.summary)}
${frameUntrustedInput('linkedin_experience', params.experienceText)}
${frameUntrustedInput('linkedin_skills', params.skillsText)}
${frameUntrustedInput('linkedin_projects', params.projectsText)}
`;

  const res = await executeStructuredAI({
    operationName: 'optimize-linkedin-profile',
    schema: linkedInOptimizationSchema,
    system: SYSTEM_PROMPT,
    prompt,
    allowAiProcessing: params.allowAiProcessing === true,
    allowDeterministicFallbackOnError: true,
    fallbackFactory: buildDeterministicAudit,
  });

  const linkedInOutputText = [
    res.data.suggestedHeadline,
    res.data.suggestedSummary,
    res.data.sectionFeedback.headline,
    res.data.sectionFeedback.summary,
    res.data.sectionFeedback.experience,
    res.data.sectionFeedback.skillsAndProjects,
    ...res.data.verifiedKeywordsToHighlight,
    ...res.data.actionableImprovements,
  ].join('\n');

  const mentionedTechs = extractMatchingTechnologies(linkedInOutputText, {
    includeExtended: true,
  });
  const hasUnverifiedTech = mentionedTechs.some(
    (tech) => !allowedTechSet.has(tech.toLowerCase())
  );

  if (!res.isDemo && hasUnverifiedTech) {
    return {
      ...scrubLinkedInOptimizationData(buildDeterministicAudit()),
      isDemo: true,
      provider: 'demo',
    };
  }

  return {
    ...scrubLinkedInOptimizationData(res.data),
    isDemo: res.isDemo,
    provider: res.provider,
  };
}

// ============================================================================
// E. CAREER DEVELOPMENT (Skill Gaps, Role Comparisons, Roadmaps, CV Tips)
// ============================================================================

export interface EngineeringTrackSpec {
  id: string;
  title: string;
  coreSkills: string[];
  adjacentSkills: string[];
  focusSummary: string;
}

export const ENGINEERING_ROLE_TRACKS: EngineeringTrackSpec[] = [
  {
    id: 'frontend-engineer',
    title: 'Frontend Software Engineer',
    coreSkills: ['TypeScript', 'JavaScript', 'React', 'Next.js', 'HTML', 'CSS', 'Testing', 'Git'],
    adjacentSkills: ['Tailwind CSS', 'Playwright', 'GraphQL'],
    focusSummary: 'Accessible UI architecture, state management, web performance, and E2E testing.',
  },
  {
    id: 'fullstack-engineer',
    title: 'Full-Stack Software Engineer',
    coreSkills: ['TypeScript', 'React', 'Next.js', 'Node.js', 'PostgreSQL', 'REST', 'Testing', 'Git'],
    adjacentSkills: ['Docker', 'Supabase', 'Redis', 'CI/CD', 'Playwright'],
    focusSummary: 'End-to-end web application delivery across UI, typed APIs, relational data, and auth.',
  },
  {
    id: 'backend-engineer',
    title: 'Backend & API Engineer',
    coreSkills: ['Node.js', 'Python', 'TypeScript', 'PostgreSQL', 'SQL', 'REST', 'Docker', 'Git'],
    adjacentSkills: ['Redis', 'FastAPI', 'GraphQL', 'AWS', 'Kubernetes'],
    focusSummary: 'Data modeling, distributed service reliability, rate limiting, security, and API design.',
  },
  {
    id: 'ai-engineer',
    title: 'AI & Applied LLM Engineer',
    coreSkills: ['TypeScript', 'Python', 'Next.js', 'PostgreSQL', 'RAG / LLMs', 'REST', 'Testing', 'Git'],
    adjacentSkills: ['FastAPI', 'Docker', 'Supabase', 'Redis'],
    focusSummary: 'Structured LLM orchestration, RAG retrieval, evaluation harnesses, guardrails, and failover.',
  },
  {
    id: 'cloud-devops-engineer',
    title: 'Cloud & Platform Engineer',
    coreSkills: ['Linux', 'Docker', 'Kubernetes', 'Terraform', 'AWS', 'CI/CD', 'Python', 'Git'],
    adjacentSkills: ['GCP', 'Azure', 'Go', 'PostgreSQL'],
    focusSummary: 'Infrastructure-as-code, container orchestration, deployment safety, and observability.',
  },
];

export interface CareerDevelopmentPlan {
  selectedTrack: EngineeringTrackSpec;
  skillGapAnalysis: {
    verifiedSkills: string[];
    matchedCoreSkills: string[];
    missingCoreSkills: string[];
    missingAdjacentSkills: string[];
  };
  roleComparisons: Array<{
    trackId: string;
    title: string;
    matchedCoreCount: number;
    totalCoreCount: number;
    matchedSkills: string[];
    missingSkills: string[];
    focusSummary: string;
  }>;
  roadmapPhases: Array<{
    id: string;
    phaseTitle: string;
    objective: string;
    milestones: Array<{ id: string; label: string; skillTarget: string }>;
  }>;
  resumeImprovements: string[];
}

export function buildCareerDevelopmentPlan(params: {
  candidate: CandidateProfileInput;
  targetTrackId?: string;
  customTargetJobDescription?: string;
}): CareerDevelopmentPlan {
  const { candidate, targetTrackId = 'fullstack-engineer', customTargetJobDescription } =
    params;

  const candidateCorpus = [
    ...(candidate.skills || []),
    candidate.summary || '',
    ...(candidate.projects || []).map((p) => `${p.name || ''} ${p.evidence || ''}`),
    ...(candidate.experiences || []).map(
      (e) => `${e.role || ''} ${e.company || ''} ${e.description || ''}`
    ),
    ...(candidate.resumeChunks || []).map((c) => c.content),
  ].join(' ');

  const detectedSkills = extractMatchingTechnologies(candidateCorpus, {
    includeExtended: true,
  });
  const verifiedSkills = Array.from(
    new Set([...(candidate.skills || []), ...detectedSkills])
  );
  const verifiedLower = new Set(verifiedSkills.map((s) => s.toLowerCase()));

  let selectedTrack =
    ENGINEERING_ROLE_TRACKS.find((t) => t.id === targetTrackId) ||
    ENGINEERING_ROLE_TRACKS[1]!;

  if (customTargetJobDescription?.trim()) {
    const customSkills = extractMatchingTechnologies(customTargetJobDescription, {
      includeExtended: true,
    });
    if (customSkills.length > 0) {
      selectedTrack = {
        id: 'custom-role',
        title: candidate.targetRole || 'Custom Target Role',
        coreSkills: customSkills,
        adjacentSkills: ['Testing', 'Docker', 'CI/CD'].filter(
          (s) => !customSkills.includes(s)
        ),
        focusSummary: 'Derived directly from your pasted target job description.',
      };
    }
  }

  const matchedCoreSkills = selectedTrack.coreSkills.filter((s) =>
    verifiedLower.has(s.toLowerCase())
  );
  const missingCoreSkills = selectedTrack.coreSkills.filter(
    (s) => !verifiedLower.has(s.toLowerCase())
  );
  const missingAdjacentSkills = selectedTrack.adjacentSkills.filter(
    (s) => !verifiedLower.has(s.toLowerCase())
  );

  const roleComparisons = ENGINEERING_ROLE_TRACKS.map((track) => {
    const matched = track.coreSkills.filter((s) =>
      verifiedLower.has(s.toLowerCase())
    );
    const missing = track.coreSkills.filter(
      (s) => !verifiedLower.has(s.toLowerCase())
    );
    return {
      trackId: track.id,
      title: track.title,
      matchedCoreCount: matched.length,
      totalCoreCount: track.coreSkills.length,
      matchedSkills: matched,
      missingSkills: missing,
      focusSummary: track.focusSummary,
    };
  });

  const phase1Targets = missingCoreSkills.slice(0, 2);
  const phase2Targets = missingCoreSkills.slice(2, 4).concat(missingAdjacentSkills.slice(0, 1));
  const phase3Targets =
    missingAdjacentSkills.slice(1, 3).length > 0
      ? missingAdjacentSkills.slice(1, 3)
      : ['Testing', 'CI/CD'];

  const phase1Skills = Array.from(
    new Set(
      phase1Targets.length > 0
        ? phase1Targets
        : selectedTrack.coreSkills.slice(0, 2)
    )
  );
  const phase2Skills = Array.from(
    new Set(
      phase2Targets.length > 0 ? phase2Targets : ['Docker', 'Playwright']
    )
  );
  const phase3Skills = Array.from(new Set(phase3Targets));

  const slugifyMilestonePart = (value: string): string =>
    value
      .toLowerCase()
      .replace(/\+/g, '-plus-')
      .replace(/#/g, '-sharp-')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'skill';

  const trackSlug = slugifyMilestonePart(selectedTrack.id);
  const buildMilestoneId = (phaseKey: 'p1' | 'p2' | 'p3', skill: string) =>
    `m-${trackSlug}-${phaseKey}-${slugifyMilestonePart(skill)}`;

  const roadmapPhases: CareerDevelopmentPlan['roadmapPhases'] = [
    {
      id: 'phase-1-foundations',
      phaseTitle: 'Phase 1 — Close Core Mandatory Skill Gaps',
      objective:
        phase1Targets.length > 0
          ? `Build hands-on proficiency in ${phase1Targets.join(' and ')} required by ${selectedTrack.title} postings.`
          : `Consolidate and document your core ${selectedTrack.title} fundamentals.`,
      milestones: phase1Skills.map((skill) => ({
        id: buildMilestoneId('p1', skill),
        skillTarget: skill,
        label: `Implement a focused module demonstrating ${skill} with automated unit tests.`,
      })),
    },
    {
      id: 'phase-2-portfolio',
      phaseTitle: 'Phase 2 — Verifiable Portfolio & Integration Evidence',
      objective:
        'Translate isolated skills into an end-to-end repository with clear architectural documentation.',
      milestones: phase2Skills.map((skill) => ({
        id: buildMilestoneId('p2', skill),
        skillTarget: skill,
        label: `Integrate ${skill} into an existing portfolio project and document design trade-offs in README.`,
      })),
    },
    {
      id: 'phase-3-production',
      phaseTitle: 'Phase 3 — Production Quality, Security & Interview Readiness',
      objective:
        'Demonstrate production engineering rigor across security validation, CI checks, and technical communication.',
      milestones: phase3Skills.map((skill) => ({
        id: buildMilestoneId('p3', skill),
        skillTarget: skill,
        label: `Verify ${skill} workflow in CI and practice explaining the architecture in the Interview Simulator.`,
      })),
    },
  ];

  const resumeImprovements: string[] = [];
  if (!candidate.summary || candidate.summary.trim().length < 50) {
    resumeImprovements.push(
      `Add a concise 2-3 sentence summary aligning your verified stack (${matchedCoreSkills.slice(0, 4).join(', ') || 'core skills'}) with ${selectedTrack.title}.`
    );
  }
  if (!candidate.projects || candidate.projects.length < 2) {
    resumeImprovements.push(
      'Document at least 2 concrete engineering projects with problem statements, technologies used, and test/deployment evidence.'
    );
  }
  if (!verifiedLower.has('testing') && !verifiedLower.has('playwright')) {
    resumeImprovements.push(
      'Explicitly document automated testing tools (e.g., Vitest, Jest, Playwright) on projects where you wrote tests.'
    );
  }
  if (missingCoreSkills.length > 0) {
    resumeImprovements.push(
      `If you already have verifiable work with ${missingCoreSkills.slice(0, 3).join(', ')}, add those details to your CV; otherwise prioritize them in Phase 1 above.`
    );
  }
  if (resumeImprovements.length === 0) {
    resumeImprovements.push(
      'Your profile covers core track requirements—tailor bullet ordering per job description so the strongest evidence appears first.'
    );
  }

  return {
    selectedTrack,
    skillGapAnalysis: {
      verifiedSkills,
      matchedCoreSkills,
      missingCoreSkills,
      missingAdjacentSkills,
    },
    roleComparisons,
    roadmapPhases,
    resumeImprovements,
  };
}
