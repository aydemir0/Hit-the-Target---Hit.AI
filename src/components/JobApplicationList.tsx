'use client';

import React, { useState } from 'react';
import { JobApplication, JobStatus } from '../types';
import {
  ApplicationSortOption,
  filterAndSortApplications,
} from '@/lib/features/tracker-utils';

interface JobApplicationListProps {
  applications: JobApplication[];
  onDelete: (id: string) => void;
  onEdit?: (app: JobApplication) => void;
  onQuickStatusChange?: (id: string, status: JobStatus) => void;
}

const ALL_STATUSES: JobStatus[] = [
  'Saved',
  'Applied',
  'Interview',
  'Rejected',
  'Offer',
];

export function JobApplicationList({
  applications,
  onDelete,
  onEdit,
  onQuickStatusChange,
}: JobApplicationListProps) {
  const [filter, setFilter] = useState<JobStatus | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ApplicationSortOption>('date-desc');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const visibleApplications = filterAndSortApplications(applications, {
    statusFilter: filter,
    searchQuery,
    sortBy,
  });

  const getStatusColor = (status: JobStatus) => {
    switch (status) {
      case 'Saved':
        return 'bg-muted text-foreground border-border';
      case 'Applied':
        return 'bg-blue-500/15 text-blue-900 dark:text-blue-300 border-blue-500/30';
      case 'Interview':
        return 'bg-amber-500/15 text-amber-950 dark:text-amber-300 border-amber-500/30';
      case 'Rejected':
        return 'bg-rose-500/15 text-rose-900 dark:text-rose-300 border-rose-500/30';
      case 'Offer':
        return 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border-emerald-500/30';
      default:
        return 'bg-muted text-foreground border-border';
    }
  };

  const getStatusCount = (status: JobStatus | 'All') => {
    if (status === 'All') return applications.length;
    return applications.filter((app) => app.status === status).length;
  };

  return (
    <div className="space-y-5">
      {/* Search, Sort & Filter Controls */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          <div className="flex-1">
            <label htmlFor="tracker-search" className="sr-only">
              Search applications
            </label>
            <input
              id="tracker-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, title, notes, or saved description..."
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="tracker-sort"
              className="text-xs font-medium text-muted-foreground whitespace-nowrap"
            >
              Sort by
            </label>
            <select
              id="tracker-sort"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as ApplicationSortOption)
              }
              className="px-3 py-2 rounded-lg border border-input bg-background text-xs font-medium text-foreground"
            >
              <option value="date-desc">Newest Applied</option>
              <option value="date-asc">Oldest Applied</option>
              <option value="company-asc">Company (A–Z)</option>
              <option value="deadline-asc">Upcoming Deadline</option>
              <option value="interview-asc">Upcoming Interview</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFilter('All')}
            aria-pressed={filter === 'All'}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              filter === 'All'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            All ({getStatusCount('All')})
          </button>
          {ALL_STATUSES.map((status) => (
            <button
              type="button"
              key={status}
              onClick={() => setFilter(status)}
              aria-pressed={filter === status}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                filter === status
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {status} ({getStatusCount(status)})
            </button>
          ))}
        </div>
      </div>

      {visibleApplications.length === 0 ? (
        <div className="bg-card p-8 rounded-xl border border-border text-center">
          <p className="text-sm text-muted-foreground">
            {applications.length === 0
              ? "You haven't added any job applications yet."
              : 'No applications match your current search and filter criteria.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleApplications.map((app) => (
            <div
              key={app.id}
              className="bg-card p-5 rounded-xl border border-border flex flex-col h-full space-y-3"
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-base text-foreground truncate">
                    {app.jobTitle}
                  </h3>
                  <p className="text-sm text-muted-foreground truncate">
                    {app.companyName}
                  </p>
                </div>

                {onQuickStatusChange ? (
                  <select
                    aria-label={`Change status for ${app.jobTitle} at ${app.companyName}`}
                    value={app.status}
                    onChange={(e) =>
                      onQuickStatusChange(app.id, e.target.value as JobStatus)
                    }
                    className={`px-2 py-1 rounded border text-xs font-semibold ${getStatusColor(app.status)}`}
                  >
                    {ALL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span
                    className={`px-2 py-1 rounded border text-xs font-semibold ${getStatusColor(app.status)}`}
                  >
                    {app.status}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>Applied: {app.applicationDate}</span>
                {app.deadlineDate && <span>Deadline: {app.deadlineDate}</span>}
                {app.interviewDate && <span>Interview: {app.interviewDate}</span>}
                {app.followUpDate && <span>Follow-up: {app.followUpDate}</span>}
              </div>

              {app.linkedRecommendation && (
                <div>
                  <span className="inline-block text-[11px] font-semibold px-2 py-0.5 rounded bg-muted border border-border text-foreground">
                    AI Analysis: {app.linkedRecommendation}
                  </span>
                </div>
              )}

              {app.notes && (
                <div className="text-xs text-foreground bg-muted/50 p-3 rounded-lg whitespace-pre-wrap line-clamp-4">
                  {app.notes}
                </div>
              )}

              <div className="mt-auto pt-3 border-t border-border flex items-center justify-between gap-2">
                <div>
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => onEdit(app)}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Edit
                    </button>
                  )}
                </div>

                {confirmDeleteId === app.id ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(app.id);
                        setConfirmDeleteId(null);
                      }}
                      className="text-xs font-semibold px-2 py-1 rounded bg-destructive text-destructive-foreground"
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(app.id)}
                    className="text-xs text-destructive hover:underline font-medium"
                    aria-label={`Delete application for ${app.jobTitle} at ${app.companyName}`}
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
