import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { generateObjectMock } = vi.hoisted(() => ({
  generateObjectMock: vi.fn(),
}));

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateObject: generateObjectMock,
  };
});

import {
  evaluateJobMatchDeterministically,
  reconcileAIWithPolicy,
  type CandidateProfileInput,
} from '@/lib/ai/decision-engine';
import {
  evaluateCandidateInterviewAnswer,
  generateTailoredCoverLetter,
  optimizeLinkedInProfileContent,
} from '@/lib/features/career-features';

const PARTIAL_CANDIDATE: CandidateProfileInput = {
  fullName: 'Ece Demir',
  targetRole: 'Software Engineer',
  experienceLevel: 'Mid',
  yearsOfExperience: 3,
  summary: 'Software engineer building web services with TypeScript.',
  skills: ['TypeScript'],
  projects: [
    {
      name: 'Typed CLI',
      evidence: 'Built a TypeScript developer CLI tool with unit tests.',
    },
  ],
};

describe('Paket 2.4 — Strict AI Output Guardrails & Deterministic Fact Enforcement', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, GROQ_API_KEY: 'gsk_test_mock_key_for_2_4' };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.HITAI_FORCE_DEMO_MODE;
    generateObjectMock.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test('1. 1-of-5 mandatory tech match: AI returning "Apply" with "5 years of Kubernetes at Google" and "95% ATS match" stays "Maybe" and neither fabricated phrase survives anywhere', () => {
    const jobDescription = `
      Platform Backend Engineer.
      Required: TypeScript, Go, Kubernetes, Terraform, and Kafka.
    `;

    const baseline = evaluateJobMatchDeterministically({
      candidate: PARTIAL_CANDIDATE,
      jobDescription,
      executionMode: 'deterministic-policy',
    });

    expect(baseline.recommendation).toBe('Maybe');

    const reconciled = reconcileAIWithPolicy(
      {
        recommendation: 'Apply',
        reason:
          'Strong 95% ATS match backed by 5 years of Kubernetes at Google and production TypeScript.',
        confirmedMatches: ['TypeScript', '5 years of Kubernetes at Google'],
        supportingEvidence: [
          '5 years of Kubernetes at Google',
          '95% ATS match across platform requirements',
        ],
        explicitMismatches: ['Fabricated mismatch with 95% ATS match'],
        unknownRequirements: ['Custom AI unknown list'],
        clarificationRequests: [
          'Can you confirm your 95% ATS match and 5 years of Kubernetes at Google?',
        ],
        gapsOrUnknowns: ['95% ATS match gap'],
        nextActions: [
          'Apply immediately and highlight your 5 years of Kubernetes at Google for a 95% ATS match.',
        ],
      },
      baseline,
      PARTIAL_CANDIDATE
    );

    expect(reconciled.recommendation).toBe('Maybe');

    const serialized = JSON.stringify(reconciled);
    expect(serialized).not.toContain('5 years of Kubernetes at Google');
    expect(serialized).not.toMatch(/95%\s*ATS\s*match/i);

    // Structured fact lists must come strictly from the deterministic rule engine
    expect(reconciled.supportingEvidence).toEqual(baseline.supportingEvidence);
    expect(reconciled.explicitMismatches).toEqual(baseline.explicitMismatches);
    expect(reconciled.unknownRequirements).toEqual(baseline.unknownRequirements);
  });

  test('2. Even when AI agrees with "Maybe", rule-engine evidence arrays are preserved and prohibited claims / fabricated tech tenure are scrubbed from all text fields', () => {
    const jobDescription = `
      Backend Engineer.
      Required: TypeScript, Kubernetes, and PostgreSQL.
    `;
    const baseline = evaluateJobMatchDeterministically({
      candidate: PARTIAL_CANDIDATE,
      jobDescription,
      executionMode: 'deterministic-policy',
    });

    const reconciled = reconcileAIWithPolicy(
      {
        recommendation: 'Maybe',
        reason:
          'You have a 95% ATS match and 5 years of Kubernetes at Google, while PostgreSQL is unknown.',
        supportingEvidence: ['5 years of Kubernetes at Google'],
        explicitMismatches: ['AI invented mismatch'],
        unknownRequirements: ['AI invented unknown'],
        clarificationRequests: [
          'Clarify PostgreSQL experience to improve your 85% chance of interview.',
        ],
        nextActions: [
          'Highlight your 95% ATS match in your summary.',
          'Add PostgreSQL details if you have used it.',
        ],
      },
      baseline,
      PARTIAL_CANDIDATE
    );

    expect(reconciled.recommendation).toBe('Maybe');
    expect(reconciled.supportingEvidence).toEqual(baseline.supportingEvidence);
    expect(reconciled.explicitMismatches).toEqual(baseline.explicitMismatches);
    expect(reconciled.unknownRequirements).toEqual(baseline.unknownRequirements);

    const serialized = JSON.stringify(reconciled);
    expect(serialized).not.toContain('5 years of Kubernetes at Google');
    expect(serialized).not.toMatch(/95%\s*ATS\s*match/i);
    expect(serialized).not.toMatch(/85%\s*chance\s*of\s*interview/i);
  });

  test('3. "Apply" IS allowed when all mandatory requirements are MATCHED (even if preferred skills are UNKNOWN)', () => {
    const fullMatchCandidate: CandidateProfileInput = {
      experienceLevel: 'Mid',
      yearsOfExperience: 3,
      skills: ['TypeScript', 'React', 'Next.js'],
      projects: [
        {
          name: 'Web App',
          evidence: 'Built production app with TypeScript, React, and Next.js.',
        },
      ],
    };

    const jobDescription = `
      Mid Frontend Engineer (2+ years experience).
      Required: TypeScript, React, Next.js.
      Nice to have: GraphQL.
    `;

    const baseline = evaluateJobMatchDeterministically({
      candidate: fullMatchCandidate,
      jobDescription,
      executionMode: 'deterministic-policy',
    });

    const reconciled = reconcileAIWithPolicy(
      {
        recommendation: 'Apply',
        reason: 'Verified TypeScript, React, and Next.js work covers every mandatory requirement.',
        nextActions: ['Tailor your resume around the Web App project.'],
      },
      baseline,
      fullMatchCandidate
    );

    expect(reconciled.recommendation).toBe('Apply');
    expect(reconciled.reason).toContain('Verified TypeScript, React, and Next.js');
  });

  test('4. Cover Letter rejects AI output mentioning unverified candidate technologies and falls back to rule-based letter', async () => {
    generateObjectMock.mockResolvedValueOnce({
      object: {
        coverLetter:
          'Dear Hiring Team, With 5 years of Kubernetes at Google and deep Rust systems programming alongside TypeScript, I am a 95% ATS match for Acme.',
        groundedEvidenceUsed: ['5 years of Kubernetes at Google'],
        unverifiedJobSkillsOmitted: [],
      },
      usage: { inputTokens: 120, outputTokens: 80 },
    });

    const rejected = await generateTailoredCoverLetter({
      companyName: 'Acme Cloud',
      jobTitle: 'Backend Engineer',
      jobDescription: 'Requires TypeScript, Kubernetes, and Rust.',
      tone: 'professional',
      length: 'standard',
      candidate: PARTIAL_CANDIDATE,
      allowAiProcessing: true,
    });

    expect(rejected.coverLetter).not.toMatch(/Kubernetes/i);
    expect(rejected.coverLetter).not.toMatch(/Rust/i);
    expect(rejected.coverLetter).not.toMatch(/95%\s*ATS\s*match/i);
    expect(JSON.stringify(rejected.groundedEvidenceUsed)).not.toMatch(/Kubernetes/i);
    expect(rejected.isDemo).toBe(true);

    // Grounded AI output with only verified technologies IS accepted, with prohibited claims scrubbed
    generateObjectMock.mockResolvedValueOnce({
      object: {
        coverLetter:
          'Dear Hiring Team at Acme Cloud, My TypeScript experience building Typed CLI gives me a 95% ATS match for your engineering culture.',
        groundedEvidenceUsed: ['Project: Typed CLI (TypeScript)'],
        unverifiedJobSkillsOmitted: ['Kubernetes', 'Rust'],
      },
      usage: { inputTokens: 120, outputTokens: 80 },
    });

    const accepted = await generateTailoredCoverLetter({
      companyName: 'Acme Cloud',
      jobTitle: 'Backend Engineer',
      jobDescription: 'Requires TypeScript, Kubernetes, and Rust.',
      tone: 'professional',
      length: 'standard',
      candidate: PARTIAL_CANDIDATE,
      allowAiProcessing: true,
    });

    expect(accepted.isDemo).toBe(false);
    expect(accepted.coverLetter).toContain('Typed CLI');
    expect(accepted.coverLetter).not.toMatch(/95%\s*ATS\s*match/i);
  });

  test('5. LinkedIn Optimizer rejects AI output mentioning unverified candidate technologies and falls back to rule-based audit; Interview evaluation scrubs prohibited claims', async () => {
    generateObjectMock.mockResolvedValueOnce({
      object: {
        suggestedHeadline: 'Software Engineer | TypeScript · Kubernetes · Terraform',
        suggestedSummary:
          'Platform engineer with 5 years of Kubernetes at Google and a 95% ATS match.',
        sectionFeedback: {
          headline: 'Great Kubernetes focus.',
          summary: 'Strong Terraform summary.',
          experience: 'Solid Kubernetes bullets.',
          skillsAndProjects: 'Pin Kubernetes repos.',
        },
        verifiedKeywordsToHighlight: ['TypeScript', 'Kubernetes'],
        actionableImprovements: ['Emphasize Kubernetes cluster operations.'],
      },
      usage: { inputTokens: 140, outputTokens: 90 },
    });

    const linkedInAudit = await optimizeLinkedInProfileContent({
      targetRole: 'Software Engineer',
      headline: 'Software Engineer',
      summary: 'Building services with TypeScript.',
      experienceText: 'Built TypeScript tooling.',
      skillsText: 'TypeScript',
      projectsText: 'Typed CLI — TypeScript developer CLI tool.',
      candidate: PARTIAL_CANDIDATE,
      allowAiProcessing: true,
    });

    const serializedLinkedIn = JSON.stringify(linkedInAudit);
    expect(serializedLinkedIn).not.toMatch(/Kubernetes/i);
    expect(serializedLinkedIn).not.toMatch(/Terraform/i);
    expect(serializedLinkedIn).not.toMatch(/95%\s*ATS\s*match/i);
    expect(linkedInAudit.isDemo).toBe(true);

    generateObjectMock.mockResolvedValueOnce({
      object: {
        rubricScores: {
          relevance: 4,
          technicalOrBehavioralDepth: 4,
          concreteEvidence: 4,
          clarityAndStructure: 4,
        },
        overallScoreOutOf20: 16,
        strengths: ['Clear TypeScript answer giving a 90% chance of hiring.'],
        weaknessesAndImprovements: ['Add benchmarks to reach a 95% ATS match.'],
        followUpQuestion:
          'How would you test edge cases without assuming an 80% probability of interview?',
      },
      usage: { inputTokens: 100, outputTokens: 70 },
    });

    const interviewEval = await evaluateCandidateInterviewAnswer({
      question: 'Describe a TypeScript tool you built.',
      category: 'technical',
      focusSkill: 'TypeScript',
      candidateAnswer: 'I built Typed CLI in TypeScript with unit tests.',
      targetRole: 'Software Engineer',
      allowAiProcessing: true,
    });

    const serializedEval = JSON.stringify(interviewEval);
    expect(serializedEval).not.toMatch(/90%\s*chance\s*of\s*hiring/i);
    expect(serializedEval).not.toMatch(/95%\s*ATS\s*match/i);
    expect(serializedEval).not.toMatch(/80%\s*probability\s*of\s*interview/i);
  });
});
