import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(100dvh-4rem)] p-4 text-center">
      <div className="bg-card border border-border p-8 rounded-xl max-w-md w-full shadow-sm space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Error 404
          </p>
          <h1 className="text-2xl font-bold text-foreground">Page not found</h1>
          <p className="text-muted-foreground text-sm">
            The page you requested does not exist or may have been moved within the Hit.AI workspace.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/"
            className="px-4 py-2 bg-primary text-primary-foreground font-medium rounded-lg hover:opacity-95 transition-opacity text-sm"
          >
            Return to Dashboard
          </Link>
          <Link
            href="/prioritize"
            className="px-4 py-2 bg-secondary text-secondary-foreground font-medium rounded-lg hover:opacity-90 transition-opacity text-sm"
          >
            Job Prioritizer
          </Link>
        </div>
      </div>
    </div>
  );
}
