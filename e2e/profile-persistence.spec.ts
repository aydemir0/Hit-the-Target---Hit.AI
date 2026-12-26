import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Paket 1.1 — Profile persistence without demo overwrite', () => {
  test('new user sees empty profile form, saved profile persists across reloads and re-saves', async ({
    page,
  }) => {
    // 1. Fresh user with no saved profile sees empty form (no Demo Candidate fixture)
    await page.goto('/profile');
    await expect(page.getByLabel(/Full Name/i)).toHaveValue('');
    await expect(page.getByLabel(/Target Role/i)).toHaveValue('');
    await expect(page.getByLabel(/Verified Skills/i)).toHaveValue('');

    // 2. Fill real profile and save
    await page.getByLabel(/Full Name/i).fill('Gerçek Kullanıcı');
    await page.getByLabel(/Target Role/i).fill('Backend Developer');
    await page.getByLabel(/Verified Skills/i).fill('Python, Django');
    await page
      .getByRole('button', { name: /Approve & Save Active Profile/i })
      .click();
    await expect(page.getByText(/Saved & activated/i)).toBeVisible();

    // 3. Reload page — form must show real saved profile, NOT Demo Candidate (Fixture)
    await page.reload();
    await expect(page.getByLabel(/Full Name/i)).toHaveValue('Gerçek Kullanıcı');
    await expect(page.getByLabel(/Target Role/i)).toHaveValue('Backend Developer');
    await expect(page.getByLabel(/Verified Skills/i)).toHaveValue('Python, Django');

    // 4. Save again without changing fields — profile must remain intact
    await page
      .getByRole('button', { name: /Approve & Save Active Profile/i })
      .click();
    await expect(page.getByText(/Saved & activated/i)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel(/Full Name/i)).toHaveValue('Gerçek Kullanıcı');
    await expect(page.getByLabel(/Verified Skills/i)).toHaveValue('Python, Django');
  });

  test('adding a job application preserves legacy over-limit profile verbatim in storage and shows explicit warnings, and CV >2000-char evidence warns user', async ({
    page,
  }) => {
    await page.goto('/applications');

    await page.evaluate(() => {
      const summary4490 = 'S'.repeat(4490);
      const evidence2811 = 'E'.repeat(2811);
      const skills70 = Array.from({ length: 70 }, (_, idx) => `Skill_${idx + 1}`);
      window.localStorage.setItem(
        'hitai_tenant_usr_default_workspace_v2',
        JSON.stringify({
          profile: {
            fullName: 'Legacy Browser User',
            targetRole: 'Principal Engineer',
            experienceLevel: 'Senior',
            yearsOfExperience: 9,
            summary: summary4490,
            skills: skills70,
            projects: [{ name: 'Core Engine', evidence: evidence2811 }],
            isDemoFixture: false,
          },
          resumes: [],
          applications: [],
          analyses: [],
          interviewHistory: [],
          completedMilestones: [],
          legacyMigrated: false,
        })
      );
    });

    await page.reload();

    // Workspace banner explicitly informs user without overwriting storage
    const banner = page.getByTestId('workspace-profile-limit-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('has not been shortened');
    await expect(banner).toContainText('4490');
    await expect(banner).toContainText('2811');
    await expect(banner).toContainText('70');

    // WCAG 2.1 AA check with warning banner visible
    const appsAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(appsAxe.violations).toEqual([]);

    // Add a job application — must NOT truncate stored profile!
    await page.getByLabel(/Company Name/i).fill('Cloudflare');
    await page.getByLabel(/Job Title/i).fill('Systems Engineer');
    await page.getByLabel(/Application Date/i).fill('2026-12-25');
    await page.getByRole('button', { name: 'Add Application' }).click();
    await expect(page.getByText('Cloudflare').first()).toBeVisible();

    const storedLengths = await page.evaluate(() => {
      const parsed = JSON.parse(
        window.localStorage.getItem('hitai_tenant_usr_default_workspace_v2') || '{}'
      );
      return {
        appCount: parsed.applications?.length ?? 0,
        summaryLen: parsed.profile?.summary?.length ?? 0,
        evidenceLen: parsed.profile?.projects?.[0]?.evidence?.length ?? 0,
        skillsLen: parsed.profile?.skills?.length ?? 0,
      };
    });

    expect(storedLengths).toEqual({
      appCount: 1,
      summaryLen: 4490,
      evidenceLen: 2811,
      skillsLen: 70,
    });

    // Navigate to /profile — full unshortened text is loaded in editor & CV >2000-char parse warns user
    await page.goto('/profile');
    await expect(page.getByTestId('legacy-profile-limit-notice')).toBeVisible();

    const longCvBullet =
      'Architected distributed PostgreSQL and Next.js RAG microservices with automated Playwright tests. '.repeat(
        26
      );
    await page
      .getByLabel(/Or Paste Resume Text/i)
      .fill(
        `Deniz Kaya\nSenior Software Engineer\n\nProjects\nHit.AI Platform\n- ${longCvBullet}`
      );
    await page.getByRole('button', { name: /Parse & Extract Facts/i }).click();

    const cvWarning = page.getByTestId('cv-truncation-warning');
    await expect(cvWarning).toBeVisible({ timeout: 15_000 });
    await expect(cvWarning).toContainText('exceeded 2000 characters');

    const profileAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(profileAxe.violations).toEqual([]);
  });
});
