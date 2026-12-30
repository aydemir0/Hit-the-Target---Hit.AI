'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import {
  normalizeCandidateProfileWithReport,
  type ProfileNormalizationReport,
} from '@/lib/ai/candidate-input-schema';
import { chunkResumeDocument } from '@/lib/rag/chunker';
import {
  InMemoryTenantVectorStore,
  type RetrievedChunkResult,
} from '@/lib/rag/retriever';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import type {
  JobApplication,
  ResumeVersionRecord,
  SavedAIAnalysisRecord,
} from '@/types';

export const LEGACY_APPLICATIONS_KEY = 'hitai_job_applications';
export const LEGACY_APPLICATIONS_OWNER_KEY = 'hitai_legacy_applications_owner_v2';
export const CORRUPT_STORAGE_BACKUP_PREFIX = 'hitai_corrupt_backup_';
const ACTIVE_ACCOUNT_KEY = 'hitai_active_account_v2';
const ACCOUNTS_REGISTRY_KEY = 'hitai_accounts_registry_v2';

export const DEMO_FIXTURE_PROFILE: CandidateProfileInput = {
  fullName: 'Demo Candidate (Fixture)',
  targetRole: 'Junior Full-Stack Software Engineer',
  experienceLevel: 'Junior',
  yearsOfExperience: 1,
  summary:
    'Explicitly labeled demo fixture profile used when you have not yet saved your own CV or candidate profile.',
  skills: ['TypeScript', 'React', 'Next.js', 'Git', 'REST APIs'],
  projects: [
    {
      name: 'Hit.AI',
      evidence:
        'Built and tested a Next.js career assistant with TypeScript, AI SDK streaming, generative UI, resilience states, Groq integration, and Vercel preview deployments.',
    },
  ],
  isDemoFixture: true,
};

export interface WorkspaceAccount {
  userId: string;
  email: string;
  displayName: string;
  authProvider: 'local-isolated' | 'supabase';
  allowAiProcessing: boolean;
}

export interface InterviewPracticeHistoryItem {
  id: string;
  targetRole: string;
  questionCount: number;
  answeredCount: number;
  averageScoreOutOf20: number;
  completedAt: string;
}

export interface UserWorkspaceData {
  profile: CandidateProfileInput | null;
  resumes: ResumeVersionRecord[];
  applications: JobApplication[];
  analyses: SavedAIAnalysisRecord[];
  interviewHistory: InterviewPracticeHistoryItem[];
  completedMilestones: string[];
  legacyMigrated: boolean;
}

const DEFAULT_ACCOUNT: WorkspaceAccount = {
  userId: 'usr_default_workspace',
  email: 'workspace@local.hitai',
  displayName: 'Local Workspace',
  authProvider: 'local-isolated',
  allowAiProcessing: true,
};

const EMPTY_USER_DATA: UserWorkspaceData = {
  profile: null,
  resumes: [],
  applications: [],
  analyses: [],
  interviewHistory: [],
  completedMilestones: [],
  legacyMigrated: false,
};

const listeners = new Set<() => void>();
let lastStorageError: string | null = null;
let lastStorageErrorKind: 'write' | 'corrupt' | null = null;
let storageHadItemsWhenErrorRecorded = false;
const dismissedCorruptNotices = new Set<string>();

function emitWorkspaceChange() {
  for (const listener of listeners) {
    listener();
  }
}

function safeStorageLength(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return window.localStorage.length;
  } catch {
    return 0;
  }
}

function safeGetStorageItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemoveStorageItem(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch (err) {
    recordStorageWriteFailure(err);
    emitWorkspaceChange();
    return false;
  }
}

function isQuotaExceededError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    if (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    ) {
      return true;
    }
  }
  if (err instanceof Error) {
    return /quota|exceeded|full/i.test(`${err.name} ${err.message}`);
  }
  return false;
}

function describeStorageWriteError(err: unknown): string {
  if (isQuotaExceededError(err)) {
    return 'Browser storage is full (localStorage quota exceeded). Your latest changes could not be saved — export a backup in Account & Privacy or remove older resume versions to free space.';
  }
  return 'Browser storage is blocked or unavailable in this browser context. Your latest changes could not be saved.';
}

