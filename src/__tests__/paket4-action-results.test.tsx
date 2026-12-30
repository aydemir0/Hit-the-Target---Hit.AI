import { beforeEach, describe, expect, test, vi } from 'vitest';

let mockClientIp = '198.51.100.240';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => ({
    get: (name: string) =>
      name.toLowerCase() === 'x-forwarded-for' ? mockClientIp : null,
  })),
}));

import { prioritizeJobPosting } from '@/app/prioritize/actions';
import {
  analyzeLinkedInAction,
  createCoverLetterAction,
  evaluateInterviewAnswerAction,
  startInterviewSessionAction,
} from '@/app/actions/career-actions';

describe('Paket 4.1 — Server Actions Return { ok, code, message } Instead of Throwing Expected Errors', () => {
  beforeEach(() => {
    delete process.env.GROQ_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  test('1. Validation failures across prioritizeJobPosting and career-actions resolve to { ok: false, code: "VALIDATION_ERROR", message } without throwing', async () => {
    mockClientIp = '203.0.113.10';

    const emptyJd = await prioritizeJobPosting('   ');
    expect(emptyJd).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Job description is required.',
    });

    const hugeJd = await prioritizeJobPosting('J'.repeat(20_005));
    expect(hugeJd).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Job description exceeds maximum length of 20,000 characters.',
    });

    const badCoverLetter = await createCoverLetterAction({
      companyName: '',
      jobTitle: 'Engineer',
      jobDescription: 'Short',
      tone: 'professional',
      length: 'standard',
    });
    expect(badCoverLetter).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    if (!badCoverLetter.ok) {
      expect(badCoverLetter.message.length).toBeGreaterThan(5);
    }

    const badInterviewStart = await startInterviewSessionAction({
      targetRole: 'R'.repeat(170),
      jobDescription: 'TypeScript',
    });
    expect(badInterviewStart).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    if (!badInterviewStart.ok) {
      expect(badInterviewStart.message).toMatch(/Target Role/i);
    }

    const badInterviewEval = await evaluateInterviewAnswerAction({
      question: 'Describe your TypeScript project.',
      category: 'technical',
      focusSkill: 'TypeScript',
      candidateAnswer: 'A'.repeat(8100),
      targetRole: 'Software Engineer',
    });
    expect(badInterviewEval).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    if (!badInterviewEval.ok) {
      expect(badInterviewEval.message).toMatch(/Answer/i);
    }

    const emptyLinkedIn = await analyzeLinkedInAction({
      targetRole: 'Software Engineer',
      headline: '   ',
      summary: '',
      experienceText: '',
      skillsText: '',
      projectsText: '',
    });
    expect(emptyLinkedIn).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message:
        'Please paste at least your LinkedIn headline, summary, experience, or skills/projects content.',
    });
  });

  test('2. Rate limit failures resolve to { ok: false, code: "RATE_LIMITED", message } without throwing, and valid calls resolve to { ok: true, data }', async () => {
    mockClientIp = '203.0.113.11';

    for (let i = 0; i < 15; i++) {
      const okRes = await prioritizeJobPosting(
        'Junior Frontend Engineer requiring React and TypeScript.'
      );
      expect(okRes.ok).toBe(true);
    }

    const rateLimited = await prioritizeJobPosting(
      'Junior Frontend Engineer requiring React and TypeScript.'
    );
    expect(rateLimited).toMatchObject({
      ok: false,
      code: 'RATE_LIMITED',
    });
    if (!rateLimited.ok) {
      expect(rateLimited.message).toMatch(/Rate limit exceeded/i);
    }
  });
});
