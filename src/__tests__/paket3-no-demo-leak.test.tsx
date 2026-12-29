import React from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CoverLetterPage from '@/app/cover-letter/page';
import InterviewPage from '@/app/interview/page';
import LinkedInPage from '@/app/linkedin/page';
import CareerDevelopmentPage from '@/app/career/page';

describe('Paket 3.6 — Demo Candidate Must Never Enter Real User Outputs When No Profile Exists', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.dispatchEvent(new Event('storage'));
  });

  test('1. Cover Letter without a saved profile directs user to /profile, refuses to sign "Demo Candidate (Fixture)" on normal submit, and offers a separate labeled sample button', async () => {
    render(<CoverLetterPage />);

    // Must direct user to /profile when no profile is saved
    const profileLinks = screen.getAllByRole('link', {
      name: /profile/i,
    });
    expect(
      profileLinks.some((el) => el.getAttribute('href') === '/profile')
    ).toBe(true);

    // Normal submit must NOT produce "Sincerely, Demo Candidate (Fixture)"
    fireEvent.change(screen.getByLabelText(/Company Name/i), {
      target: { value: 'Linear' },
    });
    fireEvent.change(screen.getByLabelText(/Target Job Title/i), {
      target: { value: 'Product Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/Job Description/i), {
      target: {
        value:
          'Hiring Product Engineer experienced with React, TypeScript, Next.js, and automated testing.',
      },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /^Generate Cover Letter$/i })
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/\/profile|profile/i);
    expect(screen.queryByLabelText(/Editable Cover Letter/i)).toBeNull();

    // Separate, explicitly labeled sample button generates a clearly labeled sample output
    const sampleBtn = screen.getByRole('button', {
      name: /Sample.*Demo Candidate/i,
    });
    fireEvent.click(sampleBtn);

    const editor = (await screen.findByLabelText(
      /Editable Cover Letter/i
    )) as HTMLTextAreaElement;
    expect(editor.value).toContain('Demo Candidate (Fixture)');
    expect(
      screen.getByText(/Sample Output — Demo Candidate \(Fixture\)/i)
    ).toBeTruthy();
  });

  test('2. Interview, LinkedIn, and Career pages without a saved profile direct user to /profile, block silent demo fixture injection, and offer separate labeled sample buttons', async () => {
    // Interview page
    const { unmount: unmountInterview } = render(<InterviewPage />);
    expect(
      screen
        .getAllByRole('link', { name: /profile/i })
        .some((el) => el.getAttribute('href') === '/profile')
    ).toBe(true);

    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Backend Engineer' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /^Generate Question Set$/i })
    );
    const interviewAlert = await screen.findByRole('alert');
    expect(interviewAlert.textContent).toMatch(/\/profile|profile/i);
    expect(screen.queryByLabelText(/Your Answer/i)).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: /Sample.*Demo Candidate/i })
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/Your Answer/i)).toBeTruthy();
    });
    unmountInterview();

    // LinkedIn page
    const { unmount: unmountLinkedIn } = render(<LinkedInPage />);
    expect(
      screen
        .getAllByRole('link', { name: /profile/i })
        .some((el) => el.getAttribute('href') === '/profile')
    ).toBe(true);

    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: 'Warehouse Supervisor' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /^Analyze & Optimize Sections$/i })
    );
    const linkedInAlert = await screen.findByRole('alert');
    expect(linkedInAlert.textContent).toMatch(/\/profile|profile/i);
    expect(screen.queryByText(/^Suggested Headline$/i)).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: /Sample.*Demo Candidate/i })
    );
    await waitFor(() => {
      expect(screen.getByText(/Suggested Headline/i)).toBeTruthy();
    });
    unmountLinkedIn();

    // Career page
    render(<CareerDevelopmentPage />);
    expect(
      screen
        .getAllByRole('link', { name: /profile/i })
        .some((el) => el.getAttribute('href') === '/profile')
    ).toBe(true);
    // Must NOT display Demo Candidate's 5 skills as verified before sample preview is requested
    expect(screen.queryByText(/Verified Core Skills \(5\//i)).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: /Sample.*Demo Candidate/i })
    );
    expect(screen.getByText(/Verified Core Skills \(5\//i)).toBeTruthy();
  });
});
