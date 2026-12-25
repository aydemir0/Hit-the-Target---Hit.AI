import { describe, test, expect, beforeEach } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import {
  InMemoryIsolatedCareerRepository,
  UnauthorizedOwnershipError,
  migrateLocalStorageApplications,
} from '@/lib/db/career-repository';
import type { JobApplication } from '@/types';

describe('Phase 4 — Supabase Migrations, RLS Policy Verification, Ownership & LocalStorage Migration', () => {
  let repo: InMemoryIsolatedCareerRepository;

  beforeEach(() => {
    repo = new InMemoryIsolatedCareerRepository();
  });

  test('versioned SQL migrations define all 12 domain tables, pgvector extension, and strict auth.uid() = user_id RLS policies', async () => {
    const schemaSql = await fs.readFile(
      path.join(
        process.cwd(),
        'supabase',
        'migrations',
        '20261225000100_init_hitai_schema.sql'
      ),
      'utf-8'
    );
    const rlsSql = await fs.readFile(
      path.join(
        process.cwd(),
        'supabase',
        'migrations',
        '20261225000200_rls_policies_and_vector_rpc.sql'
      ),
      'utf-8'
    );

    expect(schemaSql).toContain('CREATE EXTENSION IF NOT EXISTS vector');
    const requiredTables = [
      'user_accounts',
      'candidate_profiles',
      'candidate_skills',
      'candidate_education',
      'candidate_experiences',
      'candidate_projects',
      'resumes',
      'resume_chunks',
      'job_postings',
      'job_applications',
      'ai_analysis_results',
      'interview_practice_sessions',
    ];

    for (const table of requiredTables) {
      expect(schemaSql).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(rlsSql).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`
      );
      expect(rlsSql).toContain(
        `ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY`
      );
    }

    expect(rlsSql).toContain('(SELECT auth.uid()) = user_id');
    expect(rlsSql).toContain('FUNCTION public.match_resume_chunks');
  });

  test('enforces strict user ownership across profiles, resumes, applications, and analyses (prevents cross-user access)', async () => {
    await repo.upsertCandidateProfile('user-alice', {
      fullName: 'Alice Engineer',
      targetRole: 'Backend Developer',
      experienceLevel: 'Mid',
      skills: ['Node.js', 'PostgreSQL'],
      projects: [],
    });

    const aliceApp = await repo.createJobApplication('user-alice', {
      companyName: 'Stripe',
      jobTitle: 'Backend Engineer',
      status: 'Applied',
      applicationDate: '2026-12-01',
      notes: 'Private referral note',
    });

    // User Bob cannot see Alice's profile or job applications
    const bobProfile = await repo.getCandidateProfile('user-bob');
    expect(bobProfile).toBeNull();

    const bobApps = await repo.listJobApplications('user-bob');
    expect(bobApps).toHaveLength(0);

    // User Bob attempting to update or delete Alice's application throws UnauthorizedOwnershipError
    await expect(
      repo.updateJobApplication('user-bob', aliceApp.id, { status: 'Rejected' })
    ).rejects.toThrow(UnauthorizedOwnershipError);

    await expect(
      repo.deleteJobApplication('user-bob', aliceApp.id)
    ).rejects.toThrow(UnauthorizedOwnershipError);

    // Alice still owns her untouched record
    const aliceApps = await repo.listJobApplications('user-alice');
    expect(aliceApps).toHaveLength(1);
    expect(aliceApps[0]?.status).toBe('Applied');
  });

  test('migrates existing localStorage job tracker records safely and idempotently without duplicates or data loss', async () => {
    const legacyApps: JobApplication[] = [
      {
        id: 'local-1',
        companyName: 'Vercel',
        jobTitle: 'Frontend Engineer',
        status: 'Interview',
        applicationDate: '2026-11-15',
        notes: 'Next.js App Router role',
      },
      {
        id: 'local-2',
        companyName: 'Linear',
        jobTitle: 'Product Engineer',
        status: 'Applied',
        applicationDate: '2026-11-20',
      },
    ];

    const firstMigration = await migrateLocalStorageApplications(
      repo,
      'user-alice',
      legacyApps
    );
    expect(firstMigration.migratedCount).toBe(2);
    expect(firstMigration.skippedDuplicates).toBe(0);

    // Running migration a second time is idempotent (0 duplicates created)
    const secondMigration = await migrateLocalStorageApplications(
      repo,
      'user-alice',
      legacyApps
    );
    expect(secondMigration.migratedCount).toBe(0);
    expect(secondMigration.skippedDuplicates).toBe(2);

    const stored = await repo.listJobApplications('user-alice');
    expect(stored).toHaveLength(2);
  });
});
