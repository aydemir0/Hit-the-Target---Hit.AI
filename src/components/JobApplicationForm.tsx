'use client';

import React, { useState } from 'react';
import { JobApplication, JobStatus } from '../types';

interface JobApplicationFormProps {
  onAdd: (app: Omit<JobApplication, 'id'>) => void;
  editingApplication?: JobApplication | null;
  onUpdate?: (id: string, patch: Omit<JobApplication, 'id'>) => void;
  onCancelEdit?: () => void;
}

const STATUS_OPTIONS: JobStatus[] = [
  'Saved',
  'Applied',
  'Interview',
  'Rejected',
  'Offer',
];

export function JobApplicationForm({
  onAdd,
  editingApplication = null,
  onUpdate,
  onCancelEdit,
}: JobApplicationFormProps) {
  const [companyName, setCompanyName] = useState(
    () => editingApplication?.companyName ?? ''
  );
  const [jobTitle, setJobTitle] = useState(
    () => editingApplication?.jobTitle ?? ''
  );
  const [status, setStatus] = useState<JobStatus>(
    () => editingApplication?.status ?? 'Saved'
  );
  const [applicationDate, setApplicationDate] = useState(
    () => editingApplication?.applicationDate ?? ''
  );
  const [deadlineDate, setDeadlineDate] = useState(
    () => editingApplication?.deadlineDate ?? ''
  );
  const [interviewDate, setInterviewDate] = useState(
    () => editingApplication?.interviewDate ?? ''
  );
  const [followUpDate, setFollowUpDate] = useState(
    () => editingApplication?.followUpDate ?? ''
  );
  const [jobDescription, setJobDescription] = useState(
    () => editingApplication?.jobDescription ?? ''
  );
  const [notes, setNotes] = useState(() => editingApplication?.notes ?? '');
  const [showExtendedFields, setShowExtendedFields] = useState(() =>
    Boolean(
      editingApplication?.deadlineDate ||
        editingApplication?.interviewDate ||
        editingApplication?.followUpDate ||
        editingApplication?.jobDescription
    )
  );

  const [errors, setErrors] = useState<Record<string, string>>({});

  const resetForm = () => {
    setCompanyName('');
    setJobTitle('');
    setStatus('Saved');
    setApplicationDate('');
    setDeadlineDate('');
    setInterviewDate('');
    setFollowUpDate('');
    setJobDescription('');
    setNotes('');
    setErrors({});
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!companyName.trim()) newErrors.companyName = 'Company name is required';
    if (!jobTitle.trim()) newErrors.jobTitle = 'Job title is required';
    if (!applicationDate) {
      newErrors.applicationDate = 'Application date is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const payload: Omit<JobApplication, 'id'> = {
      companyName: companyName.trim(),
      jobTitle: jobTitle.trim(),
      status,
      applicationDate,
      notes: notes.trim(),
    };

    if (deadlineDate) payload.deadlineDate = deadlineDate;
    if (interviewDate) payload.interviewDate = interviewDate;
    if (followUpDate) payload.followUpDate = followUpDate;
    if (jobDescription.trim()) payload.jobDescription = jobDescription.trim();
    if (editingApplication?.linkedRecommendation) {
      payload.linkedRecommendation = editingApplication.linkedRecommendation;
    }

    if (editingApplication && onUpdate) {
      onUpdate(editingApplication.id, payload);
    } else {
      onAdd(payload);
    }

    resetForm();
  };

  return (
    <form
      aria-labelledby="form-heading"
      onSubmit={handleSubmit}
      noValidate
      className="bg-card p-6 rounded-xl border border-border space-y-4"
    >
      <div className="flex items-center justify-between">
        <h2 id="form-heading" className="text-lg font-semibold text-foreground">
          {editingApplication ? 'Edit Application' : 'Add Application'}
        </h2>
        {editingApplication && onCancelEdit && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              onCancelEdit();
            }}
            className="text-xs font-medium text-muted-foreground hover:text-foreground underline"
          >
            Cancel edit
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label
            htmlFor="companyName"
            className="block text-sm font-medium text-foreground"
          >
            Company Name{' '}
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id="companyName"
            type="text"
            required
            aria-invalid={Boolean(errors.companyName)}
            aria-describedby={errors.companyName ? 'companyName-error' : undefined}
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            placeholder="e.g. Acme Corp"
          />
          {errors.companyName && (
            <p
              id="companyName-error"
              role="alert"
              className="text-xs text-destructive"
            >
              {errors.companyName}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label
            htmlFor="jobTitle"
            className="block text-sm font-medium text-foreground"
          >
            Job Title{' '}
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id="jobTitle"
            type="text"
            required
            aria-invalid={Boolean(errors.jobTitle)}
            aria-describedby={errors.jobTitle ? 'jobTitle-error' : undefined}
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            placeholder="e.g. Frontend Engineer"
          />
          {errors.jobTitle && (
            <p
              id="jobTitle-error"
              role="alert"
              className="text-xs text-destructive"
            >
              {errors.jobTitle}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label
            htmlFor="status"
            className="block text-sm font-medium text-foreground"
          >
            Status
          </label>
          <select
            id="status"
            value={status}
            onChange={(e) => setStatus(e.target.value as JobStatus)}
            className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="applicationDate"
            className="block text-sm font-medium text-foreground"
          >
            Application Date{' '}
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id="applicationDate"
            type="date"
            required
            aria-invalid={Boolean(errors.applicationDate)}
            aria-describedby={
              errors.applicationDate ? 'applicationDate-error' : undefined
            }
            value={applicationDate}
            onChange={(e) => setApplicationDate(e.target.value)}
            className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {errors.applicationDate && (
            <p
              id="applicationDate-error"
              role="alert"
              className="text-xs text-destructive"
            >
              {errors.applicationDate}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <label
          htmlFor="notes"
          className="block text-sm font-medium text-foreground"
        >
          Notes
        </label>
        <textarea
          id="notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          placeholder="Optional notes about the application..."
        />
      </div>

      <div>
        <button
          type="button"
          onClick={() => setShowExtendedFields((prev) => !prev)}
          aria-expanded={showExtendedFields}
          className="text-xs font-medium text-primary hover:underline"
        >
          {showExtendedFields
            ? 'Hide deadlines, interview dates & job posting'
            : '+ Add deadline, interview date, follow-up reminder or job description'}
        </button>
      </div>

      {showExtendedFields && (
        <div className="space-y-4 pt-2 border-t border-border">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="deadlineDate"
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                Deadline Date
              </label>
              <input
                id="deadlineDate"
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input bg-background rounded-lg text-xs text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="interviewDate"
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                Interview Date
              </label>
              <input
                id="interviewDate"
                type="date"
                value={interviewDate}
                onChange={(e) => setInterviewDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input bg-background rounded-lg text-xs text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="followUpDate"
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                Follow-Up Reminder
              </label>
              <input
                id="followUpDate"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input bg-background rounded-lg text-xs text-foreground"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="savedJobDescription"
              className="block text-xs font-medium text-muted-foreground mb-1"
            >
              Saved Job Description (available in Cover Letter & Prioritizer)
            </label>
            <textarea
              id="savedJobDescription"
              rows={3}
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the job posting text so you can generate cover letters or re-evaluate anytime..."
              className="w-full px-3 py-2 border border-input bg-background rounded-lg text-xs text-foreground"
            />
          </div>
        </div>
      )}

      <button
        type="submit"
        className="w-full md:w-auto px-5 py-2.5 bg-primary hover:opacity-95 text-primary-foreground text-sm font-medium rounded-lg transition-opacity focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {editingApplication ? 'Save Changes' : 'Add Application'}
      </button>
    </form>
  );
}
