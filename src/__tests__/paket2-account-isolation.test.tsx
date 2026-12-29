import React from 'react';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import {
  LEGACY_APPLICATIONS_KEY,
  useWorkspaceStore,
} from '@/lib/storage/use-workspace-store';
import SettingsPage from '@/app/settings/page';
import * as supabaseClientModule from '@/lib/supabase/client';

const ACTIVE_ACCOUNT_KEY = 'hitai_active_account_v2';
const ACCOUNTS_REGISTRY_KEY = 'hitai_accounts_registry_v2';

function StoreProbe({
  onSnapshot,
}: {
  onSnapshot: (snap: ReturnType<typeof useWorkspaceStore>) => void;
}) {
  const store = useWorkspaceStore();
  onSnapshot(store);
  return null;
}

describe('Paket 2.1 — Cross-account isolation, one-time legacy migration, UUID local IDs, and Supabase password guard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  test('second account cannot import default account applications via Run Safe Tracker Migration, and default account no longer mirrors writes to hitai_job_applications', () => {
    let store: ReturnType<typeof useWorkspaceStore> | null = null;
    render(<StoreProbe onSnapshot={(s) => { store = s; }} />);

    // First (default) account adds two applications
    act(() => {
      store!.setApplications([
        {
          id: 'app-user1-1',
          companyName: 'Stripe',
          jobTitle: 'Backend Engineer',
          status: 'Applied',
          applicationDate: '2026-12-20',
        },
        {
          id: 'app-user1-2',
          companyName: 'Linear',
          jobTitle: 'Product Engineer',
          status: 'Interview',
          applicationDate: '2026-12-21',
        },
      ]);
    });

    // Must NOT mirror default account writes into the shared legacy key
    expect(window.localStorage.getItem(LEGACY_APPLICATIONS_KEY)).toBeNull();

    // Switch to a second local account and attempt migration
    act(() => {
      store!.switchOrCreateAccount({ email: 'second@example.com' });
    });

    expect(store!.account.email).toBe('second@example.com');
    expect(store!.applications).toEqual([]);

    let migrationResult = { migratedCount: -1, skippedDuplicates: -1 };
    act(() => {
      migrationResult = store!.migrateLegacyApplications();
    });

    expect(migrationResult.migratedCount).toBe(0);
    expect(store!.applications).toEqual([]);
  });

  test('one-time migration from legacy hitai_job_applications imports unowned v1 data once, cleans up legacy key, and prevents a second account from importing it', () => {
    window.localStorage.setItem(
      LEGACY_APPLICATIONS_KEY,
      JSON.stringify([
        {
          id: 'legacy-v1-1',
          companyName: 'GitHub',
          jobTitle: 'Systems Engineer',
          status: 'Saved',
          applicationDate: '2026-11-10',
        },
      ])
    );
    window.dispatchEvent(new Event('storage'));

    let store: ReturnType<typeof useWorkspaceStore> | null = null;
    render(<StoreProbe onSnapshot={(s) => { store = s; }} />);

    expect(store!.legacyApplicationsCount).toBe(1);

    let firstMigration = { migratedCount: 0, skippedDuplicates: 0 };
    act(() => {
      firstMigration = store!.migrateLegacyApplications();
    });

    expect(firstMigration.migratedCount).toBe(1);
    expect(store!.applications).toHaveLength(1);
    expect(store!.applications[0]?.companyName).toBe('GitHub');

    // Legacy key is cleaned up after one-time migration
    expect(window.localStorage.getItem(LEGACY_APPLICATIONS_KEY)).toBeNull();

    // Second account cannot get the already-migrated legacy application
    act(() => {
      store!.switchOrCreateAccount({ email: 'other@example.com' });
    });
    let secondMigration = { migratedCount: -1, skippedDuplicates: -1 };
    act(() => {
      secondMigration = store!.migrateLegacyApplications();
    });
    expect(secondMigration.migratedCount).toBe(0);
    expect(store!.applications).toEqual([]);
  });

  test('stale legacy key left over from pre-upgrade default account mirror cannot be claimed by a second account, while default account keeps all its data', () => {
    const mirroredApp = {
      id: 'mirrored-1',
      companyName: 'Datadog',
      jobTitle: 'Staff Engineer',
      status: 'Applied',
      applicationDate: '2026-12-01',
    };
    // Simulate pre-upgrade browser state where usr_default_workspace had written to both keys
    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      JSON.stringify({
        profile: { fullName: 'Default Owner', skills: ['Go'], isDemoFixture: false },
        resumes: [],
        applications: [mirroredApp],
        analyses: [],
        interviewHistory: [],
        completedMilestones: [],
        legacyMigrated: false,
      })
    );
    window.localStorage.setItem(
      LEGACY_APPLICATIONS_KEY,
      JSON.stringify([mirroredApp])
    );
    window.dispatchEvent(new Event('storage'));

    let store: ReturnType<typeof useWorkspaceStore> | null = null;
    render(<StoreProbe onSnapshot={(s) => { store = s; }} />);

    // Default owner still sees all their data intact
    expect(store!.applications).toHaveLength(1);
    expect(store!.customProfile?.fullName).toBe('Default Owner');

    // Switch to a second user and run migration — must NOT receive Default Owner's mirrored app
    act(() => {
      store!.switchOrCreateAccount({ email: 'intruder@example.com' });
    });
    let res = { migratedCount: -1, skippedDuplicates: -1 };
    act(() => {
      res = store!.migrateLegacyApplications();
    });
    expect(res.migratedCount).toBe(0);
    expect(store!.applications).toEqual([]);

    // Switch back to Default Owner — their data is still 100% preserved
    act(() => {
      store!.switchOrCreateAccount({ email: 'workspace@local.hitai' });
    });
    expect(store!.applications).toHaveLength(1);
    expect(store!.applications[0]?.companyName).toBe('Datadog');
    expect(store!.customProfile?.fullName).toBe('Default Owner');
  });

  test('similar emails (ali.veli@gmail.com vs ali_veli@gmail.com) get distinct UUID-based IDs while existing accounts keep their pre-existing IDs and data', () => {
    // Pre-existing legacy deterministic account already in storage before upgrade
    const existingLegacyAccount = {
      userId: 'usr_existing_user_example_co',
      email: 'existing.user@example.com',
      displayName: 'Existing User',
      authProvider: 'local-isolated' as const,
      allowAiProcessing: true,
    };
    window.localStorage.setItem(
      ACCOUNTS_REGISTRY_KEY,
      JSON.stringify([existingLegacyAccount])
    );
    window.localStorage.setItem(
      `hitai_tenant_${existingLegacyAccount.userId}_v2`,
      JSON.stringify({
        profile: { fullName: 'Existing User Profile', skills: ['Rust'], isDemoFixture: false },
        resumes: [],
        applications: [
          {
            id: 'existing-app',
            companyName: 'Mozilla',
            jobTitle: 'Rust Engineer',
            status: 'Offer',
            applicationDate: '2026-12-10',
          },
        ],
        analyses: [],
        interviewHistory: [],
        completedMilestones: [],
        legacyMigrated: true,
      })
    );
    window.dispatchEvent(new Event('storage'));

    let store: ReturnType<typeof useWorkspaceStore> | null = null;
    render(<StoreProbe onSnapshot={(s) => { store = s; }} />);

    // Create ali.veli@gmail.com
    act(() => {
      store!.switchOrCreateAccount({ email: 'ali.veli@gmail.com' });
    });
    const aliDotId = store!.account.userId;
    act(() => {
      store!.saveCandidateProfile({
        fullName: 'Ali Dot Veli',
        skills: ['Python'],
        isDemoFixture: false,
      });
    });

    // Create ali_veli@gmail.com
    act(() => {
      store!.switchOrCreateAccount({ email: 'ali_veli@gmail.com' });
    });
    const aliUnderscoreId = store!.account.userId;

    expect(aliDotId).not.toBe(aliUnderscoreId);
    // UUID-based format check
    expect(aliDotId).toMatch(
      /^usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(aliUnderscoreId).toMatch(
      /^usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    // ali_veli must NOT see ali.veli's profile
    expect(store!.customProfile).toBeNull();

    // Switching to pre-existing account preserves its legacy userId and stored data
    act(() => {
      store!.switchOrCreateAccount({ email: 'existing.user@example.com' });
    });
    expect(store!.account.userId).toBe('usr_existing_user_example_co');
    expect(store!.customProfile?.fullName).toBe('Existing User Profile');
    expect(store!.applications).toHaveLength(1);
    expect(store!.applications[0]?.companyName).toBe('Mozilla');
  });

  test('Supabase mode blocks passwordless switching to listed accounts, and local mode explicitly warns that local accounts are not password-protected', () => {
    // 1. Local mode warning check
    const localRender = render(<SettingsPage />);
    expect(localRender.container.textContent).toMatch(/not password-protected/i);
    localRender.unmount();

    // 2. Supabase enabled with two registered accounts in localStorage
    const accA = {
      userId: 'sb-uid-111',
      email: 'alice@supabase.test',
      displayName: 'Alice SB',
      authProvider: 'supabase' as const,
      allowAiProcessing: true,
    };
    const accB = {
      userId: 'sb-uid-222',
      email: 'bob@supabase.test',
      displayName: 'Bob SB',
      authProvider: 'supabase' as const,
      allowAiProcessing: true,
    };
    window.localStorage.setItem(ACTIVE_ACCOUNT_KEY, JSON.stringify(accA));
    window.localStorage.setItem(
      ACCOUNTS_REGISTRY_KEY,
      JSON.stringify([accA, accB])
    );
    window.dispatchEvent(new Event('storage'));

    vi.spyOn(supabaseClientModule, 'isSupabaseConfigured').mockReturnValue(true);

    let store: ReturnType<typeof useWorkspaceStore> | null = null;
    render(
      <>
        <StoreProbe onSnapshot={(s) => { store = s; }} />
        <SettingsPage />
      </>
    );

    expect(store!.account.email).toBe('alice@supabase.test');

    // Passwordless quick-switch button for Bob SB must NOT exist when Supabase is active
    expect(screen.queryByRole('button', { name: 'Bob SB' })).toBeNull();

    // Calling switchOrCreateAccount directly without verified Supabase authentication must NOT switch active user
    act(() => {
      store!.switchOrCreateAccount({ email: 'bob@supabase.test' });
    });
    expect(store!.account.email).toBe('alice@supabase.test');
    expect(store!.account.userId).toBe('sb-uid-111');
  });
});
