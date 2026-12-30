import React from 'react';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { WorkspaceShell } from '@/components/layout/WorkspaceShell';
import ProfileIntelligencePage from '@/app/profile/page';
import SettingsPage from '@/app/settings/page';
import { JobApplicationTracker } from '@/components/JobApplicationTracker';

vi.mock('next/navigation', () => ({
  usePathname: () => '/profile',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

describe('Paket 4.2 — Browser localStorage Quota, Blocked Storage & Corrupt JSON Backup Resilience', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  test('1. QuotaExceededError on profile save is caught safely, displays a clear user-facing storage error, and does not falsely claim save succeeded', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Setting the value exceeded the quota.', 'QuotaExceededError');
    });

    render(
      <WorkspaceShell>
        <ProfileIntelligencePage />
      </WorkspaceShell>
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Deniz Kaya' },
    });
    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Backend Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/Verified Skills/i), {
      target: { value: 'TypeScript, Node.js, PostgreSQL' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Approve & Save Active Profile/i })
    );

    const banner = screen.getByTestId('workspace-storage-error-banner');
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).toMatch(/quota|storage is full/i);
    expect(screen.queryByText(/Saved & activated/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Candidate profile saved and activated/i)
    ).not.toBeInTheDocument();
  });

  test('2. Blocked storage (SecurityError) during account switch is caught safely and surfaces a clear error instead of claiming switch succeeded', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    render(
      <WorkspaceShell>
        <SettingsPage />
      </WorkspaceShell>
    );

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'ayse@example.com' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: /Create \/ Switch Isolated Account/i,
      })
    );

    expect(
      screen.getByTestId('workspace-storage-error-banner').textContent
    ).toMatch(/storage|blocked|unavailable|could not be saved/i);
    expect(
      screen.queryByText(/Switched to isolated workspace account/i)
    ).not.toBeInTheDocument();
  });

  test('3. Corrupt JSON in localStorage is backed up verbatim before falling back or overwriting with new workspace writes, and alerts the user', () => {
    const rawCorruptPayload =
      '{ "profile": { "fullName": "Ayse Demir", "skills": ["Go" BROKEN_JSON';
    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      rawCorruptPayload
    );

    render(
      <WorkspaceShell>
        <JobApplicationTracker />
      </WorkspaceShell>
    );

    // User is alerted about corrupt JSON recovery & backup
    const banner = screen.getByTestId('workspace-storage-error-banner');
    expect(banner.textContent).toMatch(/corrupt|backup/i);

    // Now perform a new write that updates hitai_tenant_usr_default_workspace_v2
    fireEvent.change(screen.getByLabelText(/Company Name/i), {
      target: { value: 'Acme Robotics' },
    });
    fireEvent.change(screen.getByLabelText(/Job Title/i), {
      target: { value: 'Systems Engineer' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Add Application/i })
    );

    // Verify original raw corrupt payload was backed up verbatim and NOT lost!
    const allKeys = Array.from(
      { length: window.localStorage.length },
      (_, idx) => window.localStorage.key(idx)
    ).filter((k): k is string => Boolean(k));

    const backupKeys = allKeys.filter((k) =>
      k.startsWith('hitai_corrupt_backup_')
    );
    expect(backupKeys.length).toBeGreaterThanOrEqual(1);
    const backedUpValues = backupKeys.map((k) =>
      window.localStorage.getItem(k)
    );
    expect(backedUpValues).toContain(rawCorruptPayload);
  });
});
