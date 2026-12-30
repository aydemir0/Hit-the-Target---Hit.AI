'use client';

import React, { useState } from 'react';
import {
  getBrowserSupabaseClient,
  isSupabaseConfigured,
} from '@/lib/supabase/client';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';

export default function SettingsPage() {
  const supabaseReady = isSupabaseConfigured();
  const {
    account,
    accounts,
    rawCustomProfile,
    resumes,
    applications,
    analyses,
    interviewHistory,
    switchOrCreateAccount,
    updateAccountPrivacy,
    migrateLegacyApplications,
    wipeCurrentAccountData,
  } = useWorkspaceStore();

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);

    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Enter a valid email address.');
      return;
    }

    if (supabaseReady) {
      const supabase = getBrowserSupabaseClient();
      if (!supabase) return;

      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: passwordInput,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (!data.user?.id || !data.session) {
          setPasswordInput('');
          setStatusMsg(
            'Supabase account registered. Confirm your email if required, then sign in with your password.'
          );
          return;
        }
        const switchRes = switchOrCreateAccount({
          email: cleanEmail,
          displayName: displayNameInput,
          authProvider: 'supabase',
          verifiedSupabaseUserId: data.user.id,
        });
        if (!switchRes.ok) {
          setErrorMsg(switchRes.error);
          return;
        }
        setPasswordInput('');
        setStatusMsg('Supabase account registered and isolated session activated.');
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: passwordInput,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (!data.user?.id) {
          setErrorMsg('Authentication failed: missing verified user session.');
          return;
        }
        const switchRes = switchOrCreateAccount({
          email: cleanEmail,
          displayName: displayNameInput,
          authProvider: 'supabase',
          verifiedSupabaseUserId: data.user.id,
        });
        if (!switchRes.ok) {
          setErrorMsg(switchRes.error);
          return;
        }
        setPasswordInput('');
        setStatusMsg('Signed in with Supabase Auth.');
      }
    } else {
      const switchRes = switchOrCreateAccount({
        email: cleanEmail,
        displayName: displayNameInput || undefined,
        authProvider: 'local-isolated',
      });
      if (!switchRes.ok) {
        setErrorMsg(switchRes.error);
        return;
      }
      setEmailInput('');
      setDisplayNameInput('');
      setStatusMsg(
        `Switched to isolated workspace account "${cleanEmail}". All profiles, resumes, RAG chunks, and applications are strictly partitioned by userId.`
      );
    }
  };

  const handleExportAllData = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      account,
      profile: rawCustomProfile ?? null,
      resumes,
      applications,
      analyses,
      interviewHistory,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hitai-account-export-${account.userId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const switchableLocalAccounts = !supabaseReady
    ? accounts.filter((acc) => acc.authProvider === 'local-isolated')
    : [];

  return (
    <div className="w-full max-w-5xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Authentication, Account & Privacy Controls
        </h1>
        <p className="mt-1 text-muted-foreground">
          Manage user authentication, strict per-user data isolation, localStorage migration, and GDPR-style data export/deletion.
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-sm text-foreground"
        >
          {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-destructive/40 bg-destructive/10 text-sm text-destructive"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Authentication & Tenant Switcher */}
        <section className="bg-card border border-border rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">
              {supabaseReady ? 'Supabase Authentication' : 'Isolated Workspace Account'}
            </h2>
            <span className="text-xs font-medium px-2.5 py-0.5 rounded bg-muted border border-border text-muted-foreground">
              {supabaseReady ? 'Supabase Auth + RLS' : 'Local Tenant Mode'}
            </span>
          </div>

          {!supabaseReady && (
            <div className="space-y-2.5">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Supabase environment variables (<code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>) are not set in this environment. You can create or switch isolated local accounts below to verify zero cross-user data leakage, and run the versioned SQL migrations in{' '}
                <code>supabase/migrations/</code> when connecting your Supabase project.
              </p>
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-foreground">
                <strong>Notice:</strong> Local workspace accounts are <strong>not password-protected</strong>. Anyone with access to this browser profile can switch between local accounts without a password. Configure Supabase Auth for password-protected authentication.
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-lg border border-border bg-muted/40 text-xs space-y-1">
            <div>
              <strong>Active User:</strong> {account.displayName} ({account.email})
            </div>
            <div className="font-mono text-muted-foreground">
              Tenant ID: {account.userId}
            </div>
          </div>

          {switchableLocalAccounts.length > 1 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-muted-foreground">
                Switch Local Account (No Password)
              </div>
              <div className="flex flex-wrap gap-2">
                {switchableLocalAccounts.map((acc) => (
                  <button
                    key={acc.userId}
                    type="button"
                    onClick={() => switchOrCreateAccount({ email: acc.email })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      acc.userId === account.userId
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-foreground border-border hover:bg-muted'
                    }`}
                  >
                    {acc.displayName}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleAccountSubmit} className="space-y-3 pt-2 border-t border-border">
            {supabaseReady && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`px-3 py-1 rounded text-xs font-semibold ${
                    authMode === 'signin'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`px-3 py-1 rounded text-xs font-semibold ${
                    authMode === 'signup'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="engineer@example.com"
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              />
            </div>

            {supabaseReady && (
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-foreground mb-1"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-display-name"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Display Name (optional)
              </label>
              <input
                id="auth-display-name"
                type="text"
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="e.g. Deniz Kaya"
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground"
              />
            </div>

            <button
              type="submit"
              className="w-full px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95"
            >
              {supabaseReady
                ? authMode === 'signup'
                  ? 'Register Account'
                  : 'Sign In'
                : 'Create / Switch Isolated Account'}
            </button>
          </form>
        </section>

        {/* Privacy, Migration & Data Lifecycle */}
        <section className="bg-card border border-border rounded-xl p-6 space-y-5">
          <h2 className="text-lg font-semibold text-foreground">
            Privacy & Data Ownership
          </h2>

          <div className="flex items-start gap-3 p-3.5 rounded-lg border border-border bg-background">
            <input
              id="allow-ai-consent"
              type="checkbox"
              checked={account.allowAiProcessing}
              onChange={(e) =>
                updateAccountPrivacy({ allowAiProcessing: e.target.checked })
              }
              className="mt-1"
            />
            <label htmlFor="allow-ai-consent" className="text-xs leading-relaxed">
              <strong className="block text-foreground font-semibold">
                Allow External AI Provider Processing
              </strong>
              <span className="text-muted-foreground">
                When enabled and server keys are configured, job postings and verified profile excerpts are sent over HTTPS to external AI providers (Groq/Anthropic). When disabled, requests still go to the Hit.AI server to run the rule-based engine, but no data is sent to any external AI provider. Raw resumes are never logged.
              </span>
            </label>
          </div>

          <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-2.5">
            <h3 className="text-sm font-semibold text-foreground">
              Legacy Browser Job Tracker Migration
            </h3>
            <p className="text-xs text-muted-foreground">
              Safely import any previously saved <code>hitai_job_applications</code> records into your active isolated account without duplicates.
            </p>
            <button
              type="button"
              onClick={() => {
                const res = migrateLegacyApplications();
                setStatusMsg(
                  `Migration complete: ${res.migratedCount} migrated, ${res.skippedDuplicates} existing record(s) preserved.`
                );
              }}
              className="px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted"
            >
              Run Safe Tracker Migration
            </button>
          </div>

          <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-2.5">
            <h3 className="text-sm font-semibold text-foreground">
              Data Portability & Right to Erasure
            </h3>
            <p className="text-xs text-muted-foreground">
              Export all profile data, resume versions, tracked applications, and analysis logs as JSON, or permanently wipe this account&apos;s workspace data.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleExportAllData}
                className="px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted"
              >
                Export Account Data (.json)
              </button>

              {!confirmWipe ? (
                <button
                  type="button"
                  onClick={() => setConfirmWipe(true)}
                  className="px-3.5 py-2 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs font-semibold"
                >
                  Delete All Account Data
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      wipeCurrentAccountData();
                      setConfirmWipe(false);
                      setStatusMsg('All data for the current account has been deleted.');
                    }}
                    className="px-3 py-2 rounded-lg bg-destructive text-destructive-foreground text-xs font-semibold"
                  >
                    Confirm Permanent Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
