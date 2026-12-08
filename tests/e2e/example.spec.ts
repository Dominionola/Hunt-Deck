import { test, expect } from '@playwright/test';

test('homepage loads', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Hunt Deck/);
});

test('login page accessible', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('h1')).toContainText(/sign in/i);
});