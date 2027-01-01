/**
 * Christmas decorations (15 Dec – 1 Jan): lights and a Santa hat on the top bar, a greeting card on Home that
 * starts a #AkpafuChristmas post and can be closed, and gold stars once when the app opens. Gone in January.
 */
import { execFileSync } from 'node:child_process';
import { type Page, expect, test } from '@playwright/test';

async function signIn(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${username}@example.com`);
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('Christmas decorations at Christmas, none in January', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  // The Christmas that is on now or just passed (in January that's last year's), so the clock stays close to today.
  const now = new Date();
  const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  await signIn(page, 'kofi_mensah');
  await page.clock.setFixedTime(new Date(year, 11, 24, 10, 0));
  await page.goto('/');
  // Photo cards look (on for everyone since 31 Dec): the Santa hat on the logo and "Merry Christmas" under it.
  // No coloured lights and no Christmas card on the home screen (fewer colours, the founder's design).
  await expect(page.getByTestId('santa-hat')).toBeVisible();
  await expect(page.getByText('Merry Christmas').first()).toBeVisible();
  await expect(page.getByTestId('christmas-lights')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Merry Christmas' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/christmas-home.png' });

  // In January everything is back to normal.
  await page.clock.setFixedTime(new Date(year + 1, 0, 5, 10, 0));
  await page.reload();
  await expect(page.getByText('Five towns · One community')).toBeVisible();
  await expect(page.getByTestId('christmas-lights')).toHaveCount(0);
  await expect(page.getByTestId('santa-hat')).toHaveCount(0);
});
