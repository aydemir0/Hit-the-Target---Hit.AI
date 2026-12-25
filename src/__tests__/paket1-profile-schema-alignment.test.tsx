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
    expect(['Apply', 'Maybe', 'Skip']).toContain(result.recommendation);
  });
});
