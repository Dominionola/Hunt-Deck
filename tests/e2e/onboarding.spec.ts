import { test, expect, type Page } from '@playwright/test';

/**
 * Onboarding E2E coverage.
 *
 * Group 1 (always runs, no credentials): the auth gate that protects the
 * new-user onboarding flow. A brand-new visitor must never reach the wizard
 * without a session.
 *
 * Group 2 (always runs): the sign-in surface itself — the entry point a new
 * user is redirected to.
 *
 * Group 3 (runs only when E2E_TEST_EMAIL / E2E_TEST_PASSWORD are set): the
 * full first-time wizard via the "start from scratch" path — import -> skills
 * -> targets -> reveal. It stops before "Enter My Mission Control" so it does
 * not persist data to a real account.
 */

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Work or personal email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /Sign In to Hunt Deck/i }).click();
  await page.waitForURL(/\/(onboarding|dashboard)/, { timeout: 30_000 });
}

test.describe('onboarding access gate', () => {
  test('unauthenticated visitor is redirected from /onboarding to /login', async ({ page }) => {
    await page.goto('/onboarding');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: /Sign in/i })).toBeVisible();
  });

  test('deep-linked wizard step does not bypass the auth gate', async ({ page }) => {
    await page.goto('/onboarding?step=reveal');
    await expect(page).toHaveURL(/\/login/);
  });

  test('dashboard is also protected for unauthenticated visitors', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('sign-in surface', () => {
  test('renders the sign-in form with required credentials', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Sign in/i })).toBeVisible();
    await expect(page.getByLabel('Work or personal email')).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Sign In to Hunt Deck/i })).toBeVisible();
  });

  test('offers a route to sign up for brand-new users', async ({ page }) => {
    await page.goto('/login');
    const signup = page.getByRole('link', { name: /Create an account/i });
    await expect(signup).toBeVisible();
    await signup.click();
    // Dev-server route compilation can be slow on first hit; allow a generous window.
    await expect(page).toHaveURL(/\/signup/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /Create an account/i })).toBeVisible({ timeout: 20_000 });
  });
});

const email = process.env.E2E_TEST_EMAIL;
const password = process.env.E2E_TEST_PASSWORD;

test.describe('new-user onboarding wizard', () => {
  test.skip(!email || !password, 'Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run the authenticated wizard flow.');

  test('start-from-scratch walks import -> skills -> targets -> reveal', async ({ page }) => {
    await signIn(page, email!, password!);

    // A brand-new user lands on /onboarding; an already-onboarded user is sent
    // to /dashboard, in which case this flow is not applicable.
    if (!page.url().includes('/onboarding')) {
      test.skip(true, 'Test account has already completed onboarding.');
    }

    await page.goto('/onboarding');

    // Step 1 — Resume import.
    const progress = page.getByRole('navigation', { name: 'Onboarding progress' });
    await expect(progress).toContainText(/Step 1 of 4/i);

    // Take the no-resume path so the test does not need a PDF fixture.
    await page.getByRole('button', { name: /start from scratch/i }).click();

    // Step 2 — Skills. At least three verified skills are required.
    await expect(page.getByRole('heading', { name: /Review your skills/i })).toBeVisible();
    const skillInput = page.getByPlaceholder(/Add another competency/i);
    for (const skill of ['TypeScript', 'React', 'PostgreSQL']) {
      await skillInput.fill(skill);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`^${skill}`) })).toBeVisible();
    }
    await page.getByRole('button', { name: /Confirm Skills/i }).click();

    // Step 3 — Targets. Needs a title plus work arrangement and seniority.
    await expect(page.getByRole('heading', { name: /Where would you like to go next/i })).toBeVisible();
    const roleSearch = page.getByRole('combobox', { name: /Add a role/i });
    await roleSearch.fill('Software Engineer');
    await page.getByRole('option', { name: /Use custom title: Software Engineer/i }).click();
    await page.getByRole('button', { name: 'Remote', exact: true }).click();
    await page.getByRole('button', { name: 'Senior', exact: true }).click();
    await page.getByRole('button', { name: /Preview opportunities/i }).click();

    // Step 4 — Reveal. Stop before saving so the account is untouched.
    await expect(page.getByRole('heading', { name: /Your tailored match radar/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Enter My Mission Control/i })).toBeEnabled();
    await expect(progress).toContainText(/Step 4 of 4/i);
  });
});