function recordStorageWriteFailure(err: unknown): string {
  const message = describeStorageWriteError(err);
  lastStorageError = message;
  lastStorageErrorKind = 'write';
  storageHadItemsWhenErrorRecorded = safeStorageLength() > 0;
  return message;
}

function isExpectedJsonShapeValid(key: string, rawValue: string): boolean {
  if (!rawValue) return true;
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (
      key === ACCOUNTS_REGISTRY_KEY ||
      key === LEGACY_APPLICATIONS_KEY
    ) {
      return Array.isArray(parsed);
    }
    if (
      key === ACTIVE_ACCOUNT_KEY ||
      key.startsWith('hitai_tenant_')
    ) {
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    }
    return true;
  } catch {
    return false;
  }
}

function backupCorruptStoragePayload(
  key: string,
  rawValue: string
): { ok: boolean; backupKey?: string } {
  if (typeof window === 'undefined' || !rawValue) {
    return { ok: true };
  }

  const noticeSignature = `${key}::${rawValue}`;
  const primaryBackupKey = `${CORRUPT_STORAGE_BACKUP_PREFIX}${key}`;
  const existingPrimary = safeGetStorageItem(primaryBackupKey);

  if (existingPrimary === rawValue) {
    if (!dismissedCorruptNotices.has(noticeSignature) && !lastStorageError) {
      lastStorageError = `Corrupted workspace data was detected in "${key}". A verbatim backup copy was preserved under "${primaryBackupKey}" before loading a clean state.`;
      lastStorageErrorKind = 'corrupt';
      storageHadItemsWhenErrorRecorded = true;
    }
    return { ok: true, backupKey: primaryBackupKey };
  }

  const targetBackupKey =
    existingPrimary === null
      ? primaryBackupKey
      : `${primaryBackupKey}_${Date.now()}`;

  try {
    window.localStorage.setItem(targetBackupKey, rawValue);
    if (!dismissedCorruptNotices.has(noticeSignature)) {
      lastStorageError = `Corrupted workspace data was detected in "${key}". A verbatim backup copy was preserved under "${targetBackupKey}" before loading a clean state.`;
      lastStorageErrorKind = 'corrupt';
      storageHadItemsWhenErrorRecorded = true;
    }
    return { ok: true, backupKey: targetBackupKey };
  } catch (err) {
    const reason = describeStorageWriteError(err);
    lastStorageError = `Corrupted workspace data was detected in "${key}", and creating a backup copy failed: ${reason}`;
    lastStorageErrorKind = 'write';
    storageHadItemsWhenErrorRecorded = safeStorageLength() > 0;
    return { ok: false };
  }
}

function safeSetStorageItem(key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;

  // Never overwrite corrupt JSON in place without backing up the raw payload first
  const existingRaw = safeGetStorageItem(key);
  if (existingRaw && !isExpectedJsonShapeValid(key, existingRaw)) {
    const backup = backupCorruptStoragePayload(key, existingRaw);
    if (!backup.ok) {
      emitWorkspaceChange();
      return false;
    }
  }

  try {
    window.localStorage.setItem(key, value);
    if (lastStorageErrorKind === 'write') {
      lastStorageError = null;
      lastStorageErrorKind = null;
    }
    return true;
  } catch (err) {
    recordStorageWriteFailure(err);
    emitWorkspaceChange();
    return false;
  }
}

