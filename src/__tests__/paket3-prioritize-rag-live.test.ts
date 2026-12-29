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

import { runPrioritizeJobPosting } from '@/lib/ai/prioritize-service';

describe('Paket 3.4 — Retrieved CV RAG Chunks Must Be Passed to AI Prompt and Policy Reconciliation', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, GROQ_API_KEY: 'gsk_test_mock_paket_3_4' };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.HITAI_FORCE_DEMO_MODE;
    generateObjectMock.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test('Docker verified only via retrieved CV chunk is included in AI prompt and preserved in live reconciled output', async () => {
    let capturedPrompt = '';
    generateObjectMock.mockImplementationOnce(async (args: { prompt: string }) => {
      capturedPrompt = args.prompt;
      return {
        object: {
          recommendation: 'Apply',
          reason:
            'Verified TypeScript, Node.js, and Docker experience satisfies every mandatory backend requirement.',
          confirmedMatches: ['TypeScript', 'Node.js', 'Docker'],
          gapsOrUnknowns: [],
          nextActions: [
            'Highlight your production Docker container deployments alongside TypeScript and Node.js.',
          ],
        },
        usage: { inputTokens: 180, outputTokens: 90 },
      };
    });

    const result = await runPrioritizeJobPosting(
      'Backend Engineer. Required: TypeScript, Node.js, and Docker.',
      {
        candidateOverride: {
          fullName: 'Can Özkan',
          experienceLevel: 'Mid',
          yearsOfExperience: 3,
          skills: ['TypeScript', 'Node.js'],
          projects: [
            {
              name: 'Order Service',
              evidence: 'Built TypeScript and Node.js API endpoints.',
            },
          ],
        },
        ragChunks: [
          {
            id: 'cv-chunk-docker-1',
            source: 'CV Experience Section',
            content:
              'Containerized and deployed production microservices with Docker.',
            similarity: 0.91,
          },
        ],
        allowAiProcessing: true,
      }
    );

    expect(capturedPrompt).toContain('<retrieved_cv_evidence>');
    expect(capturedPrompt).toContain(
      'Containerized and deployed production microservices with Docker.'
    );

    expect(result.isDemo).toBe(false);
    expect(result.recommendation).toBe('Apply');
    expect(result.confirmedMatches).toContain('Docker');
    expect(result.reason).toContain(
      'Verified TypeScript, Node.js, and Docker experience satisfies every mandatory backend requirement.'
    );
    expect(result.nextActions).toContain(
      'Highlight your production Docker container deployments alongside TypeScript and Node.js.'
    );
  });
});
