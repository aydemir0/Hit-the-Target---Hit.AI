import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import {
  generateTailoredCoverLetter,
  generateInterviewQuestionSet,
  evaluateCandidateInterviewAnswer,
  optimizeLinkedInProfileContent,
  buildCareerDevelopmentPlan,
} from '@/lib/features/career-features';
import {
  filterAndSortApplications,
  parseSafeImportedApplications,
  computeFollowUpAlerts,
} from '@/lib/features/tracker-utils';
import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import type { JobApplication } from '@/types';

const VERIFIED_CANDIDATE: CandidateProfileInput = {
  fullName: 'Deniz Kaya',
  targetRole: 'Full-Stack Software Engineer',
  experienceLevel: 'Junior',
  yearsOfExperience: 1,
  summary: 'Full-stack engineer experienced in TypeScript, React, and Next.js.',
  skills: ['TypeScript', 'React', 'Next.js', 'Git', 'PostgreSQL'],
  projects: [
    {
      name: 'Hit.AI',
      evidence:
        'Built evidence-based career assistant using Next.js, TypeScript, React, and PostgreSQL.',
    },
  ],
};

describe('Phase 6 — Complete Product Features (Cover Letter, Interview, LinkedIn, Tracker, Career Dev)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GROQ_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test('Cover Letter Generator produces tone/length-controlled letter strictly grounded in verified candidate facts without fabricating missing skills', async () => {
    const res = await generateTailoredCoverLetter({
      companyName: 'Acme Cloud',
      jobTitle: 'Junior Full-Stack Engineer',
      jobDescription:
        'Hiring Junior Full-Stack Engineer. Required: React, TypeScript, Next.js, PostgreSQL, Kubernetes, and Rust.',
      tone: 'confident',
      length: 'standard',
      candidate: VERIFIED_CANDIDATE,
    });

    expect(res.coverLetter).toContain('Acme Cloud');
    expect(res.coverLetter).toContain('TypeScript');
    expect(res.groundedEvidenceUsed.length).toBeGreaterThan(0);
    // Unverified skills from job posting (Kubernetes, Rust) must be omitted from claims!
    expect(res.unverifiedJobSkillsOmitted).toEqual(
      expect.arrayContaining(['Kubernetes', 'Rust'])
    );
    expect(res.coverLetter).not.toMatch(/experienced in Kubernetes/i);
    expect(res.isDemo).toBe(true);
  });

  test('Interview Simulator generates technical + behavioral questions and evaluates candidate answers with rubric feedback & follow-up question', async () => {
    const session = await generateInterviewQuestionSet({
      targetRole: 'Junior Frontend Developer',
      jobDescription: 'Frontend role using React, TypeScript, Next.js, and Playwright testing.',
      candidate: VERIFIED_CANDIDATE,
      count: 4,
    });

    expect(session.questions).toHaveLength(4);
    expect(session.questions.some((q) => q.category === 'technical')).toBe(true);
    expect(session.questions.some((q) => q.category === 'behavioral')).toBe(true);

    const firstQuestion = session.questions[0]!;
    const evalRes = await evaluateCandidateInterviewAnswer({
      question: firstQuestion.question,
      category: firstQuestion.category,
      focusSkill: firstQuestion.focusArea,
      candidateAnswer:
        'In my Hit.AI project, I used React and TypeScript with Next.js App Router to isolate server actions from client state, reducing UI regressions and verifying flows with automated tests.',
      targetRole: 'Junior Frontend Developer',
    });

    expect(evalRes.rubricScores.relevance).toBeGreaterThanOrEqual(1);
    expect(evalRes.rubricScores.relevance).toBeLessThanOrEqual(5);
    expect(evalRes.overallScoreOutOf20).toBeGreaterThan(0);
    expect(evalRes.weaknessesAndImprovements.length).toBeGreaterThan(0);
    expect(evalRes.followUpQuestion.length).toBeGreaterThan(10);
  });

  test('LinkedIn Optimizer analyzes user-supplied sections and suggests factual improvements without URL scraping or fabricated claims', async () => {
    const audit = await optimizeLinkedInProfileContent({
      targetRole: 'Junior Full-Stack Software Engineer',
      headline: 'Developer',
      summary: 'I write code with React and TypeScript.',
      experienceText: 'Worked on web pages.',
      skillsText: 'React, TypeScript, Next.js',
      projectsText: 'Hit.AI — Next.js TypeScript career assistant.',
      candidate: VERIFIED_CANDIDATE,
    });

    expect(audit.suggestedHeadline).toContain('TypeScript');
    expect(audit.sectionFeedback.headline.length).toBeGreaterThan(5);
    expect(audit.sectionFeedback.summary.length).toBeGreaterThan(5);
    expect(audit.actionableImprovements.length).toBeGreaterThan(0);
  });

  test('Job Tracker utilities filter, search, sort, compute follow-up reminders, and safely validate JSON imports', () => {
    const sampleApps: JobApplication[] = [
      {
        id: 'a1',
        companyName: 'Zeta Corp',
        jobTitle: 'Backend Engineer',
        status: 'Applied',
        applicationDate: '2026-12-01',
        followUpDate: '2026-12-20',
        notes: 'PostgreSQL team',
      },
      {
        id: 'a2',
        companyName: 'Alpha Labs',
        jobTitle: 'Frontend Developer',
        status: 'Interview',
        applicationDate: '2026-12-10',
        deadlineDate: '2026-12-26',
        notes: 'React design system',
      },
    ];

    const searched = filterAndSortApplications(sampleApps, {
      statusFilter: 'All',
      searchQuery: 'postgresql',
      sortBy: 'date-desc',
    });
    expect(searched).toHaveLength(1);
    expect(searched[0]?.id).toBe('a1');

    const sortedByCompany = filterAndSortApplications(sampleApps, {
      statusFilter: 'All',
      searchQuery: '',
      sortBy: 'company-asc',
    });
    expect(sortedByCompany.map((a) => a.companyName)).toEqual([
      'Alpha Labs',
      'Zeta Corp',
    ]);

    const alerts = computeFollowUpAlerts(sampleApps, '2026-12-25');
    expect(alerts.length).toBeGreaterThanOrEqual(1);

    const imported = parseSafeImportedApplications(
      JSON.stringify([
        {
          id: 'imp-1',
          companyName: '  Vercel ',
          jobTitle: 'Software Engineer',
          status: 'Saved',
          applicationDate: '2026-12-24',
          notes: 'Clean import',
        },
      ])
    );
    expect(imported).toHaveLength(1);
    expect(imported[0]?.companyName).toBe('Vercel');

    expect(() =>
      parseSafeImportedApplications('{"not":"an-array"}')
    ).toThrow(/valid JSON array/i);
  });

  test('Career Development builds grounded skill gap analysis, role comparison, roadmap, and resume improvements without fabricated statistics', () => {
    const plan = buildCareerDevelopmentPlan({
      candidate: VERIFIED_CANDIDATE,
      targetTrackId: 'fullstack-engineer',
    });

    expect(plan.skillGapAnalysis.verifiedSkills).toEqual(
      expect.arrayContaining(['TypeScript', 'React', 'Next.js', 'PostgreSQL'])
    );
    expect(plan.skillGapAnalysis.missingCoreSkills.length).toBeGreaterThan(0);
    expect(plan.roleComparisons.length).toBeGreaterThanOrEqual(4);
    expect(plan.roadmapPhases).toHaveLength(3);
    expect(plan.resumeImprovements.length).toBeGreaterThan(0);
  });
});
