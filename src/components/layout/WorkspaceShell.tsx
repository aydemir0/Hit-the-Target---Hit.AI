'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BadgeCheck,
  Briefcase,
  Compass,
  FileText,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  Settings,
  Sun,
  Target,
  UserCheck,
  X,
} from 'lucide-react';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Core Workspace',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/profile', label: 'CV & Profile (RAG)', icon: UserCheck },
      { href: '/prioritize', label: 'Job Prioritizer', icon: Target },
      { href: '/applications', label: 'Job Tracker', icon: Briefcase },
    ],
  },
  {
    title: 'AI Career Tools',
    items: [
      { href: '/analysis', label: 'Career Chat', icon: MessageSquare },
      { href: '/cover-letter', label: 'Cover Letter', icon: FileText },
      { href: '/interview', label: 'Interview Simulator', icon: Mic },
      { href: '/linkedin', label: 'LinkedIn Optimizer', icon: BadgeCheck },
      { href: '/career', label: 'Career Roadmap', icon: Compass },
    ],
  },
  {
    title: 'System & Account',
    items: [
      { href: '/settings', label: 'Account & Privacy', icon: Settings },
      { href: '/health', label: 'System Health', icon: Activity },
    ],
  },
];

export function WorkspaceShell({
  children,
  isDemoMode = true,
}: {
  children: React.ReactNode;
  isDemoMode?: boolean;
}) {
  const pathname = usePathname() || '/';
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      const saved = window.localStorage.getItem('hitai_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore blocked browser storage when reading theme preference
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  });
  const {
    account,
    isUsingDemoFixture,
    profileNormalizationWarnings,
    storageError,
    clearStorageError,
  } = useWorkspaceStore();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('hitai_theme', next);
      } catch {
        // Theme still toggles in memory when localStorage is full or blocked
      }
    }
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <div className="space-y-6">
      {NAV_GROUPS.map((group) => (
        <div key={group.title}>
          <div className="px-3 mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {group.title}
          </div>
          <ul className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === '/'
                  ? pathname === '/'
                  : pathname.startsWith(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Workspace Sidebar"
        className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card"
      >
        <div className="h-16 flex items-center justify-between px-5 border-b border-border">
          <Link
            href="/"
            className="flex items-center gap-2 font-bold text-lg tracking-tight text-foreground"
          >
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-primary text-primary-foreground text-xs font-bold">
              H
            </span>
            <span>Hit.AI</span>
          </Link>
          <span
            className={`text-xs font-medium px-2 py-0.5 rounded border ${
              isDemoMode
                ? 'bg-muted text-muted-foreground border-border'
                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
            }`}
          >
            {isDemoMode ? 'Demo Engine' : 'Live AI'}
          </span>
        </div>

        <nav
          aria-label="Main Navigation"
          className="flex-1 overflow-y-auto px-3 py-5"
        >
          {renderNavLinks()}
        </nav>

        <div className="p-4 border-t border-border bg-muted/40">
          <Link
            href="/settings"
            className="block rounded-lg p-2.5 hover:bg-muted transition-colors"
          >
            <div className="text-xs font-semibold text-foreground truncate">
              {account.displayName}
            </div>
            <div className="text-xs text-muted-foreground truncate">
              {isUsingDemoFixture ? 'Demo Profile Active' : 'Verified CV Active'}
            </div>
          </Link>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 border-b border-border bg-card/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation-drawer"
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center justify-center p-2 rounded-md border border-border bg-background text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>

            <Link
              href="/"
              className="lg:hidden font-bold text-lg tracking-tight text-foreground"
            >
              Hit.AI
            </Link>

            <span className="hidden sm:inline-block text-xs text-muted-foreground">
              Evidence-Based Career Intelligence Workspace
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/profile"
              className="text-xs font-medium px-2.5 py-1.5 rounded-md border border-border bg-muted text-foreground hover:bg-secondary transition-colors"
            >
              {isUsingDemoFixture ? 'Set Up Your CV' : 'CV Verified'}
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              className="inline-flex items-center justify-center p-2 rounded-md border border-border bg-background text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Sun className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {/* Mobile Accessible Drawer */}
        {mobileOpen && (
          <div
            id="mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="fixed inset-0 z-50 lg:hidden flex"
          >
            <div
              className="fixed inset-0 bg-black/50"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-72 max-w-[85vw] bg-card border-r border-border h-full flex flex-col shadow-xl">
              <div className="h-16 px-4 border-b border-border flex items-center justify-between">
                <span className="font-bold text-lg text-foreground">Hit.AI</span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-md border border-border text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <nav
                aria-label="Mobile Primary Navigation"
                className="flex-1 overflow-y-auto px-3 py-4"
              >
                {renderNavLinks(() => setMobileOpen(false))}
              </nav>
            </div>
          </div>
        )}

        {pathname !== '/profile' && profileNormalizationWarnings.length > 0 && (
          <div
            data-testid="workspace-profile-limit-banner"
            className="mx-4 sm:mx-6 mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                Saved profile exceeds current AI field limits — your stored profile has not been shortened.
              </p>
              <Link
                href="/profile"
                className="font-semibold underline underline-offset-2 hover:opacity-80"
              >
                Review in CV &amp; Profile
              </Link>
            </div>
            <p className="text-muted-foreground">
              AI tools temporarily use a schema-fitted copy ({profileNormalizationWarnings.join(' ')}) until you review and save your profile.
            </p>
          </div>
        )}

        {storageError && (
          <div
            role="alert"
            data-testid="workspace-storage-error-banner"
            className="mx-4 sm:mx-6 mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive flex flex-wrap items-start justify-between gap-3"
          >
            <p className="font-medium leading-relaxed">{storageError}</p>
            <button
              type="button"
              onClick={clearStorageError}
              className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 flex flex-col">{children}</main>
      </div>
    </div>
  );
}
