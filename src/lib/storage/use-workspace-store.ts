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
import type {
  JobApplication,
  ResumeVersionRecord,
  SavedAIAnalysisRecord,
} from '@/types';

export const LEGACY_APPLICATIONS_KEY = 'hitai_job_applications';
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

function emitWorkspaceChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeWorkspace(listener: () => void) {
  listeners.add(listener);
  if (typeof window !== 'undefined') {
    const onStorage = () => listener();
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', onStorage);
    };
  }
  return () => {
    listeners.delete(listener);
  };
}

function userStorageKey(userId: string): string {
  return `hitai_tenant_${userId}_v2`;
}

let cachedRawSnapshot = '';
let cachedParsedSnapshot: {
  account: WorkspaceAccount;
  accounts: WorkspaceAccount[];
  data: UserWorkspaceData;
  profileNormalization: ProfileNormalizationReport | null;
  legacyCount: number;
} = {
  account: DEFAULT_ACCOUNT,
  accounts: [DEFAULT_ACCOUNT],
  data: EMPTY_USER_DATA,
  profileNormalization: null,
  legacyCount: 0,
};

function readSnapshot() {
  if (typeof window === 'undefined') {
    return cachedParsedSnapshot;
  }

  const rawAccount = window.localStorage.getItem(ACTIVE_ACCOUNT_KEY) || '';
  const rawRegistry = window.localStorage.getItem(ACCOUNTS_REGISTRY_KEY) || '';

  let account = DEFAULT_ACCOUNT;
  if (rawAccount) {
    try {
      account = JSON.parse(rawAccount) as WorkspaceAccount;
    } catch {
      account = DEFAULT_ACCOUNT;
    }
  }

  const rawUserData =
    window.localStorage.getItem(userStorageKey(account.userId)) || '';
  const rawLegacy = window.localStorage.getItem(LEGACY_APPLICATIONS_KEY) || '';
  const composite = `${rawAccount}|||${rawRegistry}|||${rawUserData}|||${rawLegacy}`;

  if (composite === cachedRawSnapshot) {
    return cachedParsedSnapshot;
  }

  let accounts: WorkspaceAccount[] = [DEFAULT_ACCOUNT];
  if (rawRegistry) {
    try {
      const parsed = JSON.parse(rawRegistry) as WorkspaceAccount[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        accounts = parsed;
      }
    } catch {
      accounts = [account];
    }
  }
  if (!accounts.some((a) => a.userId === account.userId)) {
    accounts = [account, ...accounts];
  }

  let data: UserWorkspaceData = EMPTY_USER_DATA;
  if (rawUserData) {
    try {
      const parsed = JSON.parse(rawUserData) as Partial<UserWorkspaceData>;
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
    } catch {
      data = EMPTY_USER_DATA;
    }
  }

  const profileNormalization = data.profile
    ? normalizeCandidateProfileWithReport(data.profile)
    : null;

  let legacyCount = 0;
  if (rawLegacy) {
    try {
      const parsedLegacy = JSON.parse(rawLegacy);
      if (Array.isArray(parsedLegacy)) {
        legacyCount = parsedLegacy.length;
      }
    } catch {
      legacyCount = 0;
    }
  }

  cachedRawSnapshot = composite;
  cachedParsedSnapshot = {
    account,
    accounts,
    data,
    profileNormalization,
    legacyCount,
  };
  return cachedParsedSnapshot;
}

function getServerSnapshot() {
  return cachedParsedSnapshot;
}

function writeUserData(userId: string, next: UserWorkspaceData) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(userStorageKey(userId), JSON.stringify(next));
  // Keep legacy key synced for default local account so existing components/tests continue to interoperate seamlessly
  if (userId === DEFAULT_ACCOUNT.userId) {
    window.localStorage.setItem(
      LEGACY_APPLICATIONS_KEY,
      JSON.stringify(next.applications)
    );
  }
  emitWorkspaceChange();
}

