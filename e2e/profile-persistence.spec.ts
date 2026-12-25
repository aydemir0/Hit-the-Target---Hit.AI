import { test, expect } from '@playwright/test';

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
    await expect(page.getByRole('status')).toBeVisible();

    // 3. Reload page — form must show real saved profile, NOT Demo Candidate (Fixture)
    await page.reload();
    await expect(page.getByLabel(/Full Name/i)).toHaveValue('Gerçek Kullanıcı');
    await expect(page.getByLabel(/Target Role/i)).toHaveValue('Backend Developer');
    await expect(page.getByLabel(/Verified Skills/i)).toHaveValue('Python, Django');

    // 4. Save again without changing fields — profile must remain intact
    await page
      .getByRole('button', { name: /Approve & Save Active Profile/i })
      .click();
    await expect(page.getByRole('status')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel(/Full Name/i)).toHaveValue('Gerçek Kullanıcı');
    await expect(page.getByLabel(/Verified Skills/i)).toHaveValue('Python, Django');
  });
});
