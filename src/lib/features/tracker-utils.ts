import { z } from 'zod';
import type { JobApplication, JobStatus } from '@/types';

export type ApplicationSortOption =
  | 'date-desc'
  | 'date-asc'
  | 'company-asc'
  | 'deadline-asc'
  | 'interview-asc';

export interface FilterSortOptions {
  statusFilter: JobStatus | 'All';
  searchQuery: string;
  sortBy: ApplicationSortOption;
}

export interface FollowUpAlert {
  applicationId: string;
  companyName: string;
  jobTitle: string;
  type: 'follow-up-due' | 'deadline-soon' | 'interview-upcoming';
  targetDate: string;
  label: string;
}

export function filterAndSortApplications(
  applications: JobApplication[],
  options: FilterSortOptions
): JobApplication[] {
  const query = options.searchQuery.trim().toLowerCase();

  const filtered = applications.filter((app) => {
    if (options.statusFilter !== 'All' && app.status !== options.statusFilter) {
      return false;
    }
    if (!query) return true;

    const haystack = [
      app.companyName,
      app.jobTitle,
      app.status,
      app.notes || '',
      app.jobDescription || '',
      app.linkedRecommendation || '',
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(query);
  });

  return [...filtered].sort((a, b) => {
    switch (options.sortBy) {
      case 'date-asc':
        return a.applicationDate.localeCompare(b.applicationDate);
      case 'company-asc':
        return a.companyName.localeCompare(b.companyName);
      case 'deadline-asc': {
        const da = a.deadlineDate || '9999-12-31';
        const db = b.deadlineDate || '9999-12-31';
        return da.localeCompare(db);
      }
      case 'interview-asc': {
        const ia = a.interviewDate || '9999-12-31';
        const ib = b.interviewDate || '9999-12-31';
        return ia.localeCompare(ib);
      }
      case 'date-desc':
      default:
        return b.applicationDate.localeCompare(a.applicationDate);
    }
  });
}

export function computeFollowUpAlerts(
  applications: JobApplication[],
  referenceIsoDate = new Date().toISOString().slice(0, 10)
): FollowUpAlert[] {
  const alerts: FollowUpAlert[] = [];
  const refTime = Date.parse(`${referenceIsoDate}T00:00:00Z`);
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const app of applications) {
    if (app.status === 'Rejected') continue;

    if (app.followUpDate) {
      const fTime = Date.parse(`${app.followUpDate}T00:00:00Z`);
      if (!Number.isNaN(fTime) && fTime <= refTime + sevenDaysMs) {
        const isOverdue = fTime <= refTime;
        alerts.push({
          applicationId: app.id,
          companyName: app.companyName,
          jobTitle: app.jobTitle,
          type: 'follow-up-due',
          targetDate: app.followUpDate,
          label: isOverdue
            ? `Follow-up due (${app.followUpDate})`
            : `Follow-up scheduled (${app.followUpDate})`,
        });
      }
    }

    if (app.deadlineDate) {
      const dTime = Date.parse(`${app.deadlineDate}T00:00:00Z`);
      if (!Number.isNaN(dTime) && dTime >= refTime && dTime <= refTime + sevenDaysMs) {
        alerts.push({
          applicationId: app.id,
          companyName: app.companyName,
          jobTitle: app.jobTitle,
          type: 'deadline-soon',
          targetDate: app.deadlineDate,
          label: `Deadline approaching (${app.deadlineDate})`,
        });
      }
    }

    if (app.interviewDate) {
      const iTime = Date.parse(`${app.interviewDate}T00:00:00Z`);
      if (!Number.isNaN(iTime) && iTime >= refTime && iTime <= refTime + sevenDaysMs) {
        alerts.push({
          applicationId: app.id,
          companyName: app.companyName,
          jobTitle: app.jobTitle,
          type: 'interview-upcoming',
          targetDate: app.interviewDate,
          label: `Upcoming interview (${app.interviewDate})`,
        });
      }
    }
  }

  return alerts.sort((a, b) => a.targetDate.localeCompare(b.targetDate));
}

const importedApplicationSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  companyName: z.string().trim().min(1).max(120),
  jobTitle: z.string().trim().min(1).max(140),
  status: z.enum(['Saved', 'Applied', 'Interview', 'Rejected', 'Offer']),
  applicationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid ISO date'),
  notes: z.string().max(4000).optional(),
  deadlineDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal('')),
  interviewDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal('')),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal('')),
  jobDescription: z.string().max(20000).optional(),
  linkedRecommendation: z.enum(['Apply', 'Maybe', 'Skip']).optional(),
});

export function parseSafeImportedApplications(jsonText: string): JobApplication[] {
  if (!jsonText || jsonText.length > 2 * 1024 * 1024) {
    throw new Error('Import file is empty or exceeds the 2 MB safety limit.');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('Import failed: file does not contain valid JSON.');
  }

  if (!Array.isArray(raw)) {
    throw new Error('Import failed: expected a valid JSON array of job applications.');
  }

  if (raw.length > 500) {
    throw new Error('Import failed: maximum 500 applications per import file.');
  }

  const sanitized: JobApplication[] = [];
  for (const item of raw) {
    const parsed = importedApplicationSchema.safeParse(item);
    if (!parsed.success) {
      throw new Error(
        `Invalid application record in import file: ${parsed.error.issues[0]?.message || 'validation error'}`
      );
    }
    const d = parsed.data;
    sanitized.push({
      id: d.id || crypto.randomUUID(),
      companyName: d.companyName,
      jobTitle: d.jobTitle,
      status: d.status,
      applicationDate: d.applicationDate,
      notes: d.notes?.trim() || undefined,
      deadlineDate: d.deadlineDate || undefined,
      interviewDate: d.interviewDate || undefined,
      followUpDate: d.followUpDate || undefined,
      jobDescription: d.jobDescription?.trim() || undefined,
      linkedRecommendation: d.linkedRecommendation,
    });
  }

  return sanitized;
}
