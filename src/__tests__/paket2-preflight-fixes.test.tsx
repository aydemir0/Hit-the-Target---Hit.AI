import React from 'react';
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import {
  startInterviewSessionAction,
  evaluateInterviewAnswerAction,
  analyzeLinkedInAction,
} from '@/app/actions/career-actions';
import CoverLetterPage from '@/app/cover-letter/page';
import InterviewPage from '@/app/interview/page';
import LinkedInPage from '@/app/linkedin/page';

const TENANT_KEY = 'hitai_tenant_usr_default_workspace_v2';

describe('Pre-Paket-2 fixes — targetRole limits, LinkedIn prefill bounds, readable validation errors, and oversized legacy profile safety', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  test('1. career-actions accept targetRole up to CANDIDATE_PROFILE_LIMITS.targetRole (160) across startInterviewSessionAction, evaluateInterviewAnswerAction, and analyzeLinkedInAction, and reject >160', async () => {
    const role155 = `Principal Distributed Cloud & Platform Systems Engineer (${'X'.repeat(97)})`;
    expect(role155.length).toBe(155);
    const role160 = 'R'.repeat(160);
    expect(role160.length).toBe(160);

    const startRes = await startInterviewSessionAction({
      targetRole: role155,
      jobDescription: 'TypeScript, Node.js, and PostgreSQL distributed backend systems.',
      count: 2,
      allowAiProcessing: false,
    });
    expect(startRes.ok).toBe(true);
    if (startRes.ok) {
      expect(startRes.data.questions.length).toBe(2);
    }

    const evalRes = await evaluateInterviewAnswerAction({
      question: 'Describe how you design idempotent APIs in TypeScript and PostgreSQL.',
      category: 'technical',
      focusSkill: 'PostgreSQL',
      candidateAnswer:
        'I use unique idempotency keys persisted in PostgreSQL transactions with automated integration tests.',
      targetRole: role155,
      allowAiProcessing: false,
    });
    expect(evalRes.ok).toBe(true);
    if (evalRes.ok) {
      expect(evalRes.data.overallScoreOutOf20).toBeGreaterThan(0);
    }

    const linkedInRes = await analyzeLinkedInAction({
      targetRole: role160,
      headline: 'Senior Backend & Distributed Systems Engineer',
      summary: 'Building reliable TypeScript and PostgreSQL services.',
      experienceText: 'Led backend service architecture.',
      skillsText: 'TypeScript, PostgreSQL, Docker',
      projectsText: 'Hit.AI: Built deterministic career evaluation pipeline.',
      allowAiProcessing: false,
    });
    expect(linkedInRes.ok).toBe(true);
    if (linkedInRes.ok) {
      expect(linkedInRes.data.suggestedHeadline.length).toBeGreaterThan(0);
    }

    const role165 = 'R'.repeat(165);
    const badStart = await startInterviewSessionAction({
      targetRole: role165,
      allowAiProcessing: false,
    });
    expect(badStart).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    if (!badStart.ok) {
      expect(badStart.message).toMatch(/Target Role.*160/i);
    }

    const badEval = await evaluateInterviewAnswerAction({
      question: 'Explain event-driven architecture trade-offs.',
      category: 'technical',
      focusSkill: 'Architecture',
      candidateAnswer: 'We decoupled services with durable queues and outbox tables.',
      targetRole: role165,
      allowAiProcessing: false,
    });
    expect(badEval).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    if (!badEval.ok) {
      expect(badEval.message).toMatch(/Target Role.*160/i);
    }

    const badLinkedIn = await analyzeLinkedInAction({
      targetRole: role165,
      headline: 'Engineer',
      summary: 'Summary text',
      experienceText: '',
      skillsText: 'TypeScript',
      projectsText: '',
      allowAiProcessing: false,
    });
    expect(badLinkedIn).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    if (!badLinkedIn.ok) {
      expect(badLinkedIn.message).toMatch(/Target Role.*160/i);
    }
  });

  test('2. LinkedIn page fits auto-filled projectsText (<=6,000) and skillsText (<=3,000) to server limits, notifies the user, succeeds on submit, and leaves saved profile untouched', async () => {
    const longSkills = Array.from(
      { length: 60 },
      (_, i) => `Enterprise_Distributed_Cloud_Technology_Stack_Skill_Item_${String(i + 1).padStart(2, '0')}`
    );
    expect(longSkills.join(', ').length).toBeGreaterThan(3000);

    const manyProjects = Array.from({ length: 8 }, (_, i) => ({
      name: `Distributed Platform Service #${i + 1}`,
      evidence: `${'Architected high-throughput TypeScript, PostgreSQL, and Next.js pipelines with automated Playwright tests. '.repeat(
        11
      )}`.trim(),
    }));
    const rawJoinedProjectsLen = manyProjects
      .map((p) => `${p.name}: ${p.evidence}`)
      .join('\n').length;
    expect(rawJoinedProjectsLen).toBeGreaterThan(6000);

    window.localStorage.setItem(
      TENANT_KEY,
      JSON.stringify({
        profile: {
          fullName: 'Deniz Kaya',
          targetRole: 'Senior Full-Stack Engineer',
          experienceLevel: 'Senior',
          yearsOfExperience: 7,
          summary: 'Experienced full-stack engineer.',
          skills: longSkills,
          projects: manyProjects,
          isDemoFixture: false,
        },
        resumes: [],
        applications: [],
        analyses: [],
        interviewHistory: [],
        completedMilestones: [],
        legacyMigrated: false,
      })
    );
    window.dispatchEvent(new Event('storage'));

    render(<LinkedInPage />);

    // User is explicitly told that auto-filled skills/projects text was shortened to fit LinkedIn analyzer limits
    const notice = screen.getByTestId('linkedin-prefill-truncation-notice');
    expect(notice.textContent).toMatch(/projects/i);
    expect(notice.textContent).toMatch(/skills/i);

    // Submitting the auto-filled form succeeds without exceeding server 6,000 / 3,000 limits
    fireEvent.click(
      screen.getByRole('button', { name: /Analyze & Optimize Sections/i })
    );

    await waitFor(() => {
      expect(screen.getByText(/Suggested Headline/i)).toBeTruthy();
    });
    expect(screen.queryByRole('alert')).toBeNull();

    // Stored profile in localStorage MUST remain 100% untouched
    const stored = JSON.parse(window.localStorage.getItem(TENANT_KEY) || '{}');
    expect(stored.profile.skills).toEqual(longSkills);
    expect(stored.profile.projects).toEqual(manyProjects);
  });

  test('3a. Interview page renders a readable field-specific validation message instead of raw Zod JSON when inputs exceed limits', async () => {
    render(<InterviewPage />);

    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'T'.repeat(175) },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Generate Question Set/i })
    );

    const startAlert = await screen.findByRole('alert');
    expect(startAlert.textContent).toMatch(/Target Role/i);
    expect(startAlert.textContent).toMatch(/160/);
    expect(startAlert.textContent).not.toMatch(/too_big|"origin"|\[\s*\{/i);

    // Start explicit sample session (no saved profile), then test oversized candidate answer (>8,000 chars)
    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Backend Software Engineer' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: /Try Sample Interview \(Demo Candidate\)/i,
      })
    );

    const answerInput = await screen.findByLabelText(/Your Answer/i);
    fireEvent.change(answerInput, {
      target: { value: 'A'.repeat(8100) },
    });
    fireEvent.click(screen.getByRole('button', { name: /Evaluate Answer/i }));

    const evalAlert = await screen.findByRole('alert');
    expect(evalAlert.textContent).toMatch(/Answer/i);
    expect(evalAlert.textContent).toMatch(/8,?000/);
    expect(evalAlert.textContent).not.toMatch(/too_big|"origin"|\[\s*\{/i);
  });

  test('3b. LinkedIn page renders a readable field-specific validation message instead of raw Zod JSON when inputs exceed limits', async () => {
    render(<LinkedInPage />);

    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Full-Stack Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/Current Headline/i), {
      target: { value: 'H'.repeat(450) },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Analyze & Optimize Sections/i })
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Current Headline|Headline/i);
    expect(alert.textContent).toMatch(/400/);
    expect(alert.textContent).not.toMatch(/too_big|"origin"|\[\s*\{/i);
  });

  test('4. Cover Letter, Interview, and LinkedIn work end-to-end with a 4,400-char summary, 2,800-char evidence, and 70-skill saved profile without modifying stored profile', async () => {
    const summary4400 = `${'Built resilient TypeScript, React, Next.js, and PostgreSQL web platforms. '.repeat(
      62
    )}`
      .slice(0, 4400)
      .padEnd(4400, '.');
    const evidence2800 = `${'Delivered deterministic RAG evaluation, Playwright accessibility suites, and CI pipelines. '.repeat(
      34
    )}`
      .slice(0, 2800)
      .padEnd(2800, '.');
    const skills70 = Array.from(
      { length: 70 },
      (_, idx) => `Verified_Engineering_Skill_Token_Number_${String(idx + 1).padStart(2, '0')}_Stack`
    );

    expect(summary4400.length).toBe(4400);
    expect(evidence2800.length).toBe(2800);
    expect(skills70.length).toBe(70);

    const seedLegacyProfile = () => {
      window.localStorage.setItem(
        TENANT_KEY,
        JSON.stringify({
          profile: {
            fullName: 'Kaya Demir',
            targetRole: `Senior Full-Stack & Distributed AI Systems Platform Engineer (${'R'.repeat(85)})`, // 148 chars (>140, <=160)
            experienceLevel: 'Senior',
            yearsOfExperience: 8,
            summary: summary4400,
            skills: skills70,
            projects: [
              {
                name: 'Hit.AI Career Intelligence',
                evidence: evidence2800,
              },
            ],
            isDemoFixture: false,
          },
          resumes: [],
          applications: [],
          analyses: [],
          interviewHistory: [],
          completedMilestones: [],
          legacyMigrated: false,
        })
      );
      window.dispatchEvent(new Event('storage'));
    };

    const expectStoredProfileUntouched = () => {
      const stored = JSON.parse(window.localStorage.getItem(TENANT_KEY) || '{}');
      expect(stored.profile.summary.length).toBe(4400);
      expect(stored.profile.projects[0].evidence.length).toBe(2800);
      expect(stored.profile.skills).toHaveLength(70);
    };

    // 4a. Cover Letter
    seedLegacyProfile();
    const clView = render(<CoverLetterPage />);
    fireEvent.change(screen.getByLabelText(/Company Name/i), {
      target: { value: 'Vercel' },
    });
    fireEvent.change(screen.getByLabelText(/Target Job Title/i), {
      target: { value: 'Senior Product Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/Job Description/i), {
      target: {
        value:
          'Hiring Senior Product Engineer with TypeScript, React, Next.js, PostgreSQL, and Playwright testing experience.',
      },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Generate Cover Letter/i })
    );
    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Editable Cover Letter/i) as HTMLTextAreaElement)
          .value
      ).toMatch(/Vercel/);
    });
    expectStoredProfileUntouched();
    clView.unmount();

    // 4b. Interview Simulator
    const ivView = render(<InterviewPage />);
    fireEvent.click(
      screen.getByRole('button', { name: /Generate Question Set/i })
    );
    const ivAnswer = await screen.findByLabelText(/Your Answer/i);
    fireEvent.change(ivAnswer, {
      target: {
        value:
          'In Hit.AI I built deterministic policy checks in TypeScript with Vitest and Playwright E2E coverage.',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Evaluate Answer/i }));
    await waitFor(() => {
      expect(screen.getByText(/Rubric Feedback/i)).toBeTruthy();
    });
    expectStoredProfileUntouched();
    ivView.unmount();

    // 4c. LinkedIn Optimizer
    const liView = render(<LinkedInPage />);
    fireEvent.click(
      screen.getByRole('button', { name: /Analyze & Optimize Sections/i })
    );
    await waitFor(() => {
      expect(screen.getByText(/Suggested Headline/i)).toBeTruthy();
    });
    expectStoredProfileUntouched();
    liView.unmount();
  });
});
