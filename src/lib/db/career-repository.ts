import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import type {
  JobApplication,
  ResumeVersionRecord,
  SavedAIAnalysisRecord,
  UserAccountSettings,
} from '@/types';

export class UnauthorizedOwnershipError extends Error {
  constructor(message = 'Unauthorized: cannot access or modify another user record.') {
    super(message);
    this.name = 'UnauthorizedOwnershipError';
  }
}

interface OwnedJobApplication extends JobApplication {
  userId: string;
  externalLocalId?: string;
}

export interface MigrationSummary {
  migratedCount: number;
  skippedDuplicates: number;
  totalUserApplications: number;
}

export interface CareerRepository {
  getCandidateProfile(userId: string): Promise<CandidateProfileInput | null>;
  upsertCandidateProfile(
    userId: string,
    profile: CandidateProfileInput
  ): Promise<CandidateProfileInput>;
  listJobApplications(userId: string): Promise<JobApplication[]>;
  createJobApplication(
    userId: string,
    input: Omit<JobApplication, 'id'> & { externalLocalId?: string }
  ): Promise<JobApplication>;
  updateJobApplication(
    userId: string,
    applicationId: string,
    patch: Partial<Omit<JobApplication, 'id'>>
  ): Promise<JobApplication>;
  deleteJobApplication(userId: string, applicationId: string): Promise<void>;
  listResumes(userId: string): Promise<ResumeVersionRecord[]>;
  saveResumeVersion(
    userId: string,
    input: Omit<ResumeVersionRecord, 'id' | 'userId' | 'versionNumber' | 'createdAt'>
  ): Promise<ResumeVersionRecord>;
  setActiveResume(
    userId: string,
    resumeId: string
  ): Promise<ResumeVersionRecord>;
  saveAnalysisResult(
    userId: string,
    record: Omit<SavedAIAnalysisRecord, 'id' | 'userId' | 'createdAt'>
  ): Promise<SavedAIAnalysisRecord>;
  listAnalysisResults(userId: string): Promise<SavedAIAnalysisRecord[]>;
  getAccountSettings(userId: string, email?: string): Promise<UserAccountSettings>;
  updateAccountSettings(
    userId: string,
    patch: Partial<Omit<UserAccountSettings, 'userId'>>
  ): Promise<UserAccountSettings>;
  deleteAllUserData(userId: string): Promise<void>;
}

/**
 * Multi-tenant isolated repository enforcing strict `userId` ownership checks
 * equivalent to PostgreSQL Row Level Security (`auth.uid() = user_id`).
 */
export class InMemoryIsolatedCareerRepository implements CareerRepository {
  private profiles = new Map<string, CandidateProfileInput>();
  private applications = new Map<string, OwnedJobApplication>();
  private resumes = new Map<string, ResumeVersionRecord>();
  private analyses = new Map<string, SavedAIAnalysisRecord>();
  private settings = new Map<string, UserAccountSettings>();

