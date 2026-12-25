import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import * as aiModule from 'ai';
import { prioritizeJobPosting } from '@/app/prioritize/actions';
import {
  createCoverLetterAction,
  startInterviewSessionAction,
  analyzeLinkedInAction,
} from '@/app/actions/career-actions';

let mockClientIp = '198.51.100.10';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => ({
    get: (name: string) =>
      name.toLowerCase() === 'x-forwarded-for' ? mockClientIp : null,
  })),
}));

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateObject: vi.fn().mockResolvedValue({
      object: {
        recommendation: 'Maybe',
        reason: 'Mocked AI output',
        confirmedMatches: [],
        gapsOrUnknowns: [],
        nextActions: [],
      },
    }),
  };
});

describe('Paket 1.2 — Prioritizer rate limit enforcement & candidate/ragChunks Zod validation', () => {
  const originalGroq = process.env.GROQ_API_KEY;
  const originalAnthropic = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = 'gsk_test_rate_limit_validation';
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroq;
    if (originalAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalAnthropic;
  });

  test('16th prioritizeJobPosting request from same client WITH candidateOverride is rejected by rate limit', async () => {
    mockClientIp = '198.51.100.120';
    const candidate = {
      fullName: 'Rate Limit User',
      skills: ['TypeScript', 'React'],
      yearsOfExperience: 2,
    };

    for (let i = 0; i < 15; i++) {
      await prioritizeJobPosting('Junior React TypeScript engineer role.', {
        candidateOverride: candidate,
      });
    }

    await expect(
      prioritizeJobPosting('Junior React TypeScript engineer role.', {
        candidateOverride: candidate,
      })
    ).rejects.toThrow(/Rate limit exceeded/i);
  });

  test('prioritizeJobPosting rejects oversized candidateOverride before calling AI', async () => {
    mockClientIp = '198.51.100.121';
    const hugeCandidate = {
      fullName: 'A'.repeat(5000),
      skills: Array.from({ length: 200 }, (_, i) => `Skill-${i}`),
      summary: 'X'.repeat(50000),
    };

    await expect(
      prioritizeJobPosting('Valid job posting with React and TypeScript.', {
        candidateOverride: hugeCandidate,
      })
    ).rejects.toThrow();

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });

  test('prioritizeJobPosting rejects oversized ragChunks before calling AI', async () => {
    mockClientIp = '198.51.100.122';
    const hugeChunks = Array.from({ length: 25 }, (_, i) => ({
      id: `chunk-${i}`,
      content: 'C'.repeat(3000),
    }));

    await expect(
      prioritizeJobPosting('Valid job posting with React and TypeScript.', {
        ragChunks: hugeChunks,
      })
    ).rejects.toThrow();

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });

  test('career-actions reject oversized candidate and ragChunks before calling AI', async () => {
    mockClientIp = '198.51.100.123';
    const hugeCandidate = {
      fullName: 'B'.repeat(5000),
      skills: Array.from({ length: 150 }, (_, i) => `Skill-${i}`),
    };
    const hugeChunks = Array.from({ length: 20 }, (_, i) => ({
      id: `chunk-${i}`,
      content: 'D'.repeat(3000),
    }));

    await expect(
      createCoverLetterAction({
        companyName: 'Acme',
        jobTitle: 'Engineer',
        jobDescription: 'Hiring TypeScript React engineer with strong testing skills.',
        tone: 'professional',
        length: 'short',
        candidate: hugeCandidate,
      })
    ).rejects.toThrow();

    await expect(
      createCoverLetterAction({
        companyName: 'Acme',
        jobTitle: 'Engineer',
        jobDescription: 'Hiring TypeScript React engineer with strong testing skills.',
        tone: 'professional',
        length: 'short',
        ragChunks: hugeChunks,
      })
    ).rejects.toThrow();

    await expect(
      startInterviewSessionAction({
        targetRole: 'Backend Engineer',
        jobDescription: 'Node.js PostgreSQL role',
        candidate: hugeCandidate,
      })
    ).rejects.toThrow();

    await expect(
      analyzeLinkedInAction({
        targetRole: 'Backend Engineer',
        headline: 'Backend Developer',
        summary: 'Node.js developer',
        experienceText: '',
        skillsText: 'Node.js',
        projectsText: '',
        candidate: hugeCandidate,
      })
    ).rejects.toThrow();

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });
});