export function useWorkspaceStore() {
  const snapshot = useSyncExternalStore(
    subscribeWorkspace,
    readSnapshot,
    getServerSnapshot
  );

  const { account, accounts, data, profileNormalization, legacyCount } =
    snapshot;
  const normalizedCustomProfile = profileNormalization?.profile ?? null;
  const activeProfile: CandidateProfileInput =
    normalizedCustomProfile ?? DEMO_FIXTURE_PROFILE;
  const isUsingDemoFixture = data.profile === null;
  const activeResume = data.resumes.find((r) => r.isActive) ?? data.resumes[0] ?? null;
  const profileNormalizationWarnings = profileNormalization?.adjustments ?? [];
  const isProfileNormalizedForAi = Boolean(profileNormalization?.wasModified);
  const isProfileTruncatedForAi = Boolean(profileNormalization?.wasTruncated);

  const saveCandidateProfile = useCallback(
    (profile: CandidateProfileInput) => {
      const current = readSnapshot().data;
      writeUserData(account.userId, {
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

      writeUserData(account.userId, {
        ...current,
        profile: params.approveAndActivate
          ? { ...params.extractedProfile, isDemoFixture: false }
          : current.profile,
        resumes: [newRecord, ...updatedExisting],
      });
      return newRecord;
    },
    [account.userId]
  );

  const activateResumeVersion = useCallback(
    (resumeId: string) => {
      const current = readSnapshot().data;
      const target = current.resumes.find((r) => r.id === resumeId);
      if (!target || target.userId !== account.userId) return;

      const updated = current.resumes.map((r) => ({
        ...r,
        isActive: r.id === resumeId,
        reviewStatus: r.id === resumeId ? ('approved' as const) : r.reviewStatus,
      }));
      writeUserData(account.userId, {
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
    ) => {
      const current = readSnapshot().data;
      const nextApps =
        typeof updater === 'function' ? updater(current.applications) : updater;
      writeUserData(account.userId, {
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
    const raw = window.localStorage.getItem(LEGACY_APPLICATIONS_KEY);
    if (!raw) return { migratedCount: 0, skippedDuplicates: 0 };

    let legacyList: JobApplication[] = [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) legacyList = parsed as JobApplication[];
    } catch {
      return { migratedCount: 0, skippedDuplicates: 0 };
    }

    const current = readSnapshot().data;
    const seen = new Set(
      current.applications.map(
        (a) =>
          `${a.companyName.trim().toLowerCase()}::${a.jobTitle
            .trim()
            .toLowerCase()}::${a.applicationDate}`
      )
    );

    const added: JobApplication[] = [];
    let skipped = 0;

    for (const item of legacyList) {
      if (!item?.companyName || !item?.jobTitle || !item?.applicationDate) continue;
      const fp = `${item.companyName.trim().toLowerCase()}::${item.jobTitle
        .trim()
        .toLowerCase()}::${item.applicationDate}`;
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

    writeUserData(account.userId, {
      ...current,
      applications: [...added, ...current.applications],
      legacyMigrated: true,
    });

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
    }) => {
      if (typeof window === 'undefined') return;
      const cleanEmail = params.email.trim().toLowerCase();
      if (!cleanEmail) return;

      const snap = readSnapshot();
      const existing = snap.accounts.find(
        (a) => a.email.toLowerCase() === cleanEmail
      );
      const nextAccount: WorkspaceAccount = existing ?? {
        userId:
          params.userId ||
          `usr_${cleanEmail.replace(/[^a-z0-9]/g, '_').slice(0, 24)}`,
        email: cleanEmail,
        displayName:
          params.displayName?.trim() || cleanEmail.split('@')[0] || 'User',
        authProvider: params.authProvider ?? 'local-isolated',
        allowAiProcessing: true,
      };

      const nextAccounts = existing
        ? snap.accounts
        : [nextAccount, ...snap.accounts];

      window.localStorage.setItem(
        ACTIVE_ACCOUNT_KEY,
        JSON.stringify(nextAccount)
      );
      window.localStorage.setItem(
        ACCOUNTS_REGISTRY_KEY,
        JSON.stringify(nextAccounts)
      );
      emitWorkspaceChange();
    },
    []
  );

  const updateAccountPrivacy = useCallback(
    (patch: Partial<Pick<WorkspaceAccount, 'displayName' | 'allowAiProcessing'>>) => {
      if (typeof window === 'undefined') return;
      const snap = readSnapshot();
      const updated: WorkspaceAccount = {
        ...snap.account,
        ...patch,
      };
      const updatedList = snap.accounts.map((a) =>
        a.userId === updated.userId ? updated : a
      );
      window.localStorage.setItem(ACTIVE_ACCOUNT_KEY, JSON.stringify(updated));
      window.localStorage.setItem(
        ACCOUNTS_REGISTRY_KEY,
        JSON.stringify(updatedList)
      );
      emitWorkspaceChange();
    },
    []
  );

  const wipeCurrentAccountData = useCallback(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(userStorageKey(account.userId));
    if (account.userId === DEFAULT_ACCOUNT.userId) {
      window.localStorage.removeItem(LEGACY_APPLICATIONS_KEY);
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
