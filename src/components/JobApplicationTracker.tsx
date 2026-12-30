'use client';

import React, { useRef, useState } from 'react';
import { JobApplication, JobStatus } from '../types';
import { JobApplicationForm } from './JobApplicationForm';
import { JobApplicationList } from './JobApplicationList';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';
import {
  computeFollowUpAlerts,
  parseSafeImportedApplications,
} from '@/lib/features/tracker-utils';

export function JobApplicationTracker() {
  const {
    account,
    applications,
    setApplications,
    legacyApplicationsCount,
    legacyMigrated,
    migrateLegacyApplications,
  } = useWorkspaceStore();

  const [editingApp, setEditingApp] = useState<JobApplication | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const alerts = computeFollowUpAlerts(applications);

  const handleAddApplication = (newApp: Omit<JobApplication, 'id'>) => {
    const application: JobApplication = {
      ...newApp,
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
    };
    const saved = setApplications((prev) => [application, ...prev]);
    if (!saved) {
      setFeedbackBanner(null);
      setImportError(
        'Could not save application to browser storage (quota exceeded or storage blocked).'
      );
      return;
    }
    setImportError(null);
    setFeedbackBanner(
      `Added ${application.jobTitle} at ${application.companyName}.`
    );
  };

  const handleUpdateApplication = (
    id: string,
    patch: Omit<JobApplication, 'id'>
  ) => {
    const saved = setApplications((prev) =>
      prev.map((app) =>
        app.id === id
          ? { ...app, ...patch, id, updatedAt: new Date().toISOString() }
          : app
      )
    );
    if (!saved) {
      setFeedbackBanner(null);
      setImportError(
        'Could not save application changes to browser storage (quota exceeded or storage blocked).'
      );
      return;
    }
    setImportError(null);
    setEditingApp(null);
    setFeedbackBanner('Application updated.');
  };

  const handleQuickStatusChange = (id: string, status: JobStatus) => {
    setApplications((prev) =>
      prev.map((app) =>
        app.id === id
          ? { ...app, status, updatedAt: new Date().toISOString() }
          : app
      )
    );
  };

  const handleDeleteApplication = (id: string) => {
    setApplications((prev) => prev.filter((app) => app.id !== id));
    if (editingApp?.id === id) setEditingApp(null);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(applications, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hitai-applications-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setFeedbackBanner(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const validated = parseSafeImportedApplications(text);
      setApplications((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const item of validated) {
          if (!existingIds.has(item.id)) {
            merged.unshift(item);
            existingIds.add(item.id);
          }
        }
        return merged;
      });
      setFeedbackBanner(
        `Safely validated and imported ${validated.length} application record(s).`
      );
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to import applications.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground mb-1">
            Job Application Tracker
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage applications, deadlines, interviews, and follow-up reminders for{' '}
            <span className="font-medium text-foreground">{account.displayName}</span>. HIT.AI never auto-submits applications to third parties.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            disabled={applications.length === 0}
            className="px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            Export JSON
          </button>

          <label className="px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer">
            <span>Import JSON</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {legacyApplicationsCount > 0 && !legacyMigrated && applications.length === 0 && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-foreground">
            Found <strong>{legacyApplicationsCount}</strong> legacy browser-stored application(s). Migrate them into your isolated workspace account without losing data.
          </div>
          <button
            type="button"
            onClick={() => {
              const summary = migrateLegacyApplications();
              setFeedbackBanner(
                `Migrated ${summary.migratedCount} application(s) (${summary.skippedDuplicates} duplicates skipped).`
              );
            }}
            className="shrink-0 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
          >
            Migrate Saved Tracker Data
          </button>
        </div>
      )}

      {feedbackBanner && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-foreground"
        >
          {feedbackBanner}
        </div>
      )}

      {importError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive"
        >
          {importError}
        </div>
      )}

      {alerts.length > 0 && (
        <section
          aria-label="Follow-up reminders"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1.5"
        >
          <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">
            Active Reminders ({alerts.length})
          </h2>
          <ul className="text-xs text-foreground space-y-1">
            {alerts.slice(0, 4).map((a) => (
              <li key={`${a.applicationId}-${a.type}`}>
                • <strong>{a.jobTitle}</strong> at {a.companyName} — {a.label}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
        <div className="xl:col-span-5">
          <JobApplicationForm
            key={editingApp?.id ?? 'new-application'}
            onAdd={handleAddApplication}
            editingApplication={editingApp}
            onUpdate={handleUpdateApplication}
            onCancelEdit={() => setEditingApp(null)}
          />
        </div>
        <div className="xl:col-span-7">
          <JobApplicationList
            applications={applications}
            onDelete={handleDeleteApplication}
            onEdit={(app) => setEditingApp(app)}
            onQuickStatusChange={handleQuickStatusChange}
          />
        </div>
      </div>
    </div>
  );
}
