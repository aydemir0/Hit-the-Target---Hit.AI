import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import type { PrioritizationResult } from '@/lib/ai/prioritize-schema';

export type JobStatus = 'Saved' | 'Applied' | 'Interview' | 'Rejected' | 'Offer';

export interface JobApplication {
  id: string;
  companyName: string;
  jobTitle: string;
  status: JobStatus;
  applicationDate: string;
  notes?: string;
  deadlineDate?: string;
  interviewDate?: string;
  followUpDate?: string;
  jobDescription?: string;
  linkedAnalysisId?: string;
  linkedRecommendation?: 'Apply' | 'Maybe' | 'Skip';
  updatedAt?: string;
}

export type ResumeSourceType = 'pdf' | 'docx' | 'text';
export type ResumeReviewStatus = 'pending_review' | 'approved';

export interface ResumeVersionRecord {
  id: string;
  userId: string;
  versionNumber: number;
  label: string;
  sourceType: ResumeSourceType;
  fileName?: string;
  rawText: string;
  extractedProfile: CandidateProfileInput;
  isActive: boolean;
  reviewStatus: ResumeReviewStatus;
  chunkCount: number;
  createdAt: string;
}

export interface UserAccountSettings {
  userId: string;
  email: string;
  displayName: string;
  allowAiProcessing: boolean;
  privacyTelemetryOptIn: boolean;
  themePreference: 'system' | 'light' | 'dark';
}

export interface SavedAIAnalysisRecord {
  id: string;
  userId: string;
  analysisType: 'prioritize' | 'cover_letter' | 'linkedin' | 'career_roadmap';
  title: string;
  provider: string;
  isDemo: boolean;
  prioritization?: PrioritizationResult;
  payload: Record<string, unknown>;
  createdAt: string;
}
