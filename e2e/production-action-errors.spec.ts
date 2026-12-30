import { test, expect } from '@playwright/test';

test.describe('Paket 4.1 — Production Server Action Form Validation & Rate-Limit Error Readability', () => {
  test.use({
    extraHTTPHeaders: {
      'x-forwarded-for': '203.0.113.199',
    },
  });

  test('server-side form validation error and 16th-request rate limit render readable messages without Minified React error #441', async ({
    page,
  }) => {
    test.setTimeout(90_000);

    // 1. Seed a minimal saved profile (without pre-filled LinkedIn sections) and trigger server-side validation error on /linkedin
    await page.goto('/linkedin');
    await page.evaluate(() => {
      window.localStorage.setItem(
        'hitai_tenant_usr_default_workspace_v2',
        JSON.stringify({
          profile: {
            fullName: 'Prod Error Tester',
            targetRole: 'Backend Software Engineer',
            experienceLevel: 'Mid',
            yearsOfExperience: 3,
            skills: [],
            projects: [],
            isDemoFixture: false,
          },
          resumes: [],
          applications: [],
          analyses: [],
          interviewHistory: [],
          completedMilestones: [],
          legacyMigrated: true,
        })
      );
    });
    await page.reload();

    await page
      .getByRole('button', { name: 'Analyze & Optimize Sections', exact: true })
      .click();

    const linkedInError = page.locator('form [role="alert"]');
    await expect(linkedInError).toBeVisible();
    await expect(linkedInError).toContainText(
      'Please paste at least your LinkedIn headline, summary, experience, or skills/projects content.'
    );
    await expect(linkedInError).not.toContainText('Minified React error');
    await expect(linkedInError).not.toContainText('Server Components render');

    // 2. Trigger server-side rate limit (limit: 15/min) on /prioritize and verify readable rate-limit message
    await page.goto('/prioritize');
    await page
      .getByPlaceholder('Paste job posting here...')
      .fill('Backend Engineer role requiring TypeScript, Node.js, and PostgreSQL.');

    const analyzeBtn = page.getByRole('button', {
      name: 'Analyze opportunity',
      exact: true,
    });

    for (let i = 0; i < 15; i++) {
      const actionResponse = page.waitForResponse(
        (res) =>
          res.url().includes('/prioritize') && res.request().method() === 'POST'
      );
      await analyzeBtn.click();
      await actionResponse;
      await expect(analyzeBtn).toBeEnabled({ timeout: 15_000 });
    }

    // 16th request exceeds rate limit -> must render readable error, never Minified React error #441
    const rateLimitedResponse = page.waitForResponse(
      (res) =>
        res.url().includes('/prioritize') && res.request().method() === 'POST'
    );
    await analyzeBtn.click();
    await rateLimitedResponse;
    await expect(
      page.getByText(/Rate limit exceeded/i)
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('body')).not.toContainText('Minified React error');
    await expect(page.locator('body')).not.toContainText(
      'omitted in production builds'
    );
  });
});
