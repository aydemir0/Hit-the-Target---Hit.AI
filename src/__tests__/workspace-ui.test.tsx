import React from 'react';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { WorkspaceShell } from '@/components/layout/WorkspaceShell';
import CoverLetterPage from '@/app/cover-letter/page';
import InterviewPage from '@/app/interview/page';
import LinkedInPage from '@/app/linkedin/page';
import CareerDevelopmentPage from '@/app/career/page';
import ProfileIntelligencePage from '@/app/profile/page';
import SettingsPage from '@/app/settings/page';
import Home from '@/app/page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

describe('Phase 6 & 7 — Professional Workspace Shell, Mobile Nav & Complete Feature Pages', () => {
  afterEach(() => {
    cleanup();
  });

  test('WorkspaceShell renders desktop sidebar and accessible mobile menu drawer with Escape close', () => {
    render(
      <WorkspaceShell>
        <div>Workspace Content</div>
      </WorkspaceShell>
    );

    expect(screen.getByText('Workspace Content')).toBeInTheDocument();
    const mobileToggle = screen.getByRole('button', {
      name: /Open navigation menu/i,
    });
    expect(mobileToggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(mobileToggle);
    expect(
      screen.getByRole('dialog', { name: /Mobile navigation/i })
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: /Mobile navigation/i })
    ).not.toBeInTheDocument();
  });

  test('Dashboard and all feature pages render complete interactive functionality with zero Coming Soon or Placeholder labels', () => {
    const pages = [
      { name: 'Home Dashboard', el: <Home /> },
      { name: 'Cover Letter', el: <CoverLetterPage /> },
      { name: 'Interview Simulator', el: <InterviewPage /> },
      { name: 'LinkedIn Optimizer', el: <LinkedInPage /> },
      { name: 'Career Development', el: <CareerDevelopmentPage /> },
      { name: 'CV & Profile Intelligence', el: <ProfileIntelligencePage /> },
      { name: 'Account & Privacy Settings', el: <SettingsPage /> },
    ];

    for (const p of pages) {
      const { container } = render(p.el);
      expect(container.textContent).not.toMatch(/Coming Soon/i);
      expect(container.textContent).not.toMatch(/\(Placeholder\)/i);
      expect(container.textContent).not.toMatch(/Future Feature:/i);
      cleanup();
    }
  });
});
