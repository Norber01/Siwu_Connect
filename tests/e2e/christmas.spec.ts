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
  const year = new Date().getFullYear();
  await signIn(page, 'kofi_mensah');
  await page.clock.setFixedTime(new Date(year, 11, 24, 10, 0));
  await page.goto('/');
  await expect(page.getByTestId('christmas-lights')).toBeVisible();
  await expect(page.getByTestId('santa-hat')).toBeVisible();
  await expect(page.getByText('Merry Christmas', { exact: true })).toBeVisible();
  const card = page.getByRole('region', { name: 'Merry Christmas' });
  await expect(card.getByRole('heading', { name: 'Merry Christmas, Akpafu! 🎄' })).toBeVisible();
  await page.screenshot({ path: 'test-results/christmas-home.png' });
  // The button starts a post with the hashtag.
  await card.getByRole('link', { name: '📸 Share a Christmas photo' }).click();
  await expect(page).toHaveURL(/\/new/);
  await expect(page.getByRole('textbox').first()).toHaveValue('Merry Christmas from home! 🎄 #AkpafuChristmas');
  // Closing the card keeps it closed on this phone.
  await page.goto('/');
  await page.getByRole('button', { name: 'Close the Christmas card' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('christmas-lights')).toBeVisible();
  await expect(card).toHaveCount(0);

  // In January everything is back to normal.
  await page.clock.setFixedTime(new Date(year + 1, 0, 5, 10, 0));
  await page.reload();
  await expect(page.getByText('Five towns · One community')).toBeVisible();
  await expect(page.getByTestId('christmas-lights')).toHaveCount(0);
  await expect(page.getByTestId('santa-hat')).toHaveCount(0);
});
