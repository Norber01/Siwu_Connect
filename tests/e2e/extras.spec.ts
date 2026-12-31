/**
 * People you may know, swiping between the bottom-bar pages, and drawing on a chat photo
 * (sample accounts from scripts/demo-data.mjs, emulator only).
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

/**
 * A quick one-finger sideways swipe across the page (120 ms from touch to lift).
 * It starts where a person would swipe: on the page itself, not on something the app rightly leaves alone
 * (a strip or tab row that scrolls sideways, a text box, a video). Pages load and move under a fixed spot,
 * so the first such height from the middle of the screen is used.
 * Each touch carries the time the finger moved, like on a real phone, so a busy page that handles the
 * events late (a slow CI machine) still sees a quick swipe, not a 700 ms+ drag that the app ignores.
 */
async function swipe(page: Page, from: number, to: number) {
  const y = await page.evaluate(
    ({ xs }) => {
      const free = (x: number, y: number) => {
        let el = document.elementFromPoint(x, y);
        if (!el) return false;
        for (; el && el !== document.body; el = el.parentElement) {
          if (el.matches('input, textarea, select, video, [contenteditable], [data-no-swipe], [role=dialog], nav')) return false;
          const h = el as HTMLElement;
          if (h.scrollWidth > h.clientWidth + 4 && ['auto', 'scroll'].includes(getComputedStyle(h).overflowX)) return false;
        }
        return true;
      };
      const ys = [290, 330, 370, 410, 450, 490, 530, 250, 210];
      return ys.find((y) => xs.every((x) => free(x, y))) ?? null;
    },
    { xs: [from, (from + to) / 2] },
  );
  expect(y, 'a spot on the page to swipe on').not.toBeNull();
  const cdp = await page.context().newCDPSession(page);
  const t0 = Date.now() / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y: y! }], timestamp: t0 });
  for (let i = 1; i <= 5; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * i) / 5, y: y! }], timestamp: t0 + i * 0.02 });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t0 + 0.12 });
}

test('suggestions, swiping between tabs and drawing on a chat photo', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'phone features');
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await signIn(page, 'demo_admin');

  // Someone from the same hometown is suggested, with Add friend (on Explore; the home screen keeps to posts).
  await page.goto('/explore');
  const suggestions = page.getByRole('region', { name: 'People you may know' });
  await expect(suggestions).toBeVisible();
  await expect(suggestions.getByRole('button', { name: 'Add friend' }).first()).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();

  // Swipe left: Home → Sports → Chat; swipe right goes back.
  await swipe(page, 330, 60);
  await expect(page).toHaveURL(/\/sports$/);
  await expect(page.getByRole('heading', { name: 'Sports Centre' })).toBeVisible();
  await swipe(page, 330, 60);
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole('tablist', { name: 'Show chats' })).toBeVisible();
  await swipe(page, 60, 330);
  await expect(page).toHaveURL(/\/sports$/);

  // Chat photo: crop, then draw on it with the pencil, then send.
  await page.goto('/chat/room_all');
  await page.getByLabel('Choose photo or video to send').setInputFiles('apps/web/public/icon-512.png');
  // Free crop: drag the bottom edge up, so the square photo becomes a wide one.
  await expect(page.getByRole('radio', { name: '✂️ Free' })).toHaveAttribute('aria-checked', 'true');
  const area = page.getByRole('group', { name: /Crop area/ });
  const before = (await area.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height - 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height * 0.5, { steps: 8 });
  await page.mouse.up();
  const after = (await area.boundingBox())!;
  expect(after.height).toBeLessThan(before.height * 0.6);
  await page.screenshot({ path: test.info().outputPath('crop.png') });
  await page.getByRole('button', { name: '✏️ Draw on photo' }).click();
  const canvas = page.getByLabel('Photo — draw on it with your finger');
  await expect(canvas).toBeVisible();
  const c = (await canvas.boundingBox())!;
  expect(c.width / c.height).toBeGreaterThan(1.6); // about twice as wide as tall now
  await page.getByRole('radio', { name: 'Colour #3b82f6' }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: '↶ Undo' })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('draw.png') });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(canvas).toBeHidden();
  await expect(page.getByRole('button', { name: 'View photo' }).last()).toBeVisible({ timeout: 20_000 });
});

test('chat wallpapers: a preset for one chat, a photo for all chats; only on this phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'phone features');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await signIn(page, 'demo_admin');
  await page.goto('/chat/room_all');
  const layer = page.getByTestId('chat-wallpaper');
  await expect(layer).toHaveCount(0);

  // A preset, for this chat only.
  await page.getByRole('button', { name: 'Chat wallpaper' }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat wallpaper' });
  await dialog.getByRole('button', { name: 'Sunset' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(layer).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill('Nice wallpaper!');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Nice wallpaper!')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('wallpaper-preset.png') });
  await page.reload();
  await expect(layer).toBeVisible(); // remembered
  await page.goto('/chat/room_odomi');
  await expect(layer).toHaveCount(0); // other chats unchanged

  // A photo for all chats.
  await page.getByRole('button', { name: 'Chat wallpaper' }).click();
  await dialog.getByRole('radio', { name: 'All chats' }).click();
  await dialog.getByLabel('Choose a wallpaper photo').setInputFiles('apps/web/public/icon-512.png');
  await page.getByRole('button', { name: 'Done' }).first().click(); // crop screen
  await expect(dialog.getByLabel('Darken photo')).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(layer).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('wallpaper-photo.png') });
  await page.goto('/chat/room_all');
  await expect(layer).toBeVisible(); // still its own (Sunset)
});
