import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Phase 9 — Responsive Layouts, WCAG Accessibility & End-to-End Workflows', () => {
  test('mobile (375px), tablet (768px), and desktop (1280px) navigation and theme switching work without horizontal overflow', async ({
    page,
  }) => {
    // 1. Mobile viewport (375x812)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Career Intelligence Dashboard/i })
    ).toBeVisible();

    const hasMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasMobileOverflow).toBe(false);

    // Open mobile navigation drawer
    const menuBtn = page.getByRole('button', { name: /Open navigation menu/i });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();

    const drawer = page.getByRole('dialog', { name: /Mobile navigation/i });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Job Prioritizer' }).click();
    await expect(page).toHaveURL(/\/prioritize/);

    // 2. Tablet viewport (768x1024)
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(
      page.getByRole('heading', { name: /Job Application Prioritizer/i })
    ).toBeVisible();

    // 3. Desktop viewport (1280x900)
    await page.setViewportSize({ width: 1280, height: 900 });
    const sidebar = page.getByRole('complementary', {
      name: /Workspace Sidebar/i,
    });
    await expect(sidebar).toBeVisible();

    // Toggle dark/light theme and verify WCAG AA contrast in dark mode too
    const themeBtn = page.getByRole('button', { name: /Switch to dark theme/i });
    await themeBtn.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    const darkAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(darkAxe.violations).toEqual([]);
  });

  test('all implemented feature routes pass WCAG 2.1 AA automated accessibility checks', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const routes = [
      '/profile',
      '/prioritize',
      '/applications',
      '/cover-letter',
      '/interview',
      '/linkedin',
      '/career',
      '/settings',
      '/health',
    ];

    for (const route of routes) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const scan = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        scan.violations,
        `Accessibility violations found on ${route}`
      ).toEqual([]);
    }

    // Verify app-wide 404 not-found screen and WCAG 2.1 AA compliance
    const missingRes = await page.goto('/non-existent-workspace-route');
    expect(missingRes?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { name: /Page not found/i })
    ).toBeVisible();
    const notFoundScan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(notFoundScan.violations).toEqual([]);
  });

  test('CV ingestion -> RAG retrieval -> Evidence Prioritizer -> Job Tracker -> Account Isolation end-to-end workflow', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    // 1. Parse pasted CV text & save active verified profile with RAG chunks
    await page.goto('/profile');
    await page
      .getByLabel(/Or Paste Resume Text/i)
      .fill(
        'Emir Test Engineer\nJunior Full-Stack Engineer\n\nSummary\nEngineer with 1 year of experience in Next.js, TypeScript, and PostgreSQL.\n\nSkills\nTypeScript, React, Next.js, PostgreSQL, Docker, Playwright\n\nProjects\nHit.AI\n- Built Next.js and TypeScript workspace tested with Playwright and PostgreSQL.'
      );
    await page.getByRole('button', { name: /Parse & Extract Facts/i }).click();
    await expect(page.getByText(/semantic RAG chunks/i)).toBeVisible({
      timeout: 15_000,
    });

    await page
      .getByRole('button', { name: /Approve & Save Active Profile/i })
      .click();
    await expect(page.getByText(/Saved & activated/i)).toBeVisible({
      timeout: 10_000,
    });

    // Test semantic RAG retrieval inspector
    await page
      .getByLabel(/Test semantic evidence retrieval/i)
      .fill('PostgreSQL Playwright');
    await expect(page.getByText(/\[Resume v1/i).first()).toBeVisible();

    // 2. Run Job Prioritizer against verified CV and save to Job Tracker
    await page.goto('/prioritize');
    await page.getByLabel(/Company Name/i).fill('Vercel');
    await page.getByLabel(/Role Title/i).fill('Junior Frontend Engineer');
    await page
      .getByPlaceholder('Paste job posting here...')
      .fill(
        'Junior Frontend Engineer. Requirements: React, TypeScript, Next.js, Playwright. Bonus: GraphQL.'
      );
    await page.getByRole('button', { name: 'Analyze opportunity' }).click();

    await expect(page.getByText('Recommendation: Apply')).toBeVisible();
    await page.getByRole('button', { name: /Save to Job Tracker/i }).click();
    await expect(page.getByText('Saved to Tracker')).toBeVisible();

    // 3. Verify saved opportunity in Job Tracker & search/edit
    await page.goto('/applications');
    await expect(page.getByText('Junior Frontend Engineer')).toBeVisible();
    await expect(page.getByText('AI Analysis: Apply')).toBeVisible();

    // 4. Switch to a second isolated user account and verify zero cross-user data leakage
    await page.goto('/settings');
    await page.getByLabel(/Email Address/i).fill('second.user@example.com');
    await page
      .getByRole('button', { name: /Create \/ Switch Isolated Account/i })
      .click();
    await expect(
      page.getByText(/Switched to isolated workspace account/i)
    ).toBeVisible();

    await page.goto('/applications');
    await expect(page.getByText('Junior Frontend Engineer')).not.toBeVisible();
    await expect(
      page.getByText(/You haven't added any job applications yet/i)
    ).toBeVisible();
  });

  test('Cover Letter Generator and Interview Simulator workflows execute end-to-end without paid API keys', async ({
    page,
  }) => {
    // 1. Without a saved profile, Cover Letter directs user to /profile and refuses silent Demo Candidate output
    await page.goto('/cover-letter');
    await expect(
      page.getByRole('link', { name: /Set Up Profile/i })
    ).toHaveAttribute('href', '/profile');
    await page.getByLabel(/Company Name/i).fill('Linear');
    await page.getByLabel(/Target Job Title/i).fill('Product Engineer');
    await page
      .getByLabel(/Job Description/i)
      .fill(
        'Hiring Product Engineer experienced with React, TypeScript, Next.js, and automated testing.'
      );
    await page
      .getByRole('button', { name: 'Generate Cover Letter', exact: true })
      .click();
    await expect(
      page.getByText(/No personal candidate profile saved yet/i)
    ).toContainText('/profile');

    // 2. Save a real personal profile on /profile, then run real Cover Letter & Interview workflows
    await page.goto('/profile');
    await page.getByLabel(/Full Name/i).fill('Deniz Kaya');
    await page.getByLabel(/Target Role/i).fill('Full-Stack Software Engineer');
    await page
      .getByLabel(/Verified Skills/i)
      .fill('React, TypeScript, Next.js');
    await page
      .getByRole('button', { name: /Approve & Save Active Profile/i })
      .click();
    await expect(page.getByText(/Saved & activated/i)).toBeVisible();

    // Cover Letter Generator with real saved profile
    await page.goto('/cover-letter');
    await page.getByLabel(/Company Name/i).fill('Linear');
    await page.getByLabel(/Target Job Title/i).fill('Product Engineer');
    await page
      .getByLabel(/Job Description/i)
      .fill(
        'Hiring Product Engineer experienced with React, TypeScript, Next.js, and automated testing.'
      );
    await page
      .getByRole('button', { name: 'Generate Cover Letter', exact: true })
      .click();

    await expect(page.getByLabel(/Editable Cover Letter/i)).toContainText(
      'Linear'
    );
    await expect(page.getByLabel(/Editable Cover Letter/i)).toContainText(
      'Deniz Kaya'
    );
    await expect(page.getByLabel(/Editable Cover Letter/i)).not.toContainText(
      'Demo Candidate (Fixture)'
    );
    await expect(page.getByText(/Verified Evidence Used/i)).toBeVisible();

    // Interview Simulator with real saved profile
    await page.goto('/interview');
    await page.getByLabel(/Target Role/i).fill('Full-Stack Software Engineer');
    await page
      .getByRole('button', { name: 'Generate Question Set', exact: true })
      .click();
    await expect(page.getByLabel(/Your Answer/i)).toBeVisible();

    await page
      .getByLabel(/Your Answer/i)
      .fill(
        'In my Hit.AI project I designed a deterministic decision engine in TypeScript with Vitest and Playwright tests to eliminate false rejections.'
      );
    await page.getByRole('button', { name: /Evaluate Answer/i }).click();
    await expect(page.getByText(/Rubric Feedback/i)).toBeVisible();
    await expect(page.getByText(/Targeted Follow-Up Question/i)).toBeVisible();
  });
});
