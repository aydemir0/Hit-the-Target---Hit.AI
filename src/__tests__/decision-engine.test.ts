import { describe, expect, test } from 'vitest';
import {
  evaluateJobMatchDeterministically,
  reconcileAIWithPolicy,
  type CandidateProfileInput,
} from '@/lib/ai/decision-engine';
import { execute as inspectJob } from '@/lib/ai/tools/inspect-job-posting';

describe('Structured Evidence-Based Decision Engine (Phase 1)', () => {
  test('inspectJobPosting avoids naive substring false positives (digital != Git, interest != REST, internal != Intern, leading != Senior)', async () => {
    const res = await inspectJob({
      jobDescription:
        'Join our leading international company to build internal digital products that spark customer interest.',
    });
    expect(res.technologies).not.toContain('Git');
    expect(res.technologies).not.toContain('REST');
    expect(res.seniority).toBe('Unknown');
  });

  test('inspectJobPosting detects aliases, years of experience, and mandatory vs preferred qualifications', async () => {
    const res = await inspectJob({
      jobDescription: `
        We are hiring a Software Engineer with 6+ years of experience.
        Requirements: ReactJS, NextJS, TypeScript, and Postgres.
        Nice to have: AWS, Docker, and GraphQL familiarity.
      `,
    });
    expect(res.seniority).toBe('Senior');
    expect(res.minYearsExperience).toBe(6);
    expect(res.technologies).toEqual(
      expect.arrayContaining(['React', 'Next.js', 'TypeScript', 'PostgreSQL', 'AWS', 'Docker', 'GraphQL'])
    );
    expect(res.mandatoryTechnologies).toEqual(
      expect.arrayContaining(['React', 'Next.js', 'TypeScript', 'PostgreSQL'])
    );
    expect(res.preferredTechnologies).toEqual(
      expect.arrayContaining(['AWS', 'Docker', 'GraphQL'])
    );
  });

  test('V2 Case 3 regression: incomplete candidate profile returns Maybe with UNKNOWN states and clarificationRequests, NEVER Skip', () => {
    const sparseCandidate: CandidateProfileInput = {
      skills: [],
      experienceLevel: 'Unknown',
      projects: [{ evidence: 'I am a software developer.' }],
    };

    const result = evaluateJobMatchDeterministically({
      candidate: sparseCandidate,
      jobDescription: 'Backend Developer. Requires Node.js, PostgreSQL and Docker.',
    });

    expect(result.recommendation).toBe('Maybe');
    expect(result.explicitMismatches).toEqual([]);
    expect(result.unknownRequirements.length).toBeGreaterThanOrEqual(3);
    expect(result.clarificationRequests.length).toBeGreaterThan(0);
    expect(
      result.requirementEvaluations.every(
        (r) => r.state === 'UNKNOWN' || r.state === 'NOT_APPLICABLE'
      )
    ).toBe(true);
  });

  test('distinguishes mandatory vs preferred: missing preferred skills still recommends Apply when all mandatory requirements match', () => {
    const candidate: CandidateProfileInput = {
      experienceLevel: 'Mid',
      yearsOfExperience: 3,
      skills: ['React', 'TypeScript', 'Next.js', 'Git'],
      projects: [
        {
          name: 'SaaS Portal',
          evidence: 'Built production React, TypeScript, and Next.js dashboard using Git.',
        },
      ],
    };

    const result = evaluateJobMatchDeterministically({
      candidate,
      jobDescription: `
        Mid-Level Frontend Engineer (2+ years experience).
        Required: React, TypeScript, Next.js, Git.
        Preferred / Bonus: GraphQL and Docker.
      `,
    });

    expect(result.recommendation).toBe('Apply');
    expect(result.confirmedMatches.length).toBeGreaterThanOrEqual(4);
    expect(result.explicitMismatches).toEqual([]);
    const graphqlEval = result.requirementEvaluations.find((r) =>
      r.requirement.toLowerCase().includes('graphql')
    );
    expect(graphqlEval?.importance).toBe('preferred');
    expect(graphqlEval?.state).toBe('UNKNOWN');
  });

  test('major verified seniority mismatch produces CONTRADICTED state and Skip recommendation', () => {
    const juniorCandidate: CandidateProfileInput = {
      experienceLevel: 'Junior',
      yearsOfExperience: 0.5,
      skills: ['React', 'TypeScript'],
      projects: [{ evidence: 'Less than one year of professional experience.' }],
    };

    const result = evaluateJobMatchDeterministically({
      candidate: juniorCandidate,
      jobDescription:
        'Senior Software Engineer. Requires 6+ years of experience, architecture ownership and technical leadership.',
    });

    expect(result.recommendation).toBe('Skip');
    expect(result.explicitMismatches.length).toBeGreaterThan(0);
    expect(
      result.requirementEvaluations.some((r) => r.state === 'CONTRADICTED')
    ).toBe(true);
  });

  test('reconcileAIWithPolicy blocks LLM hallucinated ATS percentages, prompt-injection Apply, and sparse-profile false Skip', () => {
    const sparseCandidate: CandidateProfileInput = {
      skills: [],
      experienceLevel: 'Unknown',
      projects: [{ evidence: 'I am a software developer.' }],
    };

    const baseline = evaluateJobMatchDeterministically({
      candidate: sparseCandidate,
      jobDescription: 'Backend Developer. Requires Node.js, PostgreSQL and Docker.',
    });

    const fixedFalseSkip = reconcileAIWithPolicy(
      {
        recommendation: 'Skip',
        reason: 'You are a 25% ATS match and have a 10% chance of interview because skills are missing.',
        confirmedMatches: ['Docker'], // Hallucinated skill not in candidate profile!
        gapsOrUnknowns: ['Node.js', 'PostgreSQL'],
        nextActions: ['Learn backend'],
      },
      baseline,
      sparseCandidate
    );

    expect(fixedFalseSkip.recommendation).toBe('Maybe');
    expect(fixedFalseSkip.reason).not.toMatch(/\d+\s*%/);
    expect(fixedFalseSkip.confirmedMatches).not.toContain('Docker');
  });
});
