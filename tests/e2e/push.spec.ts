/**
 * Phone notifications in the browser: the "turn on" prompt and the choices in Settings.
 * (Delivery itself is tested in apps/api/test/push.test.ts; the dev server has no service worker.)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('notification prompt and choices', async ({ page }) => {
  // Headless Chrome always reports notifications as blocked; act like a phone that has not been asked yet.
  await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' }));
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();

  // A friendly prompt on the home page, which "Not now" hides.
  const prompt = page.getByText('Don’t miss messages and goals');
  await expect(prompt).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Turn on', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(prompt).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(prompt).toHaveCount(0);

  // Settings: choose what to be notified about; it is saved for all devices.
  await page.goto('/settings');
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: /Notifications/ }).click();
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn on notifications' })).toBeVisible({ timeout: 15_000 });
  const likes = page.getByRole('checkbox', { name: /Reactions and reposts/ });
  await expect(likes).toBeChecked();
  // Members don't see the staff option.
  await expect(page.getByRole('checkbox', { name: /Reports and approvals/ })).toHaveCount(0);
  let saved = page.waitForResponse((r) => r.url().endsWith('/push/prefs') && r.request().method() === 'POST');
  await likes.uncheck();
  expect((await saved).status()).toBe(200);
  saved = page.waitForResponse((r) => r.url().endsWith('/push/prefs') && r.request().method() === 'POST');
  await page.getByText('All matches').click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Reactions and reposts/ })).not.toBeChecked();
  await expect(page.getByRole('radio', { name: 'All matches' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Messages/ })).toBeChecked();
});

test('settings are grouped, and autoplay can be switched off', async ({ page }) => {
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/settings');
  const list = page.getByRole('navigation', { name: 'Settings' });
  for (const name of ['Profile', 'Privacy', 'Notifications', 'Videos and data', 'Appearance', 'Help and feedback', 'Account']) {
    await expect(list.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  }
  await list.getByRole('link', { name: /Videos and data/ }).click();
  const autoplay = page.getByRole('checkbox', { name: /Autoplay videos/ });
  await expect(autoplay).toBeChecked();
  await autoplay.uncheck();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Autoplay videos/ })).not.toBeChecked();
});

test('comments can be liked and replied to', async ({ page }) => {
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/p/p2');
  const tag = Date.now().toString(36);
  await page.getByLabel('Add a comment').fill(`Akwaaba ${tag}`);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  const mine = page.getByRole('article', { name: 'Comment' }).filter({ hasText: `Akwaaba ${tag}` });
  await expect(mine).toBeVisible();
  await mine.getByRole('button', { name: 'Like comment' }).click();
  await expect(mine.getByRole('button', { name: 'Unlike comment' })).toContainText('1');
  await mine.getByRole('button', { name: 'Reply' }).click();
  // The reply box opens right under the comment (not at the top of the page), quoting it.
  const replyBox = page.getByRole('form', { name: 'Reply to Kofi Mensah' });
  await expect(replyBox.getByText('Replying to Kofi Mensah')).toBeVisible();
  await expect(replyBox).toContainText(`Akwaaba ${tag}`);
  await expect(page.getByRole('textbox', { name: 'Reply to Kofi Mensah' })).toBeFocused();
  const [cBox, rBox] = [await mine.boundingBox(), await replyBox.boundingBox()];
  expect(rBox!.y).toBeGreaterThan(cBox!.y);
  // It's moved into view, clear of the floating bottom bar on phones (tester: it was hidden behind it).
  await expect(replyBox).toBeInViewport({ ratio: 1 });
  const bar = page.locator('nav[aria-label="Main"]').first();
  if ((await bar.isVisible()) && test.info().project.name === 'mobile') {
    await page.getByRole('textbox', { name: 'Reply to Kofi Mensah' }).blur();
    await page.waitForTimeout(800);
    const [r, n] = [await replyBox.boundingBox(), await bar.boundingBox()];
    expect(r!.y + r!.height).toBeLessThanOrEqual(n!.y);
    await page.getByRole('textbox', { name: 'Reply to Kofi Mensah' }).focus();
    // The keyboard opens (the screen gets shorter): the box moves up to stay just above it.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.5) });
    await page.waitForTimeout(800);
    await expect(replyBox).toBeInViewport({ ratio: 1 });
    await page.setViewportSize(size);
  }
  await page.waitForTimeout(5200); // one comment every 5 seconds
  await page.getByRole('textbox', { name: 'Reply to Kofi Mensah' }).fill(`Thanks ${tag}`);
  await replyBox.getByRole('button', { name: 'Reply', exact: true }).click();
  const reply = page.getByRole('list', { name: 'Replies' }).getByRole('article', { name: 'Reply' }).filter({ hasText: `Thanks ${tag}` });
  await expect(reply).toBeVisible();
  // The reply shows the comment it answers.
  await expect(reply.getByRole('button', { name: `Replying to: Akwaaba ${tag}` })).toBeVisible();
  await expect(replyBox).toHaveCount(0);
  await page.screenshot({ path: '/tmp/claude-0/comments.png' });
});

test('stickers in chat, including your own from the gallery', async ({ page }) => {
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/chat/room_all');
  await page.getByRole('button', { name: 'Stickers and emoji' }).click();
  await page.getByRole('button', { name: 'Send sticker Akwaaba!' }).click();
  await expect(page.getByRole('img', { name: 'Sticker: Akwaaba!' }).last()).toBeVisible();
  // My stickers: make one from a picture.
  await page.getByRole('tab', { name: 'My stickers' }).click();
  await page.getByLabel('Choose a picture for a sticker').setInputFiles('apps/web/public/icon-512.png');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Sticker added')).toBeVisible();
  await page.waitForTimeout(1100);
  await page.getByRole('button', { name: 'Send my sticker' }).first().click();
  await expect(page.getByRole('img', { name: 'Sticker' }).last()).toBeVisible();
  // Emoji go into the message box.
  await page.getByRole('tab', { name: 'Emoji' }).click();
  await page.getByRole('button', { name: 'Add 🔥' }).click();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('🔥');
  await page.screenshot({ path: '/tmp/claude-0/stickers.png' });
});

test('iPhone visitors are shown how to install the app', async ({ browser }, info) => {
  test.skip(info.project.name !== 'mobile');
  const { devices } = await import('@playwright/test');
  const { defaultBrowserType: _b, ...iphone } = devices['iPhone 13'];
  void _b;
  const ctx = await browser.newContext(iphone);
  const page = await ctx.newPage();
  await page.goto('/welcome');
  const pop = page.getByRole('dialog', { name: 'Install Siwu Connect' });
  await expect(pop).toBeVisible({ timeout: 10_000 });
  await expect(pop.getByText('Add to Home Screen')).toBeVisible();
  await page.screenshot({ path: '/tmp/claude-0/ios-install.png' });
  await pop.getByRole('button', { name: 'Got it' }).click();
  await expect(pop).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(5000);
  await expect(page.getByRole('dialog', { name: 'Install Siwu Connect' })).toHaveCount(0); // not again for two weeks
  await ctx.close();
});

test('officials: gold badge, message requests instead of friend requests; hometown is fixed', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(150_000);
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const signIn = async (p: typeof page, u: string) => {
    await p.goto('/login');
    await p.getByLabel('Email').fill(`${u}@example.com`);
    await p.getByLabel('Password').fill('demo-password-1');
    await p.getByRole('button', { name: 'Sign in' }).click();
    await expect(p.getByRole('navigation', { name: 'Main' })).toBeVisible();
  };
  // The Super Admin makes Efua an official.
  await signIn(page, 'demo_admin');
  await page.goto('/u/efua_adokor');
  await page.getByRole('button', { name: '👑 Make official' }).click();
  await page.getByLabel('Title').fill('Queen Mother of Akpafu Adokor');
  await page.getByRole('button', { name: 'Make official', exact: true }).click();
  await expect(page.getByText('Queen Mother of Akpafu Adokor')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Official account' }).first()).toBeVisible();

  // Kofi can't add her as a friend, but can message her.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const kofi = await ctx.newPage();
  await signIn(kofi, 'kofi_mensah');
  await kofi.goto('/u/efua_adokor');
  await expect(kofi.getByRole('button', { name: 'Add friend' })).toHaveCount(0);
  await kofi.getByRole('button', { name: 'Message' }).click();
  await kofi.getByLabel('Message', { exact: true }).fill('Good afternoon Nana, may I ask about the festival?');
  await kofi.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(kofi.getByText('Message request sent')).toBeVisible();

  // Efua sees it under Requests, reads it, accepts, replies.
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const efua = await ctx2.newPage();
  await signIn(efua, 'efua_adokor');
  await efua.goto('/chat');
  await efua.getByRole('tab', { name: /Requests/ }).click();
  await efua.getByRole('region', { name: 'Message requests' }).getByRole('link').first().click();
  await expect(efua.getByText('may I ask about the festival?')).toBeVisible();
  await expect(efua.getByText('Accept the request above to reply.')).toBeVisible();
  await efua.getByRole('button', { name: 'Accept' }).click();
  await efua.getByLabel('Message', { exact: true }).fill('Yes my son, ask.');
  await efua.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(kofi.getByText('Yes my son, ask.')).toBeVisible();

  // Hold (right-click) a chat for its menu: delete it; a new message brings it back.
  await kofi.goto('/chat');
  const row = kofi.getByRole('link', { name: /Efua/ }).first();
  await row.click({ button: 'right' });
  await kofi.getByRole('button', { name: 'Delete chat' }).click();
  await kofi.getByRole('button', { name: 'Delete chat' }).click(); // confirm
  await expect(kofi.getByText('Chat deleted.')).toBeVisible();
  await expect(kofi.getByRole('link', { name: /Efua/ })).toHaveCount(0);
  await efua.waitForTimeout(1100);
  await efua.getByLabel('Message', { exact: true }).fill('One more thing');
  await efua.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(kofi.getByRole('link', { name: /Efua/ }).first()).toBeVisible();
  await kofi.getByRole('link', { name: /Efua/ }).first().click();
  await expect(kofi.getByText('One more thing')).toBeVisible();
  await expect(kofi.getByText('Yes my son, ask.')).toHaveCount(0); // older messages stay deleted for Kofi

  // The hometown can't be changed in Settings.
  await kofi.goto('/settings/profile');
  await expect(kofi.getByText("Your hometown can't be changed")).toBeVisible();
  await ctx.close();
  await ctx2.close();
});

test('the Back button works like in an app', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('article', { name: 'Post' }).first().waitFor();

  // Back closes the comments first, and stays on the page.
  await page.getByRole('link', { name: /^Comment/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Comments' })).toBeVisible();
  await page.waitForFunction(() => !!(history.state as { siwuOverlay?: string } | null)?.siwuOverlay); // its Back step is in place
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Comments' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);

  // Back closes the Create window. (Scroll up first: the bottom bar hides while scrolling down.)
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('dialog', { name: 'Create' })).toBeVisible();
  await page.waitForFunction(() => !!(history.state as { siwuOverlay?: string } | null)?.siwuOverlay); // its Back step is in place
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Create' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);

  // Tabs don't pile up: Home → Chat → Sports, then Back returns Home.
  await page.getByRole('link', { name: /^Chat/ }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await page.getByRole('link', { name: 'Sports' }).click();
  await expect(page).toHaveURL(/\/sports$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);

  // After posting, Back doesn't return to the post form.
  await page.goto('/new');
  await page.getByLabel('Your post').fill(`Back button check ${Date.now()}`);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('Your post is live.')).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/\/new/);
});

test('reactions on stories', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'mobile');
  test.setTimeout(120_000);
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const signIn = async (p: typeof page, u: string) => {
    await p.goto('/login');
    await p.getByLabel('Email').fill(`${u}@example.com`);
    await p.getByLabel('Password').fill('demo-password-1');
    await p.getByRole('button', { name: 'Sign in' }).click();
    await expect(p.getByRole('navigation', { name: 'Main' })).toBeVisible();
  };
  // The admin shares a story with everyone.
  await signIn(page, 'demo_admin');
  await page.goto('/stories/new');
  // "Photo or video" offers Camera, Record video and Gallery.
  await page.getByRole('button', { name: 'Photo or video', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Add a photo or video' }).getByRole('button', { name: 'Record video' })).toBeVisible();
  await page.screenshot({ path: '/tmp/claude-0/attach-sheet.png' });
  await page.keyboard.press('Escape');
  await page.getByLabel('Story text').fill('Akwaaba to the festival!');
  await page.getByLabel('Who can see this story?').selectOption('all');
  await page.getByRole('button', { name: 'Share to your story' }).click();
  await expect(page.getByText('Your story is up for 24 hours')).toBeVisible();

  // Kofi watches it and reacts.
  const ctx = await browser.newContext({ ...(test.info().project.use as object) });
  const kofi = await ctx.newPage();
  await signIn(kofi, 'kofi_mensah');
  await kofi.getByRole('button', { name: 'View story' }).first().click();
  await kofi.getByRole('button', { name: 'React ❤️' }).click();
  await expect(kofi.getByRole('button', { name: 'React ❤️' })).toHaveAttribute('aria-pressed', 'true');
  await kofi.screenshot({ path: '/tmp/claude-0/story-react.png' });
  await kofi.waitForTimeout(1500); // let the reaction reach the server before closing
  await ctx.close();

  // The admin sees who reacted.
  await page.goto('/');
  await page.getByRole('link', { name: 'Add to your story' }).waitFor();
  await page.getByRole('button', { name: 'View story' }).first().click();
  await page.getByRole('button', { name: 'See who viewed your story' }).click();
  await expect(page.getByLabel('Reacted ❤️')).toBeVisible();
});

test('full-screen videos: swipe up for the next one', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  // Three video posts (straight into the test database).
  const now = Date.now();
  const writes = [
    ['one', 'akpafu', 'odomi'],
    ['two', 'akpafu', 'odomi'],
    ['three', 'akpafu', 'odomi'],
    ['todzi', 'town', 'todzi'], // Kofi's town only: shown to him
    ['sokpo', 'town', 'sokpo'], // another town only: not shown
  ].map(([n, visibility, townId], i) => ({
    update: {
      name: `projects/demo-siwu/databases/(default)/documents/posts/vid${i}`,
      fields: {
        authorId: { stringValue: 'demo_admin' },
        townId: { stringValue: townId! },
        text: { stringValue: `Video ${n}` },
        visibility: { stringValue: visibility! },
        status: { stringValue: 'published' },
        pinned: { booleanValue: false },
        reactionCount: { integerValue: '0' },
        commentCount: { integerValue: '0' },
        reactions: { mapValue: { fields: {} } },
        media: { arrayValue: { values: [{ mapValue: { fields: { type: { stringValue: 'video' }, url: { stringValue: `http://localhost:8787/videos/x/${n}.webm` }, posterUrl: { nullValue: null } } } }] } },
        createdAt: { timestampValue: new Date(now - i * 60_000).toISOString() },
      },
    },
  }));
  const r = await fetch('http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents:commit', {
    method: 'POST',
    headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
  expect(r.ok).toBe(true);

  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  // Videos are in the menu (grid button) and open from any video post.
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Videos', exact: true }).click();
  const viewer = page.getByRole('region', { name: 'Videos' });
  await expect(viewer).toBeVisible();
  // Videos come in a shuffled order (a new one each visit): read the order on screen.
  const captions = viewer.getByText(/^Video (one|two|three|todzi)$/);
  await expect(captions).toHaveCount(4);
  const order = await captions.allTextContents();
  await expect(viewer.getByText(order[0]!, { exact: true })).toBeInViewport();
  // Swipe up → the next video fills the screen.
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 900);
  await expect(viewer.getByText(order[1]!, { exact: true })).toBeInViewport();
  await expect(viewer.getByText(order[0]!, { exact: true })).not.toBeInViewport();
  // Kofi's town's own videos are included; other towns' town-only videos are not.
  await expect(viewer.getByText('Video todzi')).toHaveCount(1);
  await expect(viewer.getByText('Video sokpo')).toHaveCount(0);
  // Back closes the viewer.
  await page.goBack();
  await expect(viewer).toHaveCount(0);
});

test('choosing several photos: each one gets its own crop screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/new');
  const png = readFileSync('apps/web/public/icon-512.png');
  await page.getByLabel('Choose photos or videos').setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: png },
    { name: 'b.png', mimeType: 'image/png', buffer: png },
  ]);
  const done = page.getByRole('dialog', { name: 'Crop photo' }).getByRole('button', { name: 'Done' });
  await done.click();
  // The second photo's screen is ready to use (it used to stay stuck on a spinning Done).
  await expect(done).toBeEnabled();
  await done.click();
  await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(2, { timeout: 30_000 });
});

test('group info: the admin adds an about and a photo; members see them', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/chat/grp_demofamily');
  await page.getByRole('button', { name: 'Group info' }).click();
  const dialog = page.getByRole('dialog', { name: 'Group info' });
  await expect(dialog.getByText('2 members').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Add' }).click();
  await dialog.getByLabel('About the group').fill('Our family in Todzi and abroad 🏡');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Group info saved.')).toBeVisible();
  await expect(dialog.getByText('Our family in Todzi and abroad 🏡')).toBeVisible();
  await dialog.getByLabel('Choose group photo').setInputFiles('apps/web/public/icon-512.png');
  await page.getByRole('dialog', { name: 'Group photo' }).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Group photo changed.')).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole('img', { name: 'Group photo' })).toHaveAttribute('src', /\/images\//);
  // Tap the photo to see it full-screen, on top of the Group info window.
  await dialog.getByRole('button', { name: 'View group photo' }).click();
  const viewer = page.getByRole('dialog', { name: 'Todzi family' });
  await expect(viewer.getByRole('img', { name: 'Todzi family' })).toBeVisible();
  await viewer.getByRole('button', { name: 'Close' }).click();
  await expect(viewer).toHaveCount(0);
});

test('chat: long messages, hold a message for options (copy, forward), and videos', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/chat/grp_demofamily');

  // A long message is sent whole (it used to be cut at 2,000 characters) and opens with "Read more".
  const tag = Date.now().toString(36);
  const long = `Start ${tag} ` + 'Akpafu news and greetings. '.repeat(150) + `End ${tag}`;
  expect(long.length).toBeGreaterThan(4000);
  await page.getByLabel('Message', { exact: true }).fill(long);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('button', { name: 'Read more' }).click();
  await expect(page.getByText(`End ${tag}`)).toBeVisible();

  // Hold the message (touch): its options open, like WhatsApp. Copy puts the whole text on the clipboard.
  const bubble = page.locator('[data-message]').filter({ hasText: `Start ${tag}` }).first();
  const box = (await bubble.boundingBox())!;
  const at = { pointerType: 'touch', isPrimary: true, clientX: box.x + 20, clientY: box.y + 20, bubbles: true };
  await bubble.dispatchEvent('pointerdown', at);
  await page.waitForTimeout(600);
  await bubble.dispatchEvent('pointerup', at);
  const menu = page.getByRole('menu', { name: 'Message options' });
  await expect(menu.getByRole('menuitem', { name: 'Reply' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Forward' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Copy' }).click();
  await expect(page.getByText('Copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(long);

  // Swipe a message to the right to reply, like WhatsApp (a real touch drag, not a menu).
  const cdp = await context.newCDPSession(page);
  const sb = (await bubble.boundingBox())!;
  // A point on the message that is on screen (this long message is taller than the screen).
  const y = Math.min(Math.max(sb.y + 30, 150), sb.y + sb.height - 20, page.viewportSize()!.height - 200);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sb.x + 40, y }] });
  for (let dx = 10; dx <= 110; dx += 10) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sb.x + 40 + dx, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByText(/^Replying to/)).toBeVisible();
  await expect(menu).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel reply' }).click();

  // Forward it (right-click works too): it arrives marked "Forwarded".
  await page.waitForTimeout(1100); // one message per second
  await bubble.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Forward' }).click();
  const dialog = page.getByRole('dialog', { name: 'Forward to' });
  await dialog.getByRole('button', { name: /Todzi family/ }).click();
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Forwarded', { exact: true }).first()).toBeVisible();
  await expect(page.locator('[data-message]').filter({ hasText: 'Forwarded' })).toHaveCount(1);

  // Reply to the long message, scroll away, then tap the quote: the chat goes back to the original.
  await page.waitForTimeout(1100);
  await bubble.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Reply' }).click();
  await page.getByLabel('Message', { exact: true }).fill(`Reply ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(`Reply ${tag}`)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('[data-message]').filter({ hasText: `Reply ${tag}` }).getByRole('button', { name: 'Go to the message this replies to' }).click();
  await expect(bubble).toBeInViewport();

  // Voice notes play at 1×, 1.5× or 2× (tap to change); the choice is kept for the next ones.
  const res = await fetch('http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents/chats/grp_demofamily/messages', {
    method: 'POST',
    headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: JSON.stringify({
      fields: {
        senderId: { stringValue: 'someone' },
        text: { stringValue: '' },
        imageUrl: { nullValue: null },
        audioUrl: { stringValue: 'http://localhost:8787/audio/someone/v1.webm' },
        audioSeconds: { integerValue: '12' },
        status: { stringValue: 'sent' },
        createdAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });
  expect(res.ok).toBe(true);
  await page.getByRole('button', { name: 'Playback speed 1×' }).click();
  await page.getByRole('button', { name: 'Playback speed 1.5×' }).click();
  await expect(page.getByRole('button', { name: 'Playback speed 2×' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Playback speed 2×' })).toBeVisible();

  // A video, sent with the camera button, plays right in the chat.
  await page.waitForTimeout(1100);
  const webm = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext('2d')!;
    const rec = new MediaRecorder(canvas.captureStream(15), { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start();
    for (let i = 0; i < 15; i++) {
      ctx.fillStyle = `hsl(${i * 24}, 70%, 45%)`;
      ctx.fillRect(0, 0, 160, 120);
      await new Promise((r) => setTimeout(r, 66));
    }
    rec.stop();
    await stopped;
    const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
    let s = '';
    buf.forEach((x) => (s += String.fromCharCode(x)));
    return btoa(s);
  });
  // The camera button offers Camera, Record video and Gallery (not just the gallery).
  await page.getByRole('button', { name: 'Send a photo or video' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a photo or video' });
  for (const name of ['Camera', 'Record video', 'Gallery']) await expect(sheet.getByRole('button', { name })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.getByLabel('Choose photo or video to send').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(webm, 'base64') });
  await expect(page.locator('video[src*="/chatvideos/"]')).toHaveCount(1, { timeout: 30_000 });
  await page.screenshot({ path: '/tmp/claude-0/chat-video.png' });
});

test('tapping the Siwu Connect banner goes back to the top', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await page.goto('/login');
  await page.getByLabel('Email').fill('kofi_mensah@example.com');
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/sports');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.evaluate(() => {
    const tall = document.createElement('div'); // a long page
    tall.style.height = '6000px';
    (document.querySelector('main') ?? document.body).append(tall);
  });
  await page.mouse.wheel(0, 4000);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(2000);
  await page.mouse.wheel(0, -300); // scrolling up a little brings the banner back
  await expect(page.getByRole('link', { name: 'Siwu Connect home' })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await page.getByRole('link', { name: 'Siwu Connect home' }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveURL(/\/sports$/);
  // At the top, the banner goes Home.
  await page.getByRole('link', { name: 'Siwu Connect home' }).click();
  await expect(page).toHaveURL(/\/$/);
});
