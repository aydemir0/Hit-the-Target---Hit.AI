import React from 'react';
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import ProfileIntelligencePage from '@/app/profile/page';
import LinkedInPage from '@/app/linkedin/page';
import InterviewPage from '@/app/interview/page';

const ACTIVE_ACCOUNT_KEY = 'hitai_active_account_v2';
const ACCOUNTS_REGISTRY_KEY = 'hitai_accounts_registry_v2';

function setTenantProfile(
  userId: string,
  profile: {
    fullName: string;
    targetRole: string;
    experienceLevel: string;
    yearsOfExperience: number;
    summary: string;
    skills: string[];
    projects: Array<{ name: string; evidence: string }>;
    isDemoFixture: boolean;
  } | null
) {
  window.localStorage.setItem(
    `hitai_tenant_${userId}_v2`,
    JSON.stringify({
      profile,
      resumes: [],
      applications: [],
      analyses: [],
      interviewHistory: [],
      completedMilestones: [],
      legacyMigrated: false,
    })
  );
  window.dispatchEvent(new Event('storage'));
}

describe('Paket 1.1 — Profile, LinkedIn, and Interview form sync without demo overwrite', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  test('Profile page opens with empty form fields when no personal profile is saved (never pre-fills Demo Candidate)', () => {
    render(<ProfileIntelligencePage />);

    expect((screen.getByLabelText(/Full Name/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Verified Skills/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Professional Summary/i) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/Key Project \/ Role Title/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Key Project \/ Experience Evidence/i) as HTMLInputElement).value).toBe('');
  });

  test('Profile page populates from storage update, switches cleanly on account change, and preserves in-progress user typing', () => {
    render(<ProfileIntelligencePage />);

    // Simulate profile arriving from storage after initial render (e.g. post-hydration)
    act(() => {
      setTenantProfile('usr_default_workspace', {
        fullName: 'Gerçek Kullanıcı',
        targetRole: 'Backend Engineer',
        experienceLevel: 'Mid',
        yearsOfExperience: 3,
        summary: 'Builds Python APIs.',
        skills: ['Python', 'Django'],
        projects: [{ name: 'API Hub', evidence: 'Built Django REST API' }],
        isDemoFixture: false,
      });
    });

    expect((screen.getByLabelText(/Full Name/i) as HTMLInputElement).value).toBe(
      'Gerçek Kullanıcı'
    );
    expect((screen.getByLabelText(/Verified Skills/i) as HTMLInputElement).value).toBe(
      'Python, Django'
    );

    // User starts typing — a subsequent background profile update must NOT overwrite in-progress text
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Yazmakta Olduğum İsim' },
    });

    act(() => {
      setTenantProfile('usr_default_workspace', {
        fullName: 'Background Update Name',
        targetRole: 'Backend Engineer',
        experienceLevel: 'Mid',
        yearsOfExperience: 3,
        summary: 'Updated in background.',
        skills: ['Python', 'Django', 'PostgreSQL'],
        projects: [],
        isDemoFixture: false,
      });
    });

    expect((screen.getByLabelText(/Full Name/i) as HTMLInputElement).value).toBe(
      'Yazmakta Olduğum İsim'
    );

    // Switching to another account must refresh the form to that account's data (empty)
    const secondAccount = {
      userId: 'usr_second_account',
      email: 'second@example.com',
      displayName: 'Second User',
      authProvider: 'local-isolated',
      allowAiProcessing: true,
    };
    act(() => {
      window.localStorage.setItem(ACTIVE_ACCOUNT_KEY, JSON.stringify(secondAccount));
      window.localStorage.setItem(ACCOUNTS_REGISTRY_KEY, JSON.stringify([secondAccount]));
      window.dispatchEvent(new Event('storage'));
    });

    expect((screen.getByLabelText(/Full Name/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Verified Skills/i) as HTMLInputElement).value).toBe('');
  });

  test('LinkedIn page opens empty when no profile is saved, syncs saved profile, and preserves user typing', () => {
    render(<LinkedInPage />);

    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/About \/ Summary Section/i) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/Skills & Featured Projects/i) as HTMLTextAreaElement).value).toBe('');

    act(() => {
      setTenantProfile('usr_default_workspace', {
        fullName: 'Gerçek Kullanıcı',
        targetRole: 'Python Backend Engineer',
        experienceLevel: 'Mid',
        yearsOfExperience: 3,
        summary: 'Python and Django backend developer.',
        skills: ['Python', 'Django'],
        projects: [],
        isDemoFixture: false,
      });
    });

    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe(
      'Python Backend Engineer'
    );
    expect((screen.getByLabelText(/About \/ Summary Section/i) as HTMLTextAreaElement).value).toBe(
      'Python and Django backend developer.'
    );

    // User typing must not be overwritten by later store updates on the same account
    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Staff Python Architect' },
    });
    act(() => {
      setTenantProfile('usr_default_workspace', {
        fullName: 'Gerçek Kullanıcı',
        targetRole: 'Other Role',
        experienceLevel: 'Mid',
        yearsOfExperience: 3,
        summary: 'Other summary.',
        skills: ['Python'],
        projects: [],
        isDemoFixture: false,
      });
    });
    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe(
      'Staff Python Architect'
    );
  });

  test('Interview page opens with empty targetRole when no profile is saved, syncs saved profile, and preserves user typing', () => {
    render(<InterviewPage />);

    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe('');

    act(() => {
      setTenantProfile('usr_default_workspace', {
        fullName: 'Gerçek Kullanıcı',
        targetRole: 'Platform Engineer',
        experienceLevel: 'Senior',
        yearsOfExperience: 6,
        summary: 'Platform infrastructure engineer.',
        skills: ['Go', 'Kubernetes'],
        projects: [],
        isDemoFixture: false,
      });
    });

    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe(
      'Platform Engineer'
    );

    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Principal SRE' },
    });
    act(() => {
      setTenantProfile('usr_default_workspace', {
        fullName: 'Gerçek Kullanıcı',
        targetRole: 'Changed Role',
        experienceLevel: 'Senior',
        yearsOfExperience: 6,
        summary: 'Changed.',
        skills: ['Go'],
        projects: [],
        isDemoFixture: false,
      });
    });
    expect((screen.getByLabelText(/Target Role/i) as HTMLInputElement).value).toBe(
      'Principal SRE'
    );
  });
});