export function clearWorkspaceStorageError() {
  if (typeof window !== 'undefined') {
    const rawAccount = safeGetStorageItem(ACTIVE_ACCOUNT_KEY) || '';
    const rawRegistry = safeGetStorageItem(ACCOUNTS_REGISTRY_KEY) || '';
    const rawLegacy = safeGetStorageItem(LEGACY_APPLICATIONS_KEY) || '';
    if (rawAccount && !isExpectedJsonShapeValid(ACTIVE_ACCOUNT_KEY, rawAccount)) {
      dismissedCorruptNotices.add(`${ACTIVE_ACCOUNT_KEY}::${rawAccount}`);
    }
    if (
      rawRegistry &&
      !isExpectedJsonShapeValid(ACCOUNTS_REGISTRY_KEY, rawRegistry)
    ) {
      dismissedCorruptNotices.add(`${ACCOUNTS_REGISTRY_KEY}::${rawRegistry}`);
    }
    if (
      rawLegacy &&
      !isExpectedJsonShapeValid(LEGACY_APPLICATIONS_KEY, rawLegacy)
    ) {
      dismissedCorruptNotices.add(`${LEGACY_APPLICATIONS_KEY}::${rawLegacy}`);
    }
    const len = safeStorageLength();
    for (let i = 0; i < len; i++) {
      try {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('hitai_tenant_')) {
          const v = safeGetStorageItem(k) || '';
          if (v && !isExpectedJsonShapeValid(k, v)) {
            dismissedCorruptNotices.add(`${k}::${v}`);
          }
        }
      } catch {
        // Ignore storage enumeration failure
      }
    }
  }
  lastStorageError = null;
  lastStorageErrorKind = null;
  storageHadItemsWhenErrorRecorded = false;
  emitWorkspaceChange();
}

function subscribeWorkspace(listener: () => void) {
  listeners.add(listener);
  if (typeof window !== 'undefined') {
    const onStorage = () => listener();
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', onStorage);
      if (listeners.size === 0 && safeStorageLength() === 0) {
        lastStorageError = null;
        lastStorageErrorKind = null;
        storageHadItemsWhenErrorRecorded = false;
        dismissedCorruptNotices.clear();
      }
    };
  }
  return () => {
    listeners.delete(listener);
  };
}

function userStorageKey(userId: string): string {
  return `hitai_tenant_${userId}_v2`;
}

function buildApplicationFingerprint(
  item: Pick<JobApplication, 'companyName' | 'jobTitle' | 'applicationDate'>
): string {
  return `${item.companyName.trim().toLowerCase()}::${item.jobTitle
    .trim()
    .toLowerCase()}::${item.applicationDate}`;
}

function collectOtherTenantApplications(
  currentUserId: string,
  knownAccounts: WorkspaceAccount[]
): { ids: Set<string>; fingerprints: Set<string> } {
  const ids = new Set<string>();
  const fingerprints = new Set<string>();
  if (typeof window === 'undefined') return { ids, fingerprints };

  const candidateIds = new Set<string>([
    DEFAULT_ACCOUNT.userId,
    ...knownAccounts.map((a) => a.userId),
  ]);
  candidateIds.delete(currentUserId);

  for (const otherId of candidateIds) {
    const otherKey = userStorageKey(otherId);
    const rawOther = safeGetStorageItem(otherKey);
    if (!rawOther) continue;
    try {
      const parsed: unknown = JSON.parse(rawOther);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        backupCorruptStoragePayload(otherKey, rawOther);
        continue;
      }
      const typed = parsed as Partial<UserWorkspaceData>;
      if (Array.isArray(typed.applications)) {
        for (const app of typed.applications) {
          if (app?.id) ids.add(app.id);
          if (app?.companyName && app?.jobTitle && app?.applicationDate) {
            fingerprints.add(buildApplicationFingerprint(app));
          }
        }
      }
    } catch {
      backupCorruptStoragePayload(otherKey, rawOther);
    }
  }

  return { ids, fingerprints };
}

let cachedRawSnapshot = '';
let cachedParsedSnapshot: {
  account: WorkspaceAccount;
  accounts: WorkspaceAccount[];
  data: UserWorkspaceData;
  profileNormalization: ProfileNormalizationReport | null;
  legacyCount: number;
  storageError: string | null;
} = {
  account: DEFAULT_ACCOUNT,
  accounts: [DEFAULT_ACCOUNT],
  data: EMPTY_USER_DATA,
  profileNormalization: null,
  legacyCount: 0,
  storageError: null,
};

function buildSnapshotComposite(parts: {
  rawAccount: string;
  rawRegistry: string;
  rawUserData: string;
  rawLegacy: string;
  rawLegacyOwner: string;
  storageError: string | null;
}): string {
  return `${parts.rawAccount}|||${parts.rawRegistry}|||${parts.rawUserData}|||${parts.rawLegacy}|||${parts.rawLegacyOwner}|||${parts.storageError ?? ''}`;
}