  private assertValidUserId(userId: string): void {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedOwnershipError('Authentication required: missing userId.');
    }
  }

  async getCandidateProfile(userId: string): Promise<CandidateProfileInput | null> {
    this.assertValidUserId(userId);
    const found = this.profiles.get(userId);
    return found ? structuredClone(found) : null;
  }

  async upsertCandidateProfile(
    userId: string,
    profile: CandidateProfileInput
  ): Promise<CandidateProfileInput> {
    this.assertValidUserId(userId);
    const normalized: CandidateProfileInput = {
      ...structuredClone(profile),
      isDemoFixture: false,
    };
    this.profiles.set(userId, normalized);
    return structuredClone(normalized);
  }

  async listJobApplications(userId: string): Promise<JobApplication[]> {
    this.assertValidUserId(userId);
    const list: JobApplication[] = [];
    for (const app of this.applications.values()) {
      if (app.userId === userId) {
        const { userId: _owner, externalLocalId: _ext, ...clean } = app;
        void _owner;
        void _ext;
        list.push(structuredClone(clean));
      }
    }
    return list;
  }

  async createJobApplication(
    userId: string,
    input: Omit<JobApplication, 'id'> & { externalLocalId?: string }
  ): Promise<JobApplication> {
    this.assertValidUserId(userId);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const stored: OwnedJobApplication = {
      ...structuredClone(input),
      id,
      userId,
      updatedAt: now,
    };
    this.applications.set(id, stored);
    const { userId: _owner, externalLocalId: _ext, ...clean } = stored;
    void _owner;
    void _ext;
    return clean;
  }

  async updateJobApplication(
    userId: string,
    applicationId: string,
    patch: Partial<Omit<JobApplication, 'id'>>
  ): Promise<JobApplication> {
    this.assertValidUserId(userId);
    const existing = this.applications.get(applicationId);
    if (!existing || existing.userId !== userId) {
      throw new UnauthorizedOwnershipError();
    }
    const updated: OwnedJobApplication = {
      ...existing,
      ...structuredClone(patch),
      id: existing.id,
      userId: existing.userId,
      updatedAt: new Date().toISOString(),
    };
    this.applications.set(applicationId, updated);
    const { userId: _owner, externalLocalId: _ext, ...clean } = updated;
    void _owner;
    void _ext;
    return clean;
  }

  async deleteJobApplication(userId: string, applicationId: string): Promise<void> {
    this.assertValidUserId(userId);
    const existing = this.applications.get(applicationId);
    if (!existing || existing.userId !== userId) {
      throw new UnauthorizedOwnershipError();
    }
    this.applications.delete(applicationId);
  }

  async listResumes(userId: string): Promise<ResumeVersionRecord[]> {
    this.assertValidUserId(userId);
    return Array.from(this.resumes.values())
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map((r) => structuredClone(r));
  }

  async saveResumeVersion(
    userId: string,
    input: Omit<ResumeVersionRecord, 'id' | 'userId' | 'versionNumber' | 'createdAt'>
  ): Promise<ResumeVersionRecord> {
    this.assertValidUserId(userId);
    const userResumes = await this.listResumes(userId);
    const nextVersion =
      userResumes.reduce((max, r) => Math.max(max, r.versionNumber), 0) + 1;

    if (input.isActive) {
      for (const [id, rec] of this.resumes.entries()) {
        if (rec.userId === userId && rec.isActive) {
          this.resumes.set(id, { ...rec, isActive: false });
        }
      }
    }

    const record: ResumeVersionRecord = {
      ...structuredClone(input),
      id: crypto.randomUUID(),
      userId,
      versionNumber: nextVersion,
      createdAt: new Date().toISOString(),
    };
    this.resumes.set(record.id, record);
    return structuredClone(record);
  }

  async setActiveResume(
    userId: string,
    resumeId: string
  ): Promise<ResumeVersionRecord> {
    this.assertValidUserId(userId);
    const target = this.resumes.get(resumeId);
    if (!target || target.userId !== userId) {
      throw new UnauthorizedOwnershipError();
    }
    for (const [id, rec] of this.resumes.entries()) {
      if (rec.userId === userId) {
        this.resumes.set(id, { ...rec, isActive: id === resumeId });
      }
    }
    const updated = this.resumes.get(resumeId)!;
    return structuredClone(updated);
  }

  async saveAnalysisResult(
    userId: string,
    record: Omit<SavedAIAnalysisRecord, 'id' | 'userId' | 'createdAt'>
  ): Promise<SavedAIAnalysisRecord> {
    this.assertValidUserId(userId);
    const created: SavedAIAnalysisRecord = {
      ...structuredClone(record),
      id: crypto.randomUUID(),
      userId,
      createdAt: new Date().toISOString(),
    };
    this.analyses.set(created.id, created);
    return structuredClone(created);
  }

  async listAnalysisResults(userId: string): Promise<SavedAIAnalysisRecord[]> {
    this.assertValidUserId(userId);
    return Array.from(this.analyses.values())
      .filter((a) => a.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => structuredClone(a));
  }

  async getAccountSettings(
    userId: string,
    email = 'local.user@workspace.local'
  ): Promise<UserAccountSettings> {
    this.assertValidUserId(userId);
    const existing = this.settings.get(userId);
    if (existing) return structuredClone(existing);
    const defaults: UserAccountSettings = {
      userId,
      email,
      displayName: email.split('@')[0] || 'Candidate',
      allowAiProcessing: true,
      privacyTelemetryOptIn: false,
      themePreference: 'system',
    };
    this.settings.set(userId, defaults);
    return structuredClone(defaults);
  }

  async updateAccountSettings(
    userId: string,
    patch: Partial<Omit<UserAccountSettings, 'userId'>>
  ): Promise<UserAccountSettings> {
    const current = await this.getAccountSettings(userId);
    const updated: UserAccountSettings = {
      ...current,
      ...patch,
      userId,
    };
    this.settings.set(userId, updated);
    return structuredClone(updated);
  }

  async deleteAllUserData(userId: string): Promise<void> {
    this.assertValidUserId(userId);
    this.profiles.delete(userId);
    this.settings.delete(userId);
    for (const [id, app] of this.applications.entries()) {
      if (app.userId === userId) this.applications.delete(id);
    }
    for (const [id, res] of this.resumes.entries()) {
      if (res.userId === userId) this.resumes.delete(id);
    }
    for (const [id, an] of this.analyses.entries()) {
      if (an.userId === userId) this.analyses.delete(id);
    }
  }
}

/**
 * Safely and idempotently migrates localStorage job applications into an authenticated
 * user's persistent repository without overwriting or duplicating existing records.
 */
export async function migrateLocalStorageApplications(
  repo: CareerRepository,
  userId: string,
  localApplications: JobApplication[]
): Promise<MigrationSummary> {
  const existing = await repo.listJobApplications(userId);
  const existingFingerprints = new Set(
    existing.map(
      (a) =>
        `${a.companyName.trim().toLowerCase()}::${a.jobTitle
          .trim()
          .toLowerCase()}::${a.applicationDate}`
    )
  );

  let migratedCount = 0;
  let skippedDuplicates = 0;

  for (const app of localApplications) {
    if (!app.companyName?.trim() || !app.jobTitle?.trim() || !app.applicationDate) {
      continue;
    }
    const fingerprint = `${app.companyName.trim().toLowerCase()}::${app.jobTitle
      .trim()
      .toLowerCase()}::${app.applicationDate}`;

    if (existingFingerprints.has(fingerprint)) {
      skippedDuplicates += 1;
      continue;
    }

    const { id: localId, ...rest } = app;
    await repo.createJobApplication(userId, {
      ...rest,
      externalLocalId: localId,
    });
    existingFingerprints.add(fingerprint);
    migratedCount += 1;
  }

  const finalApps = await repo.listJobApplications(userId);
  return {
    migratedCount,
    skippedDuplicates,
    totalUserApplications: finalApps.length,
  };
}
