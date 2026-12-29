import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProfileIntelligencePage from '@/app/profile/page';

describe('Paket 3.5 — Preserve All Extracted CV Fields, Edit Multiple Projects/Experiences, and Keep Active CV Raw Text on Edit', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    cleanup();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  test('1. Parsing a CV with multiple experiences, multiple projects, and education preserves all extracted fields and supports editing/adding entries before saving', async () => {
    const fullCvRawText = `
Selin Arslan
Senior Software Engineer

Summary
8 years of experience building distributed backend services with TypeScript, Go, PostgreSQL, and Docker.

Skills
TypeScript, Go, PostgreSQL, Docker, Kubernetes

Experience
Senior Backend Engineer — CloudScale (2022 - Present)
- Led Go and PostgreSQL billing microservices handling high-throughput traffic.
Software Engineer — DataFlow (2019 - 2022)
- Built TypeScript and Docker event pipelines with integration test suites.

Projects
Hit.AI Platform
- Built evidence-based career assistant with Next.js and TypeScript.
Distributed Queue
- Designed Go worker pool backed by PostgreSQL SKIP LOCKED.
Schema Guard
- Created runtime schema validator CLI.

Education
M.Sc. Computer Engineering — METU (2019)
B.Sc. Computer Science — Bilkent University (2017)
    `.trim();

    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        document: {
          cleanText: fullCvRawText,
          sourceType: 'pdf',
          fileName: 'selin-arslan-cv.pdf',
          wordCount: 120,
        },
        extractedProfile: {
          fullName: 'Selin Arslan',
          targetRole: 'Senior Software Engineer',
          experienceLevel: 'Senior',
          yearsOfExperience: 8,
          summary:
            '8 years of experience building distributed backend services with TypeScript, Go, PostgreSQL, and Docker.',
          skills: ['TypeScript', 'Go', 'PostgreSQL', 'Docker', 'Kubernetes'],
          experiences: [
            {
              role: 'Senior Backend Engineer',
              company: 'CloudScale',
              duration: '2022 - Present',
              description:
                'Led Go and PostgreSQL billing microservices handling high-throughput traffic.',
            },
            {
              role: 'Software Engineer',
              company: 'DataFlow',
              duration: '2019 - 2022',
              description:
                'Built TypeScript and Docker event pipelines with integration test suites.',
            },
          ],
          projects: [
            {
              name: 'Hit.AI Platform',
              evidence:
                'Built evidence-based career assistant with Next.js and TypeScript.',
            },
            {
              name: 'Distributed Queue',
              evidence: 'Designed Go worker pool backed by PostgreSQL SKIP LOCKED.',
            },
            {
              name: 'Schema Guard',
              evidence: 'Created runtime schema validator CLI.',
            },
          ],
          education: [
            {
              degree: 'M.Sc. Computer Engineering',
              institution: 'METU',
              year: '2019',
            },
            {
              degree: 'B.Sc. Computer Science',
              institution: 'Bilkent University',
              year: '2017',
            },
          ],
          isDemoFixture: false,
        },
        chunksPreview: [{ id: 'c1' }, { id: 'c2' }],
        extractionNotes: [],
        truncationWarnings: [],
      }),
    }) as unknown as typeof fetch;

    render(<ProfileIntelligencePage />);

    fireEvent.change(screen.getByLabelText(/Or Paste Resume Text/i), {
      target: { value: fullCvRawText },
    });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Extract Facts/i }));

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Full Name/i) as HTMLInputElement).value
      ).toBe('Selin Arslan');
    });

    // Edit Experience #2 and Project #2 directly in the multi-item editor
    const exp2Role = screen.getByLabelText(/Experience #2 Role/i) as HTMLInputElement;
    expect(exp2Role.value).toBe('Software Engineer');
    fireEvent.change(exp2Role, {
      target: { value: 'Backend Software Engineer' },
    });

    const proj2Title = screen.getByLabelText(/Project #2 Title/i) as HTMLInputElement;
    expect(proj2Title.value).toBe('Distributed Queue');
    fireEvent.change(proj2Title, {
      target: { value: 'Distributed Go Queue' },
    });

    // Add a 4th project using the Add Project button
    fireEvent.click(screen.getByRole('button', { name: /Add Project/i }));
    fireEvent.change(screen.getByLabelText(/Project #4 Title/i), {
      target: { value: 'Observability SDK' },
    });
    fireEvent.change(screen.getByLabelText(/Project #4 Evidence/i), {
      target: { value: 'Shipped OpenTelemetry tracing instrumentation in Go.' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Approve & Save Active Profile/i })
    );

    const storedRaw = window.localStorage.getItem(
      'hitai_tenant_usr_default_workspace_v2'
    );
    expect(storedRaw).not.toBeNull();
    const stored = JSON.parse(storedRaw!);

    expect(stored.profile.experiences).toHaveLength(2);
    expect(stored.profile.experiences[0].company).toBe('CloudScale');
    expect(stored.profile.experiences[1].role).toBe('Backend Software Engineer');
    expect(stored.profile.experiences[1].company).toBe('DataFlow');

    expect(stored.profile.projects).toHaveLength(4);
    expect(stored.profile.projects[1].name).toBe('Distributed Go Queue');
    expect(stored.profile.projects[2].name).toBe('Schema Guard');
    expect(stored.profile.projects[3].name).toBe('Observability SDK');

    expect(stored.profile.education).toHaveLength(2);
    expect(stored.profile.education[0].institution).toBe('METU');
    expect(stored.profile.education[1].institution).toBe('Bilkent University');
  });

  test('2. Editing an already-saved profile uses the active CV rawText instead of replacing it with short form fields', () => {
    const detailedOriginalRawCv = `
Selin Arslan
Senior Software Engineer

Summary
8 years of experience building distributed backend services.

Detailed Architecture Appendix
Designed multi-region PostgreSQL logical replication, zero-downtime schema migrations, Kubernetes admission webhooks, and chaos testing harnesses across 14 production clusters.
    `.trim();

    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      JSON.stringify({
        profile: {
          fullName: 'Selin Arslan',
          targetRole: 'Senior Software Engineer',
          experienceLevel: 'Senior',
          yearsOfExperience: 8,
          summary: '8 years of experience building distributed backend services.',
          skills: ['TypeScript', 'PostgreSQL', 'Kubernetes'],
          experiences: [
            {
              role: 'Senior Backend Engineer',
              company: 'CloudScale',
              duration: '2022 - Present',
              description: 'Owned PostgreSQL replication.',
            },
          ],
          projects: [
            {
              name: 'Replication Engine',
              evidence: 'Built zero-downtime migration runner.',
            },
          ],
          education: [
            {
              degree: 'B.Sc. Computer Science',
              institution: 'Bilkent University',
              year: '2017',
            },
          ],
          isDemoFixture: false,
        },
        resumes: [
          {
            id: 'res_initial_full_cv',
            userId: 'usr_default_workspace',
            versionNumber: 1,
            label: 'selin-full.pdf',
            sourceType: 'pdf',
            fileName: 'selin-full.pdf',
            rawText: detailedOriginalRawCv,
            extractedProfile: {
              fullName: 'Selin Arslan',
              targetRole: 'Senior Software Engineer',
              experienceLevel: 'Senior',
              yearsOfExperience: 8,
              skills: ['TypeScript', 'PostgreSQL', 'Kubernetes'],
              isDemoFixture: false,
            },
            isActive: true,
            reviewStatus: 'approved',
            chunkCount: 3,
            createdAt: '2026-12-25T10:00:00.000Z',
          },
        ],
        applications: [],
        analyses: [],
        interviewHistory: [],
        completedMilestones: [],
        legacyMigrated: true,
      })
    );
    window.dispatchEvent(new Event('storage'));

    render(<ProfileIntelligencePage />);

    // User edits Target Role on the saved profile without uploading a new CV
    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Staff Platform Engineer' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Approve & Save Active Profile/i })
    );

    const stored = JSON.parse(
      window.localStorage.getItem('hitai_tenant_usr_default_workspace_v2')!
    );
    const activeResume = stored.resumes.find(
      (r: { isActive: boolean }) => r.isActive
    );

    expect(stored.profile.targetRole).toBe('Staff Platform Engineer');
    expect(stored.profile.experiences).toHaveLength(1);
    expect(stored.profile.education).toHaveLength(1);
    expect(activeResume.rawText).toBe(detailedOriginalRawCv);
    expect(activeResume.rawText).toContain(
      'Kubernetes admission webhooks, and chaos testing harnesses across 14 production clusters.'
    );
  });
});