function readSnapshot() {
  if (typeof window === 'undefined') {
    return cachedParsedSnapshot;
  }

  if (
    lastStorageError &&
    storageHadItemsWhenErrorRecorded &&
    safeStorageLength() === 0
  ) {
    lastStorageError = null;
    lastStorageErrorKind = null;
    storageHadItemsWhenErrorRecorded = false;
    dismissedCorruptNotices.clear();
  }

  const rawAccount = safeGetStorageItem(ACTIVE_ACCOUNT_KEY) || '';
  const rawRegistry = safeGetStorageItem(ACCOUNTS_REGISTRY_KEY) || '';

  let account = DEFAULT_ACCOUNT;
  if (rawAccount) {
    try {
      const parsedAccount: unknown = JSON.parse(rawAccount);
      if (
        parsedAccount &&
        typeof parsedAccount === 'object' &&
        !Array.isArray(parsedAccount) &&
        typeof (parsedAccount as Partial<WorkspaceAccount>).userId === 'string'
      ) {
        account = parsedAccount as WorkspaceAccount;
      } else {
        backupCorruptStoragePayload(ACTIVE_ACCOUNT_KEY, rawAccount);
        account = DEFAULT_ACCOUNT;
      }
    } catch {
      backupCorruptStoragePayload(ACTIVE_ACCOUNT_KEY, rawAccount);
      account = DEFAULT_ACCOUNT;
    }
  }

  const activeUserKey = userStorageKey(account.userId);
  const rawUserData = safeGetStorageItem(activeUserKey) || '';
  const rawLegacy = safeGetStorageItem(LEGACY_APPLICATIONS_KEY) || '';
  const rawLegacyOwner =
    safeGetStorageItem(LEGACY_APPLICATIONS_OWNER_KEY) || '';
  const initialComposite = buildSnapshotComposite({
    rawAccount,
    rawRegistry,
    rawUserData,
    rawLegacy,
    rawLegacyOwner,
    storageError: lastStorageError,
  });

  if (initialComposite === cachedRawSnapshot) {
    return cachedParsedSnapshot;
  }

  let accounts: WorkspaceAccount[] = [DEFAULT_ACCOUNT];
  if (rawRegistry) {
    try {
      const parsed: unknown = JSON.parse(rawRegistry);
      if (Array.isArray(parsed)) {
        if (parsed.length > 0) {
          accounts = parsed as WorkspaceAccount[];
        }
      } else {
        backupCorruptStoragePayload(ACCOUNTS_REGISTRY_KEY, rawRegistry);
        accounts = [account];
      }
    } catch {
      backupCorruptStoragePayload(ACCOUNTS_REGISTRY_KEY, rawRegistry);
      accounts = [account];
    }
  }
  if (!accounts.some((a) => a.userId === account.userId)) {
    accounts = [account, ...accounts];
  }

  let data: UserWorkspaceData = EMPTY_USER_DATA;
  if (rawUserData) {
    try {
      const parsedRaw: unknown = JSON.parse(rawUserData);
      if (
        !parsedRaw ||
        typeof parsedRaw !== 'object' ||
        Array.isArray(parsedRaw)
      ) {
        backupCorruptStoragePayload(activeUserKey, rawUserData);
        data = EMPTY_USER_DATA;
      } else {
        const parsed = parsedRaw as Partial<UserWorkspaceData>;
        // Preserve raw stored `parsed.profile` verbatim in `data.profile` so unrelated writes
        // (job applications, analyses, milestones, etc.) never silently truncate stored profile text.
        data = {
          profile:
            parsed.profile && typeof parsed.profile === 'object'
              ? parsed.profile
              : null,
          resumes: Array.isArray(parsed.resumes) ? parsed.resumes : [],
          applications: Array.isArray(parsed.applications)
            ? parsed.applications
            : [],
          analyses: Array.isArray(parsed.analyses) ? parsed.analyses : [],
          interviewHistory: Array.isArray(parsed.interviewHistory)
            ? parsed.interviewHistory
            : [],
          completedMilestones: Array.isArray(parsed.completedMilestones)
            ? parsed.completedMilestones
            : [],
          legacyMigrated: Boolean(parsed.legacyMigrated),
        };
      }
    } catch {
      backupCorruptStoragePayload(activeUserKey, rawUserData);
      data = EMPTY_USER_DATA;
    }
  }

  const profileNormalization = data.profile
    ? normalizeCandidateProfileWithReport(data.profile)
    : null;

  let legacyCount = 0;
  if (rawLegacy && (!rawLegacyOwner || rawLegacyOwner === account.userId)) {
    try {
      const parsedLegacy: unknown = JSON.parse(rawLegacy);
      if (Array.isArray(parsedLegacy)) {
        const otherOwned = collectOtherTenantApplications(
          account.userId,
          accounts
        );
        legacyCount = parsedLegacy.filter((item: Partial<JobApplication>) => {
          if (!item?.companyName || !item?.jobTitle || !item?.applicationDate) {
            return false;
          }
          if (item.id && otherOwned.ids.has(item.id)) return false;
          return !otherOwned.fingerprints.has(
            buildApplicationFingerprint(
              item as Pick<
                JobApplication,
                'companyName' | 'jobTitle' | 'applicationDate'
              >
            )
          );
        }).length;
      } else {
        backupCorruptStoragePayload(LEGACY_APPLICATIONS_KEY, rawLegacy);
      }
    } catch {
      backupCorruptStoragePayload(LEGACY_APPLICATIONS_KEY, rawLegacy);
      legacyCount = 0;
    }
  }

  cachedRawSnapshot = buildSnapshotComposite({
    rawAccount,
    rawRegistry,
    rawUserData,
    rawLegacy,
    rawLegacyOwner,
    storageError: lastStorageError,
  });
  cachedParsedSnapshot = {
    account,
    accounts,
    data,
    profileNormalization,
    legacyCount,
    storageError: lastStorageError,
  };
  return cachedParsedSnapshot;
}

