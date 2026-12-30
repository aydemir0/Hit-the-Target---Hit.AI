'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalAppError({
  error,
  retry,
  reset,
}: {
  error: (Error & { digest?: string }) | unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error('Application Route Error:', error);
  }, [error]);

  const digest =
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string'
      ? (error as { digest: string }).digest
      : undefined;

  const handleRetry = () => {
    if (typeof retry === 'function') {
      retry();
      return;
    }
    if (typeof reset === 'function') {
      reset();
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(100dvh-4rem)] p-4 text-center">
      <div className="bg-card border border-border p-8 rounded-xl max-w-md w-full shadow-sm space-y-6">
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-foreground">
            Something went wrong
          </h1>
          <p className="text-muted-foreground text-sm">
            We encountered an unexpected problem while loading this workspace view. Your locally saved profile and job applications remain intact.
          </p>
          {digest && (
            <p className="text-xs text-muted-foreground font-mono">
              Reference: {digest}
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            type="button"
            onClick={handleRetry}
            className="px-4 py-2 bg-primary text-primary-foreground font-medium rounded-lg hover:opacity-95 transition-opacity text-sm"
          >
            Try again
          </button>
          <Link
            href="/"
            className="px-4 py-2 bg-secondary text-secondary-foreground font-medium rounded-lg hover:opacity-90 transition-opacity text-sm"
          >
            Return to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
