import React from 'react';
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { extractStructuredProfileFromText } from '@/lib/cv/profile-extractor';
import { candidateProfileInputSchema } from '@/lib/ai/candidate-input-schema';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';
import { prioritizeJobPosting } from '@/app/prioritize/actions';
import ProfileIntelligencePage from '@/app/profile/page';

const LONG_PROJECT_PARAGRAPH =
  'Built an end-to-end distributed job matching and resume intelligence platform using Next.js, TypeScript, PostgreSQL, and deterministic RAG scoring to help candidates evaluate senior roles accurately.';

function StoreProbe({
  onSnapshot,
}: {
  onSnapshot: (snap: ReturnType<typeof useWorkspaceStore>) => void;
}) {
  const store = useWorkspaceStore();
  onSnapshot(store);
  return null;
}

describe('Paket 1 follow-up — CV extractor, schema limits, profile validation, and legacy profile safety', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  test('1. CV with 199-char single paragraph under Projects extracts into a schema-valid profile without losing text', () => {
    expect(LONG_PROJECT_PARAGRAPH.length).toBe(199);

    const cvText = `
Deniz Kaya
Full-Stack Software Engineer

Projects
${LONG_PROJECT_PARAGRAPH}
    `;

    const extracted = extractStructuredProfileFromText(cvText);
    const parsed = candidateProfileInputSchema.safeParse(extracted.profile);

    expect(parsed.success).toBe(true);
    expect(extracted.profile.projects).toHaveLength(1);
    expect((extracted.profile.projects?.[0]?.name || '').length).toBeLessThanOrEqual(160);
    expect(extracted.profile.projects?.[0]?.evidence).toContain(LONG_PROJECT_PARAGRAPH);
  });

  test('2. Extractor aligns experiences, education, skills, summary, and projects.evidence with candidateProfileInputSchema', () => {
    const longRole =
      'Lead Principal Distributed Systems and Cloud Platform Architecture Engineer Specializing in Multi-Region Kubernetes, Zero-Downtime Migrations, Observability, and Reliability Engineering';
    const longCompany =
      'Global Enterprise Financial Technology and Cloud Infrastructure Solutions Corporation International Holdings Division North America and Europe Operations Group LLC';
    const longDuration =
      'January 2018 - December 2025 including full-time leadership, architecture advisory, and cross-regional platform engineering rotation across offices';
    const longExpBullet = 'Scaled high-throughput APIs and observability pipelines. '.repeat(55);
    const longProjectBullet = 'Implemented deterministic RAG chunking and citation tracing. '.repeat(55);
    const longDegree =
      'Bachelor of Science in Computer Science and Distributed Software Systems Engineering with Honors Thesis in Machine Learning, Information Retrieval, and Large-Scale Data Processing Systems';
    const longInstitution =
      'International Institute of Advanced Science, Technology, Engineering, Mathematics, Artificial Intelligence, and Applied Computational Research University Campus';
    const longSummary = 'Experienced full-stack and backend software engineer. '.repeat(120);

    const cvText = `
Alex Rivera
Senior Platform Engineer

Summary
${longSummary}

Skills
TypeScript, React, Next.js, Node.js, PostgreSQL, Docker, Kubernetes, AWS, Python, Go, GraphQL, Redis

Experience
${longRole} — ${longCompany} (${longDuration})
- ${longExpBullet}

Projects
${LONG_PROJECT_PARAGRAPH}
- ${longProjectBullet}

Education
${longDegree} — ${longInstitution} (2018 - 2022 Honors Program Extended Track with Research Fellowship)
    `;

    const extracted = extractStructuredProfileFromText(cvText);
    const parsed = candidateProfileInputSchema.safeParse(extracted.profile);

    expect(parsed.success).toBe(true);
    expect((extracted.profile.experiences?.[0]?.role || '').length).toBeLessThanOrEqual(160);
    expect((extracted.profile.experiences?.[0]?.company || '').length).toBeLessThanOrEqual(160);
    expect((extracted.profile.experiences?.[0]?.duration || '').length).toBeLessThanOrEqual(100);
    expect((extracted.profile.experiences?.[0]?.description || '').length).toBeLessThanOrEqual(2000);
    // Long role text is preserved in experience description instead of silently dropped
    expect(extracted.profile.experiences?.[0]?.description).toContain(longRole);

    expect((extracted.profile.projects?.[0]?.name || '').length).toBeLessThanOrEqual(160);
    expect((extracted.profile.projects?.[0]?.evidence || '').length).toBeLessThanOrEqual(2000);
    expect(extracted.profile.projects?.[0]?.evidence).toContain(LONG_PROJECT_PARAGRAPH);

    expect((extracted.profile.education?.[0]?.degree || '').length).toBeLessThanOrEqual(200);
    expect((extracted.profile.education?.[0]?.institution || '').length).toBeLessThanOrEqual(200);
    expect((extracted.profile.education?.[0]?.year || '').length).toBeLessThanOrEqual(40);
    expect((extracted.profile.summary || '').length).toBeLessThanOrEqual(4000);
  });

  test('3. Profile form rejects oversized fields on save, does not persist invalid data, and names the offending field', () => {
    render(<ProfileIntelligencePage />);

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Deniz Kaya' },
    });
    fireEvent.change(screen.getByLabelText(/Key Project \/ Role Title/i), {
      target: { value: LONG_PROJECT_PARAGRAPH },
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve & Save Active Profile/i }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/Key Project \/ Role Title/i);
    expect(alert.textContent).toMatch(/160/);

    // Must NOT have saved the invalid profile to localStorage
    const rawSaved = window.localStorage.getItem('hitai_tenant_usr_default_workspace_v2');
    expect(rawSaved).toBeNull();
  });

  test('4. Previously saved legacy profile with >160-char project name is normalized on load and works with prioritizer', async () => {
    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      JSON.stringify({
        profile: {
          fullName: 'Legacy User',
          targetRole: 'Full-Stack Engineer',
          experienceLevel: 'Mid',
          yearsOfExperience: 3,
          summary: 'Experienced engineer.',
          skills: ['TypeScript', 'React', 'Next.js'],
          projects: [
            {
              name: LONG_PROJECT_PARAGRAPH,
              evidence: LONG_PROJECT_PARAGRAPH,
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

    let captured: ReturnType<typeof useWorkspaceStore> | null = null;
    render(<StoreProbe onSnapshot={(snap) => { captured = snap; }} />);

    expect(captured).not.toBeNull();
    const loadedProfile = captured!.customProfile;
    expect(loadedProfile).not.toBeNull();

    const parsed = candidateProfileInputSchema.safeParse(loadedProfile);
    expect(parsed.success).toBe(true);
    expect((loadedProfile?.projects?.[0]?.name || '').length).toBeLessThanOrEqual(160);
    expect(loadedProfile?.projects?.[0]?.evidence).toContain(LONG_PROJECT_PARAGRAPH);

    const result = await prioritizeJobPosting(
      'We are hiring a Full-Stack Engineer with TypeScript, React, and Next.js experience.',
      {
        candidateOverride: loadedProfile ?? undefined,
        allowAiProcessing: false,
      }
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(['Apply', 'Maybe', 'Skip']).toContain(result.data.recommendation);
    }
  });

  test('5. Unrelated workspace writes (e.g. adding a job application) never shorten a legacy over-limit profile in localStorage, and surface explicit warnings', () => {
    const summary4490 = `${'Experienced distributed systems engineer. '.repeat(110)}End of summary text here!`
      .slice(0, 4490)
      .trimEnd()
      .padEnd(4490, '.');
    const evidence2811 = `${'Built resilient event-driven microservices and PostgreSQL pipelines. '.repeat(45)}Final sentence!`
      .slice(0, 2811)
      .trimEnd()
      .padEnd(2811, '.');
    const skills70 = Array.from({ length: 70 }, (_, idx) => `Skill_${idx + 1}`);

    expect(summary4490.length).toBe(4490);
    expect(evidence2811.length).toBe(2811);
    expect(skills70.length).toBe(70);

    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      JSON.stringify({
        profile: {
          fullName: 'Legacy Senior Engineer',
          targetRole: 'Distributed Systems Engineer',
          experienceLevel: 'Senior',
          yearsOfExperience: 8,
          summary: summary4490,
          skills: skills70,
          projects: [
            {
              name: 'Core Platform',
              evidence: evidence2811,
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

    let captured: ReturnType<typeof useWorkspaceStore> | null = null;
    render(<StoreProbe onSnapshot={(snap) => { captured = snap; }} />);
    expect(captured).not.toBeNull();

    // Normalized copy for AI calls satisfies schema limits
    expect(candidateProfileInputSchema.safeParse(captured!.customProfile).success).toBe(true);
    expect(candidateProfileInputSchema.safeParse(captured!.activeProfile).success).toBe(true);

    // Explicit warnings explain every field adjustment
    const warningsText = captured!.profileNormalizationWarnings.join(' | ');
    expect(warningsText).toMatch(/Professional Summary shortened from 4490/i);
    expect(warningsText).toMatch(/Project #1 evidence shortened from 2811/i);
    expect(warningsText).toMatch(/Verified Skills trimmed from 70 to 60/i);

    // Trigger unrelated writes (adding a job application, recording analysis, toggling milestone)
    captured!.setApplications([
      {
        id: 'app_1',
        companyName: 'Acme Corp',
        jobTitle: 'Staff Backend Engineer',
        status: 'Applied',
        applicationDate: '2026-12-25',
      },
    ]);
    captured!.toggleRoadmapMilestone('ms_1');

    // Stored profile in localStorage MUST remain 100% intact (not shortened!)
    const storedAfterWrites = JSON.parse(
      window.localStorage.getItem('hitai_tenant_usr_default_workspace_v2') || '{}'
    );
    expect(storedAfterWrites.applications).toHaveLength(1);
    expect(storedAfterWrites.profile.summary.length).toBe(4490);
    expect(storedAfterWrites.profile.projects[0].evidence.length).toBe(2811);
    expect(storedAfterWrites.profile.skills).toHaveLength(70);
  });

  test('6. Profile page shows full unshortened legacy text with warning notice, refuses unshortened save, and allows explicit user-approved shortening', () => {
    const summary4490 = 'S'.repeat(4490);
    const evidence2811 = 'E'.repeat(2811);
    const skills70 = Array.from({ length: 70 }, (_, idx) => `Tech${idx + 1}`);

    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      JSON.stringify({
        profile: {
          fullName: 'Legacy User',
          targetRole: 'Platform Engineer',
          experienceLevel: 'Senior',
          yearsOfExperience: 7,
          summary: summary4490,
          skills: skills70,
          projects: [{ name: 'Platform', evidence: evidence2811 }],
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

    render(<ProfileIntelligencePage />);

    // Warning notice is visible and full unshortened text is shown in the editor
    const notice = screen.getByTestId('legacy-profile-limit-notice');
    expect(notice.textContent).toMatch(/has not been shortened/i);
    expect(notice.textContent).toMatch(/4490/);
    expect(notice.textContent).toMatch(/2811/);
    expect(notice.textContent).toMatch(/70/);

    expect(
      (screen.getByLabelText(/Professional Summary/i) as HTMLTextAreaElement).value.length
    ).toBe(4490);
    expect(
      (screen.getByLabelText(/Key Project \/ Experience Evidence/i) as HTMLInputElement)
        .value.length
    ).toBe(2811);

    // Attempting to save while still over limit refuses and preserves raw localStorage
    fireEvent.click(
      screen.getByRole('button', { name: /Approve & Save Active Profile/i })
    );
    expect(screen.getByRole('alert').textContent).toMatch(/Professional Summary/i);
    const stillUntouched = JSON.parse(
      window.localStorage.getItem('hitai_tenant_usr_default_workspace_v2') || '{}'
    );
    expect(stillUntouched.profile.summary.length).toBe(4490);
    expect(stillUntouched.profile.projects[0].evidence.length).toBe(2811);
    expect(stillUntouched.profile.skills).toHaveLength(70);

    // User explicitly applies schema-fitted shortening and saves
    fireEvent.click(
      screen.getByRole('button', { name: /Apply Schema-Fitted Shortening to Form/i })
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Approve & Save Active Profile/i })
    );

    expect(screen.getByRole('status').textContent).toMatch(/Saved & activated/i);
    expect(screen.queryByTestId('legacy-profile-limit-notice')).toBeNull();
  });

  test('7. CV extractor emits explicit truncationWarnings when project evidence exceeds 2,000 chars (and none when within limits)', async () => {
    const withinLimitCv = `
Deniz Kaya
Full-Stack Engineer

Projects
${LONG_PROJECT_PARAGRAPH}
    `;
    const withinResult = extractStructuredProfileFromText(withinLimitCv);
    expect(withinResult.truncationWarnings).toEqual([]);

    const over2000ProjectBullet =
      'Designed and shipped fault-tolerant PostgreSQL and Next.js RAG services with automated Playwright verification. '.repeat(
        25
      );
    expect(over2000ProjectBullet.length).toBeGreaterThan(2500);

    const overLimitCv = `
Deniz Kaya
Full-Stack Engineer

Projects
Hit.AI Platform
- ${over2000ProjectBullet}
    `;
    const overResult = extractStructuredProfileFromText(overLimitCv);
    expect(overResult.truncationWarnings.length).toBeGreaterThan(0);
    expect(overResult.truncationWarnings[0]).toMatch(/Project #1.*exceeded 2000 characters/i);
    expect(overResult.truncationWarnings[0]).toMatch(/Full CV text remains stored/i);
    expect(overResult.extractionNotes.join(' ')).toMatch(/exceeded 2000 characters/i);

    // Verify /api/cv/parse -> ProfileIntelligencePage renders cv-truncation-warning and preserves full raw CV text on save
    const { POST: parseCvPost } = await import('@/app/api/cv/parse/route');
    const originalFetch = global.fetch;
    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/cv/parse')) {
        return parseCvPost(new Request('http://localhost/api/cv/parse', init));
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      render(<ProfileIntelligencePage />);
      fireEvent.change(screen.getByLabelText(/Or Paste Resume Text/i), {
        target: { value: overLimitCv },
      });
      fireEvent.click(screen.getByRole('button', { name: /Parse & Extract Facts/i }));

      const warningBox = await screen.findByTestId('cv-truncation-warning');
      expect(warningBox.textContent).toMatch(/exceeded 2000 characters/i);
      expect(warningBox.textContent).toMatch(/full CV text is still saved/i);

      fireEvent.click(
        screen.getByRole('button', { name: /Approve & Save Active Profile/i })
      );

      const savedData = JSON.parse(
        window.localStorage.getItem('hitai_tenant_usr_default_workspace_v2') || '{}'
      );
      expect(savedData.resumes).toHaveLength(1);
      // Full unshortened CV text remains stored in the saved resume version!
      expect(savedData.resumes[0].rawText.length).toBeGreaterThan(2500);
      expect(savedData.profile.projects[0].evidence.length).toBeLessThanOrEqual(2000);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