function getServerSnapshot() {
  return cachedParsedSnapshot;
}

function writeUserData(userId: string, next: UserWorkspaceData): boolean {
  if (typeof window === 'undefined') return false;
  const ok = safeSetStorageItem(userStorageKey(userId), JSON.stringify(next));
  if (ok) {
    emitWorkspaceChange();
  }
  return ok;
}

export function useWorkspaceStore() {
  const snapshot = useSyncExternalStore(
    subscribeWorkspace,
    readSnapshot,
    getServerSnapshot
  );

  const {
    account,
    accounts,
    data,
    profileNormalization,
    legacyCount,
    storageError,
  } = snapshot;
  const normalizedCustomProfile = profileNormalization?.profile ?? null;
  const activeProfile: CandidateProfileInput =
    normalizedCustomProfile ?? DEMO_FIXTURE_PROFILE;
  const isUsingDemoFixture = data.profile === null;
  const activeResume = data.resumes.find((r) => r.isActive) ?? data.resumes[0] ?? null;
  const profileNormalizationWarnings = profileNormalization?.adjustments ?? [];
  const isProfileNormalizedForAi = Boolean(profileNormalization?.wasModified);
  const isProfileTruncatedForAi = Boolean(profileNormalization?.wasTruncated);

  const clearStorageError = useCallback(() => {
    clearWorkspaceStorageError();
  }, []);

  const saveCandidateProfile = useCallback(
    (profile: CandidateProfileInput): boolean => {
      const current = readSnapshot().data;
      return writeUserData(account.userId, {
        ...current,
        profile: { ...profile, isDemoFixture: false },
      });
    },
    [account.userId]
  );

  const addResumeVersion = useCallback(
    (params: {
      label: string;
      sourceType: ResumeVersionRecord['sourceType'];
      fileName?: string;
      rawText: string;
      extractedProfile: CandidateProfileInput;
      approveAndActivate: boolean;
    }) => {
      const current = readSnapshot().data;
      const nextVersion =
        current.resumes.reduce((m, r) => Math.max(m, r.versionNumber), 0) + 1;
      const resumeId = `res_${crypto.randomUUID().slice(0, 12)}`;
      const chunks = chunkResumeDocument({
        userId: account.userId,
        resumeId,
        versionNumber: nextVersion,
        rawText: params.rawText,
      });

      const updatedExisting = params.approveAndActivate
        ? current.resumes.map((r) => ({ ...r, isActive: false }))
        : current.resumes;

      const newRecord: ResumeVersionRecord = {
        id: resumeId,
        userId: account.userId,
        versionNumber: nextVersion,
        label: params.label || `Resume v${nextVersion}`,
        sourceType: params.sourceType,
        fileName: params.fileName,
        rawText: params.rawText,
        extractedProfile: {
          ...params.extractedProfile,
          isDemoFixture: false,
        },
        isActive: params.approveAndActivate,
        reviewStatus: params.approveAndActivate ? 'approved' : 'pending_review',
        chunkCount: chunks.length,
        createdAt: new Date().toISOString(),
      };

      const saved = writeUserData(account.userId, {
        ...current,
        profile: params.approveAndActivate
          ? { ...params.extractedProfile, isDemoFixture: false }
          : current.profile,
        resumes: [newRecord, ...updatedExisting],
      });
      return saved ? newRecord : null;
    },
    [account.userId]
  );

  const activateResumeVersion = useCallback(
    (resumeId: string): boolean => {
      const current = readSnapshot().data;
      const target = current.resumes.find((r) => r.id === resumeId);
      if (!target || target.userId !== account.userId) return false;

      const updated = current.resumes.map((r) => ({
        ...r,
        isActive: r.id === resumeId,
        reviewStatus: r.id === resumeId ? ('approved' as const) : r.reviewStatus,
      }));
      return writeUserData(account.userId, {
        ...current,
        profile: {
          ...target.extractedProfile,
          isDemoFixture: false,
        },
        resumes: updated,
      });
    },
    [account.userId]
  );

  const retrieveRagEvidence = useCallback(
    (query: string, topK = 3): RetrievedChunkResult[] => {
      if (!activeResume || !query.trim()) return [];
      const store = new InMemoryTenantVectorStore();
      const chunks = chunkResumeDocument({
        userId: account.userId,
        resumeId: activeResume.id,
        versionNumber: activeResume.versionNumber,
        rawText: activeResume.rawText,
      });
      store.indexChunks(chunks);
      return store.retrieve({
        userId: account.userId,
        resumeId: activeResume.id,
        query,
        topK,
        minScore: 0.08,
      });
    },
    [account.userId, activeResume]
  );

  const setApplications = useCallback(
    (
      updater:
        | JobApplication[]
        | ((prev: JobApplication[]) => JobApplication[])
    ): boolean => {
      const current = readSnapshot().data;
      const nextApps =
        typeof updater === 'function' ? updater(current.applications) : updater;
      return writeUserData(account.userId, {
        ...current,
        applications: nextApps,
      });
    },
    [account.userId]
  );

  const migrateLegacyApplications = useCallback(() => {
    if (typeof window === 'undefined') {
      return { migratedCount: 0, skippedDuplicates: 0 };
    }
    const existingOwner = safeGetStorageItem(LEGACY_APPLICATIONS_OWNER_KEY);
    if (existingOwner && existingOwner !== account.userId) {
      return { migratedCount: 0, skippedDuplicates: 0 };
    }

    const raw = safeGetStorageItem(LEGACY_APPLICATIONS_KEY);
    if (!raw) return { migratedCount: 0, skippedDuplicates: 0 };

    let legacyList: JobApplication[] = [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        legacyList = parsed as JobApplication[];
      } else {
        backupCorruptStoragePayload(LEGACY_APPLICATIONS_KEY, raw);
        emitWorkspaceChange();
        return { migratedCount: 0, skippedDuplicates: 0 };
      }
    } catch {
      backupCorruptStoragePayload(LEGACY_APPLICATIONS_KEY, raw);
      emitWorkspaceChange();
      return { migratedCount: 0, skippedDuplicates: 0 };
    }

    const snap = readSnapshot();
    const current = snap.data;
    const otherOwned = collectOtherTenantApplications(
      account.userId,
      snap.accounts
    );
    const seen = new Set(current.applications.map(buildApplicationFingerprint));

    const added: JobApplication[] = [];
    let skipped = 0;
    let ownedByAnotherTenant = 0;

    for (const item of legacyList) {
      if (!item?.companyName || !item?.jobTitle || !item?.applicationDate) {
        continue;
      }
      const fp = buildApplicationFingerprint(item);
      if ((item.id && otherOwned.ids.has(item.id)) || otherOwned.fingerprints.has(fp)) {
        ownedByAnotherTenant += 1;
        continue;
      }
      if (seen.has(fp)) {
        skipped += 1;
        continue;
      }
      seen.add(fp);
      added.push({
        ...item,
        id: item.id || crypto.randomUUID(),
      });
    }

    if (added.length === 0 && skipped === 0 && ownedByAnotherTenant > 0) {
      // Stale mirror left by pre-upgrade default workspace: clean up shared key without leaking
      if (
        !safeSetStorageItem(
          LEGACY_APPLICATIONS_OWNER_KEY,
          DEFAULT_ACCOUNT.userId
        )
      ) {
        return { migratedCount: 0, skippedDuplicates: 0 };
      }
      safeRemoveStorageItem(LEGACY_APPLICATIONS_KEY);
      emitWorkspaceChange();
      return { migratedCount: 0, skippedDuplicates: 0 };
    }

    // Persist migrated records BEFORE removing the legacy key so quota failures never lose user data
    const saved = writeUserData(account.userId, {
      ...current,
      applications: [...added, ...current.applications],
      legacyMigrated: true,
    });
    if (!saved) {
      return { migratedCount: 0, skippedDuplicates: 0 };
    }

    if (safeSetStorageItem(LEGACY_APPLICATIONS_OWNER_KEY, account.userId)) {
      safeRemoveStorageItem(LEGACY_APPLICATIONS_KEY);
      emitWorkspaceChange();
    }

    return { migratedCount: added.length, skippedDuplicates: skipped };
  }, [account.userId]);

  const recordSavedAnalysis = useCallback(
    (
      entry: Omit<SavedAIAnalysisRecord, 'id' | 'userId' | 'createdAt'>
    ): SavedAIAnalysisRecord => {
      const current = readSnapshot().data;
      const saved: SavedAIAnalysisRecord = {
        ...entry,
        id: `an_${crypto.randomUUID().slice(0, 12)}`,
        userId: account.userId,
        createdAt: new Date().toISOString(),
      };
      writeUserData(account.userId, {
        ...current,
        analyses: [saved, ...current.analyses].slice(0, 50),
      });
      return saved;
    },
    [account.userId]
  );

  const recordInterviewSession = useCallback(
    (item: Omit<InterviewPracticeHistoryItem, 'id' | 'completedAt'>) => {
      const current = readSnapshot().data;
      const entry: InterviewPracticeHistoryItem = {
        ...item,
        id: `iv_${crypto.randomUUID().slice(0, 10)}`,
        completedAt: new Date().toISOString(),
      };
      writeUserData(account.userId, {
        ...current,
        interviewHistory: [entry, ...current.interviewHistory].slice(0, 30),
      });
    },
    [account.userId]
  );

  const toggleRoadmapMilestone = useCallback(
    (milestoneId: string) => {
      const current = readSnapshot().data;
      const exists = current.completedMilestones.includes(milestoneId);
      const next = exists
        ? current.completedMilestones.filter((m) => m !== milestoneId)
        : [...current.completedMilestones, milestoneId];
      writeUserData(account.userId, {
        ...current,
        completedMilestones: next,
      });
    },
    [account.userId]
  );

  const switchOrCreateAccount = useCallback(
    (params: {
      email: string;
      displayName?: string;
      authProvider?: 'local-isolated' | 'supabase';
      userId?: string;
      verifiedSupabaseUserId?: string;
    }) => {
      if (typeof window === 'undefined') {
        return { ok: false as const, error: 'Browser storage unavailable.' };
      }
      const cleanEmail = params.email.trim().toLowerCase();
      if (!cleanEmail) {
        return { ok: false as const, error: 'Email address is required.' };
      }

      const snap = readSnapshot();
      const existing = snap.accounts.find(
        (a) => a.email.toLowerCase() === cleanEmail
      );

      const requiresSupabasePassword =
        isSupabaseConfigured() ||
        existing?.authProvider === 'supabase' ||
        params.authProvider === 'supabase';

      if (requiresSupabasePassword && !params.verifiedSupabaseUserId) {
        return {
          ok: false as const,
          error:
            'Supabase accounts require password authentication. Please sign in with your email and password.',
        };
      }

      const nextAccount: WorkspaceAccount = params.verifiedSupabaseUserId
        ? {
            userId: params.verifiedSupabaseUserId,
            email: cleanEmail,
            displayName:
              params.displayName?.trim() ||
              existing?.displayName ||
              cleanEmail.split('@')[0] ||
              'User',
            authProvider: 'supabase',
            allowAiProcessing: existing?.allowAiProcessing ?? true,
          }
        : existing ?? {
            userId: params.userId || `usr_${crypto.randomUUID()}`,
            email: cleanEmail,
            displayName:
              params.displayName?.trim() || cleanEmail.split('@')[0] || 'User',
            authProvider: 'local-isolated',
            allowAiProcessing: true,
          };

      const nextAccounts = snap.accounts.some(
        (a) => a.userId === nextAccount.userId || a.email.toLowerCase() === cleanEmail
      )
        ? snap.accounts.map((a) =>
            a.userId === nextAccount.userId || a.email.toLowerCase() === cleanEmail
              ? nextAccount
              : a
          )
        : [nextAccount, ...snap.accounts];

      const savedActive = safeSetStorageItem(
        ACTIVE_ACCOUNT_KEY,
        JSON.stringify(nextAccount)
      );
      if (!savedActive) {
        return {
          ok: false as const,
          error:
            lastStorageError ||
            'Unable to save active account to browser storage.',
        };
      }

      const savedRegistry = safeSetStorageItem(
        ACCOUNTS_REGISTRY_KEY,
        JSON.stringify(nextAccounts)
      );
      if (!savedRegistry) {
        return {
          ok: false as const,
          error:
            lastStorageError ||
            'Unable to update workspace account registry in browser storage.',
        };
      }

      emitWorkspaceChange();
      return { ok: true as const, account: nextAccount };
    },
    []
  );

  const updateAccountPrivacy = useCallback(
    (
      patch: Partial<Pick<WorkspaceAccount, 'displayName' | 'allowAiProcessing'>>
    ): boolean => {
      if (typeof window === 'undefined') return false;
      const snap = readSnapshot();
      const updated: WorkspaceAccount = {
        ...snap.account,
        ...patch,
      };
      const updatedList = snap.accounts.map((a) =>
        a.userId === updated.userId ? updated : a
      );
      const savedActive = safeSetStorageItem(
        ACTIVE_ACCOUNT_KEY,
        JSON.stringify(updated)
      );
      if (!savedActive) return false;
      const savedRegistry = safeSetStorageItem(
        ACCOUNTS_REGISTRY_KEY,
        JSON.stringify(updatedList)
      );
      if (!savedRegistry) return false;
      emitWorkspaceChange();
      return true;
    },
    []
  );

  const wipeCurrentAccountData = useCallback(() => {
    if (typeof window === 'undefined') return;
    safeRemoveStorageItem(userStorageKey(account.userId));
    const legacyOwner = safeGetStorageItem(LEGACY_APPLICATIONS_OWNER_KEY);
    if (legacyOwner === account.userId) {
      safeRemoveStorageItem(LEGACY_APPLICATIONS_KEY);
    }
    emitWorkspaceChange();
  }, [account.userId]);

  return {
    account,
    accounts,
    activeProfile,
    customProfile: normalizedCustomProfile,
    rawCustomProfile: data.profile,
    profileNormalizationWarnings,
    isProfileNormalizedForAi,
    isProfileTruncatedForAi,
    isUsingDemoFixture,
    resumes: data.resumes,
    activeResume,
    applications: data.applications,
    analyses: data.analyses,
    interviewHistory: data.interviewHistory,
    completedMilestones: data.completedMilestones,
    legacyApplicationsCount: legacyCount,
    legacyMigrated: data.legacyMigrated,
    storageError,
    clearStorageError,
    saveCandidateProfile,
    addResumeVersion,
    activateResumeVersion,
    retrieveRagEvidence,
    setApplications,
    migrateLegacyApplications,
    recordSavedAnalysis,
    recordInterviewSession,
    toggleRoadmapMilestone,
    switchOrCreateAccount,
    updateAccountPrivacy,
    wipeCurrentAccountData,
  };
}
