import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { WorkspaceShell } from '@/components/layout/WorkspaceShell';
import { isDemoExecutionMode } from '@/lib/ai/model-config';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: {
    default: 'Hit.AI — Evidence-Based AI Career Intelligence Workspace',
    template: '%s | Hit.AI',
  },
  description:
    'Evidence-based job application prioritizer, CV RAG intelligence, tailored cover letter generator, interview simulator, LinkedIn optimizer, and application tracker.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isDemoMode = isDemoExecutionMode();

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <WorkspaceShell isDemoMode={isDemoMode}>{children}</WorkspaceShell>
      </body>
    </html>
  );
}
