import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import * as aiModule from 'ai';
import { prioritizeJobPosting } from '@/app/prioritize/actions';
import {
  createCoverLetterAction,
  startInterviewSessionAction,
  evaluateInterviewAnswerAction,
  analyzeLinkedInAction,
} from '@/app/actions/career-actions';
import { POST as chatPost } from '@/app/api/chat/route';

let mockClientIp = '198.51.100.200';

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
        recommendation: 'Apply',
        reason: 'Live AI should not have been called',
        confirmedMatches: [],
        gapsOrUnknowns: [],
        nextActions: [],
        coverLetter: 'Live AI letter',
        groundedEvidenceUsed: [],
        unverifiedJobSkillsOmitted: [],
        questions: [],
        rubricScores: {
          relevance: 4,
          technicalOrBehavioralDepth: 4,
          concreteEvidence: 4,
          clarityAndStructure: 4,
        },
        overallScoreOutOf20: 16,
        strengths: [],
        weaknessesAndImprovements: [],
        followUpQuestion: 'Follow-up',
        suggestedHeadline: 'Live headline',
        suggestedSummary: 'Live summary',
        sectionFeedback: {
          headline: '',
          summary: '',
          experience: '',
          skillsAndProjects: '',
        },
        verifiedKeywordsToHighlight: [],
        actionableImprovements: [],
      },
    }),
    streamText: vi.fn(() => {
      throw new Error('streamText should not be called when allowAiProcessing is false or omitted');
    }),
  };
});

async function readStreamText(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let raw = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    raw += decoder.decode(value, { stream: true });
  }
  return raw
    .split('\n')
    .filter((line) => line.startsWith('data: {'))
    .map((line) => {
      try {
        const parsed = JSON.parse(line.slice(6)) as { type?: string; delta?: string };
        return parsed.type === 'text-delta' && typeof parsed.delta === 'string'
          ? parsed.delta
          : '';
      } catch {
        return '';
      }
    })
    .join('');
}

describe('Paket 1.3 — allowAiProcessing consent blocks external AI calls across all 5 features', () => {
  const originalGroq = process.env.GROQ_API_KEY;
  const originalAnthropic = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = 'gsk_test_consent_enforcement';
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroq;
    if (originalAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalAnthropic;
  });

  test('Prioritizer makes zero AI provider calls when allowAiProcessing is false or omitted', async () => {
    mockClientIp = '198.51.100.201';
    const resFalse = await prioritizeJobPosting('Junior React TypeScript developer.', {
      allowAiProcessing: false,
    });
    expect(resFalse).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    const resOmitted = await prioritizeJobPosting('Junior React TypeScript developer.');
    expect(resOmitted).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });

  test('Cover Letter makes zero AI provider calls when allowAiProcessing is false or omitted', async () => {
    mockClientIp = '198.51.100.202';
    const base = {
      companyName: 'Linear',
      jobTitle: 'Product Engineer',
      jobDescription: 'Hiring Product Engineer skilled in TypeScript, React, and Next.js.',
      tone: 'professional' as const,
      length: 'short' as const,
    };

    const resFalse = await createCoverLetterAction({
      ...base,
      allowAiProcessing: false,
    });
    expect(resFalse).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    const resOmitted = await createCoverLetterAction(base);
    expect(resOmitted).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });

  test('Interview Simulator (start & evaluate) makes zero AI provider calls when allowAiProcessing is false or omitted', async () => {
    mockClientIp = '198.51.100.203';
    const startFalse = await startInterviewSessionAction({
      targetRole: 'Frontend Engineer',
      jobDescription: 'React and TypeScript',
      allowAiProcessing: false,
    });
    expect(startFalse).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    const startOmitted = await startInterviewSessionAction({
      targetRole: 'Frontend Engineer',
      jobDescription: 'React and TypeScript',
    });
    expect(startOmitted).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    const evalBase = {
      question: 'Explain React state management trade-offs.',
      category: 'technical' as const,
      focusSkill: 'React',
      candidateAnswer:
        'In my project I used local state and server actions with TypeScript and automated tests.',
      targetRole: 'Frontend Engineer',
    };

    const evalFalse = await evaluateInterviewAnswerAction({
      ...evalBase,
      allowAiProcessing: false,
    });
    expect(evalFalse).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    const evalOmitted = await evaluateInterviewAnswerAction(evalBase);
    expect(evalOmitted).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });

  test('LinkedIn Optimizer makes zero AI provider calls when allowAiProcessing is false or omitted', async () => {
    mockClientIp = '198.51.100.204';
    const base = {
      targetRole: 'Full-Stack Engineer',
      headline: 'Software Engineer',
      summary: 'Building React and Node.js applications.',
      experienceText: 'Built web apps with TypeScript.',
      skillsText: 'React, TypeScript, Node.js',
      projectsText: '',
    };

    const resFalse = await analyzeLinkedInAction({
      ...base,
      allowAiProcessing: false,
    });
    expect(resFalse).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    const resOmitted = await analyzeLinkedInAction(base);
    expect(resOmitted).toMatchObject({
      ok: true,
      data: { isDemo: true, provider: 'demo' },
    });

    expect(aiModule.generateObject).not.toHaveBeenCalled();
  });

  test('Career Chat makes zero AI provider calls and explicitly states AI processing is disabled when allowAiProcessing is false or omitted', async () => {
    const reqFalse = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.205' },
      body: JSON.stringify({
        messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'Review my career plan' }] }],
        allowAiProcessing: false,
      }),
    });

    const resFalse = await chatPost(reqFalse);
    expect(resFalse.status).toBe(200);
    const bodyFalse = await readStreamText(resFalse);
    expect(bodyFalse).toMatch(/External AI.*disabled|AI processing.*disabled/i);

    const reqOmitted = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.206' },
      body: JSON.stringify({
        messages: [{ id: '2', role: 'user', parts: [{ type: 'text', text: 'Review my career plan' }] }],
      }),
    });

    const resOmitted = await chatPost(reqOmitted);
    expect(resOmitted.status).toBe(200);
    const bodyOmitted = await readStreamText(resOmitted);
    expect(bodyOmitted).toMatch(/External AI.*disabled|AI processing.*disabled/i);

    expect(aiModule.streamText).not.toHaveBeenCalled();
  });
});
