import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

const email = process.env.E2E_TEST_EMAIL;
const password = process.env.E2E_TEST_PASSWORD;
const cvPath = process.env.E2E_TEST_CV_PATH || 'C:\\Users\\DELL\\Downloads\\Dominion_Samuel_CV.pdf';

async function signIn(page: Page, userEmail: string, userPassword: string) {
  await page.goto('/login');
  await page.getByLabel('Work or personal email').fill(userEmail);
  await page.getByLabel('Password', { exact: true }).fill(userPassword);
  await page.getByRole('button', { name: /Sign In to Hunt Deck/i }).click();
  await page.waitForURL(/\/(onboarding|dashboard)/, { timeout: 30_000 });
}

test.describe('onboarding CV upload + LinkedIn Gemini optimizer', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!email || !password, 'Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run authenticated E2E tests.');

  test('uploads PDF CV, completes onboarding, and enters Mission Control', async ({ page }) => {
    test.skip(!fs.existsSync(cvPath), `CV fixture not found at ${cvPath}`);
    test.setTimeout(90_000);

    await signIn(page, email!, password!);

    if (!page.url().includes('/onboarding')) {
      test.skip(true, 'Test account has already completed onboarding.');
    }

    // Step 1 — Upload PDF CV
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(cvPath);
    await expect(page.getByText(/Dominion_Samuel_CV\.pdf/i)).toBeVisible();

    await page.getByRole('button', { name: /Verify Skills/i }).click();

    // Step 2 — Wait for extraction and confirm at least 3 skills
    await expect(page.getByRole('heading', { name: /Review your skills/i })).toBeVisible({ timeout: 60_000 });
    const confirmSkillsBtn = page.getByRole('button', { name: /Confirm Skills/i });
    if (!(await confirmSkillsBtn.isEnabled())) {
      const skillInput = page.getByPlaceholder(/Add another competency/i);
      for (const skill of ['TypeScript', 'React', 'PostgreSQL']) {
        await skillInput.fill(skill);
        await page.getByRole('button', { name: 'Add', exact: true }).click();
        if (await confirmSkillsBtn.isEnabled()) break;
      }
    }
    await expect(confirmSkillsBtn).toBeEnabled();
    await confirmSkillsBtn.click();

    // Step 3 — Targets
    await expect(page.getByRole('heading', { name: /Where would you like to go next/i })).toBeVisible();
    const roleSearch = page.getByRole('combobox', { name: /Add a role/i });
    await roleSearch.fill('Software Engineer');
    await page.getByRole('option', { name: /Use custom title: Software Engineer/i }).click();
    await page.getByRole('button', { name: 'Remote', exact: true }).click();
    await page.getByRole('button', { name: 'Senior', exact: true }).click();
    await page.getByRole('button', { name: /Preview opportunities/i }).click();

    // Step 4 — Save & enter Mission Control
    await expect(page.getByRole('heading', { name: /Your tailored match radar/i })).toBeVisible();
    const enterBtn = page.getByRole('button', { name: /Enter My Mission Control/i });
    await expect(enterBtn).toBeEnabled();
    await enterBtn.click();

    await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('LinkedIn Optimizer uses live Gemini API (generationSource: ai)', async ({ page }) => {
    test.setTimeout(60_000);

    await signIn(page, email!, password!);

    const optimizePromise = page.waitForResponse(
      (res) => res.url().includes('/api/linkedin/optimize') && res.request().method() === 'POST',
      { timeout: 45_000 }
    );

    await page.goto('/dashboard/linkedin');
    await expect(page.getByRole('heading', { name: /LinkedIn Profile Optimizer/i })).toBeVisible();

    const optimizeRes = await optimizePromise;
    expect(optimizeRes.status()).toBe(200);

    const payload = (await optimizeRes.json()) as {
      generationSource?: string;
      headlineVariants?: unknown[];
      aboutSection?: { aboutText?: string };
    };

    expect(payload.generationSource).toBe('ai');
    expect(Array.isArray(payload.headlineVariants) && payload.headlineVariants.length > 0).toBe(true);
    expect(typeof payload.aboutSection?.aboutText === 'string' && payload.aboutSection.aboutText.length > 0).toBe(true);
  });
});
