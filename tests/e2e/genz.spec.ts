/**
 * Stories, polls, emoji reactions, #hashtags, @mentions, Explore, directory and dark mode
 * (sample accounts from scripts/demo-data.mjs, emulator only).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';

async function signIn(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${username}@example.com`);
  await page.getByLabel('Password').fill('demo-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('Gen Z features', async ({ page }) => {
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = `fest${Date.now().toString(36)}`;

  await signIn(page, 'ama_serwaa');

  // Poll post with a hashtag and a mention.
  await page.goto('/new?town=mempeasem');
  await page.getByLabel('Your post').fill(`Which day for the #${tag} clean-up, @kofi_mensah?`);
  await page.getByRole('button', { name: '📊 Add a poll' }).click();
  await page.getByPlaceholder('Option 1').fill('Saturday');
  await page.getByPlaceholder('Option 2').fill('Sunday');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('Your post is live.')).toBeVisible();
  const postedAt = Date.now();
  await page.getByRole('button', { name: 'Saturday' }).click();
  await expect(page.getByText('1 vote')).toBeVisible();
  await expect(page.getByRole('link', { name: `#${tag}`, exact: true })).toBeVisible();

  // Feed order: "For you" (unseen first) or "Latest" (newest first), remembered on the phone.
  await page.goto('/?town=mempeasem');
  await page.getByRole('radio', { name: 'Latest' }).click();
  await expect(page.getByRole('radio', { name: 'Latest' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('link', { name: `#${tag}`, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Latest' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'For you' }).click();
  await expect(page.getByRole('radio', { name: 'For you' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('link', { name: `#${tag}`, exact: true })).toBeVisible();

  // Emoji reaction.
  // Hold the heart to choose an emoji (like on a phone).
  const heart = page.getByRole('button', { name: 'Like', exact: true }).first();
  await heart.hover();
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.getByRole('menuitem', { name: 'React fire' }).click();
  await expect(page.getByRole('button', { name: 'Unlike' })).toBeVisible();

  // Hashtag page and Explore trending.
  await page.getByRole('link', { name: `#${tag}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: `#${tag}` })).toBeVisible();
  await page.getByRole('link', { name: 'Explore', exact: true }).click();
  await expect(page.getByRole('link', { name: new RegExp(`#${tag}`) })).toBeVisible();
  await expect(page.getByText('Town spirit this week')).toHaveCount(0); // admins only

  // People search suggests members while typing part of a name (the surname here).
  await page.getByRole('searchbox', { name: 'Search', exact: true }).fill('mens');
  await expect(page.getByRole('list', { name: 'People suggestions' }).getByText('Kofi Mensah')).toBeVisible();

  // Directory: add a job.
  await page.getByRole('link', { name: /Jobs/ }).click();
  await page.getByRole('link', { name: 'Add' }).click();
  await page.getByLabel('Title').fill(`Shop assistant ${tag}`);
  // On a phone the bottom bar steps aside while typing (it used to ride up on the keyboard over the form).
  if (test.info().project.name === 'mobile') {
    await expect(page.getByRole('navigation', { name: 'Main' })).not.toBeInViewport();
    await page.getByLabel('Title').blur();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeInViewport();
  }
  // Categories are buttons (kept by admins); "Other…" lets you type your own.
  await page.getByRole('button', { name: 'Sales & shop' }).click();
  await expect(page.getByRole('button', { name: 'Sales & shop' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Other…' }).click();
  await page.getByLabel('Your category').fill('Retail');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Sent for approval')).toBeVisible();

  // Story (text).
  await page.goto('/stories/new');
  await page.getByLabel('Story text').fill('Good morning Akpafu ☀️');
  await page.getByRole('button', { name: 'Share to your story' }).click();
  await expect(page.getByText('Your story is up for 24 hours')).toBeVisible();
  await page.getByRole('button', { name: 'View story' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Story' }).getByText('Good morning Akpafu ☀️')).toBeVisible();
  await page.getByRole('button', { name: 'Close story' }).click();

  // Predictions league: predict the score of an upcoming match; the league shows sample points.
  await page.goto('/sports?tab=fixtures');
  await expect(page.getByText('🔮 Predict the score').first()).toBeVisible();
  await page.goto('/sports/m2');
  await page.getByRole('button', { name: 'Todzi one more' }).click();
  await page.getByRole('button', { name: 'Save prediction' }).click();
  await expect(page.getByText('Prediction saved: Todzi 1 – 0 Adokor')).toBeVisible();
  await page.goto('/sports?tab=fixtures');
  await expect(page.getByText('🔮 Your prediction: 1 – 0')).toBeVisible();
  await page.goto('/sports?tab=predictions');
  await expect(page.getByText('Top predictors')).toBeVisible();
  await expect(page.getByText(/You: #1 with 3 points/)).toBeVisible();

  // Repost (posting has a short cool-down after the poll above).
  await page.waitForTimeout(Math.max(0, 21_000 - (Date.now() - postedAt)));
  // Open the post first (as testers do), repost it from its page, then go Home without reloading: the repost
  // shows the original post, not "This post is no longer available".
  await page.goto('/?town=all');
  // A post whose text links to its page (on photo/video posts the caption opens in place with "Read more").
  const firstPost = page.locator('article[aria-label="Post"]:has(a[href^="/p/"]:not([href*="#"]))').first();
  const firstLink = firstPost.locator('a[href^="/p/"]:not([href*="#"])').first();
  const firstText = ((await firstLink.innerText()).split('\n')[0] ?? '').slice(0, 30);
  await firstLink.click();
  await expect(page).toHaveURL(/\/p\//);
  await page.getByRole('button', { name: 'Repost' }).first().click();
  await page.getByRole('menuitem', { name: 'Repost' }).click();
  await expect(page.getByText('Reposted 🔁')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).first().click();
  // The repost card (marked "reposted") shows the original post's text.
  await expect(page.getByRole('article', { name: 'Post' }).filter({ hasText: 'reposted' }).filter({ hasText: firstText }).first()).toBeVisible();
  await expect(page.getByText('This post is no longer available.')).toHaveCount(0);

  // Comments slide up over the feed (TikTok-style).
  await page.getByRole('link', { name: /^Comment/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Comments' });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Add a comment').fill(`From the sheet ${tag}`);
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByText(`From the sheet ${tag}`)).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet).toHaveCount(0);

  // Save a post and find it under Saved.
  await page.goto('/?town=all');
  await page.getByRole('button', { name: 'Save post' }).first().click();
  await expect(page.getByText('Saved 🔖')).toBeVisible();
  await page.goto('/saved');
  await expect(page.getByRole('article', { name: 'Post' })).toHaveCount(1);

  // Bio + dark mode.
  // Settings is a list of sections, like WhatsApp.
  await page.goto('/settings');
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: /Profile/ }).click();
  await page.getByLabel('Bio').fill('Proud daughter of Mempeasem 💚');
  await page.getByRole('button', { name: '🔥' }).click();
  await page.getByRole('button', { name: 'Save bio' }).click();
  await expect(page.getByText('Profile updated')).toBeVisible();
  await page.goto('/settings/appearance');
  await page.getByRole('radio', { name: '🌙 Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('radio', { name: '☀️ Light' }).click();

  // Tagging in a group chat: "@" + a few letters shows the members; tapping one fills in their @username.
  await page.goto('/chat/grp_demofamily');
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('');
  await box.pressSequentially(`Meeting ${tag} @ko`);
  await page.getByRole('listbox', { name: 'Tag someone' }).getByRole('option', { name: /Kofi Mensah/ }).click();
  await expect(box).toHaveValue(`Meeting ${tag} @kofi_mensah `);
  await expect(page.getByRole('listbox', { name: 'Tag someone' })).toHaveCount(0);
  await box.pressSequentially('see you');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('[data-message]').filter({ hasText: `Meeting ${tag}` }).getByRole('link', { name: '@kofi_mensah' })).toBeVisible();
  await signOutAndCheckMention(page);
});

async function signOutAndCheckMention(page: Page) {
  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await signIn(page, 'kofi_mensah');
  await page.getByRole('link', { name: /Notifications/ }).click();
  await expect(page.getByText('mentioned you in a post')).toBeVisible();

  // Posts reach everyone, so a small "+ Add" on a post sends the poster a friend request (never on your own posts).
  await page.goto('/?town=mempeasem');
  await expect(page.getByRole('button', { name: 'Add Kofi Mensah as a friend' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Ama Serwaa as a friend' }).first().click();
  await expect(page.getByText('Friend request sent to Ama.')).toBeVisible();
  await expect(page.getByText('Requested', { exact: true }).first()).toBeVisible();

  // Pilot testers: the admin sees how many days each tester has opened the app (✅ at 14, for Google Play).
  const signOut = async () => {
    await page.goto('/settings/account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/welcome/);
  };
  await signOut();
  await signIn(page, 'demo_admin');
  await page.goto('/admin/testers');
  await page.getByLabel('Search members').fill('kofi');
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(page.getByText('@kofi_mensah is now a pilot tester 🧪')).toBeVisible();
  await expect(page.getByLabel('0 of 14 days in the app')).toBeVisible();
  await signOut();
  // In a browser: the checklist asks them to use the Google Play test app; the day is noted but not counted.
  await signIn(page, 'kofi_mensah');
  const checklist = page.getByRole('region', { name: 'Pilot tester checklist' });
  await expect(checklist).toBeVisible();
  await expect(page.getByText('the days you open it are shared with the Siwu team')).toBeVisible();
  await expect(checklist.getByRole('link', { name: 'Join the test on Google Play' })).toHaveAttribute('href', 'https://play.google.com/apps/testing/com.siwuconnect.app');
  await page.waitForTimeout(1500); // today's entry is saved
  await signOut();
  await signIn(page, 'demo_admin');
  await page.goto('/admin/testers');
  await expect(page.getByLabel('0 of 14 days in the app')).toBeVisible();
  await expect(page.getByText('+1 in browser (not counted)')).toBeVisible();
  await signOut();
  // Later the same day in the Android app (it opens the site with an android-app:// referrer): now it counts.
  await page.evaluate(() => sessionStorage.setItem('siwu.inApp', '1'));
  await signIn(page, 'kofi_mensah');
  await expect(checklist.getByText("You're using the Google Play test app")).toBeVisible();
  await page.waitForTimeout(1500);
  await signOut();
  await page.evaluate(() => sessionStorage.removeItem('siwu.inApp'));
  await signIn(page, 'demo_admin');
  await page.goto('/admin/testers');
  await expect(page.getByLabel('1 of 14 days in the app')).toBeVisible();
  await expect(page.getByText('App last: today')).toBeVisible();
  await expect(page.getByText('+1 in browser (not counted)')).toHaveCount(0);
}

test('pull down to refresh: new posts load in without reloading the page (no blank screen)', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile');
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await signIn(page, 'efua_adokor');
  await page.goto('/?town=adokor');
  await expect(page.locator('article').first()).toBeVisible();
  await page.evaluate(() => ((window as unknown as { stayed: boolean }).stayed = true)); // gone if the page reloads

  // Meanwhile, a new post (from another tab).
  const tag = `pull${Date.now().toString(36)}`;
  const other = await context.newPage();
  await other.goto('/new?town=adokor');
  await other.getByLabel('Your post').fill(`Fresh news ${tag}`);
  await other.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(other.getByText('Your post is live.')).toBeVisible();
  await other.close();
  await expect(page.getByText(`Fresh news ${tag}`)).toHaveCount(0);

  // Pull down from the top of the page and let go.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(async () => {
    const touch = (type: string, y: number) => {
      const t = new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y });
      window.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true }));
    };
    touch('touchstart', 150);
    for (let y = 160; y <= 400; y += 20) {
      touch('touchmove', y);
      await new Promise((r) => setTimeout(r, 16));
    }
    touch('touchend', 400);
  });
  await expect(page.getByText(`Fresh news ${tag}`)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
  await expect(page.getByRole('status', { name: /Refreshing|refresh/ })).toHaveCount(0);
});

test('the Super Admin messages anyone straight away and edits town pages', async ({ page }) => {
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const note = `Welcome ${Date.now().toString(36)}`;
  await signIn(page, 'demo_admin');

  // No friend request: "Message" opens the chat and the admin can write.
  await page.goto('/u/ama_serwaa');
  await page.getByRole('button', { name: 'Message', exact: true }).click();
  await expect(page).toHaveURL(/\/chat\//);
  await page.getByPlaceholder('Message', { exact: true }).fill(note);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(note)).toBeVisible();

  // Town page: picture and description.
  const about = `Odomi, the hill town ${Date.now().toString(36)}`;
  await page.goto('/towns/odomi');
  await page.getByRole('button', { name: 'Edit town' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Akpafu Odomi' });
  await dialog.getByLabel('Choose town picture').setInputFiles('apps/web/public/icon-512.png');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Akpafu Odomi picture changed.')).toBeVisible();
  await dialog.getByLabel('About the town').fill(about);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(about)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Akpafu Odomi' }).first()).toBeVisible();
  // Odomi members' profiles use the town picture as their cover; other towns keep the hills until they get one.
  await page.goto('/u/akpafu_today');
  await expect(page.getByTestId('profile-cover').getByRole('img', { name: 'Akpafu Odomi' })).toBeVisible();
  await page.goto('/u/kofi_mensah');
  await expect(page.getByTestId('profile-cover').locator('svg')).toBeVisible();

  // Ama sees the chat (with the admin label) and can reply.
  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await signIn(page, 'ama_serwaa');
  await page.goto('/chat');
  await page.getByText(note).first().click();
  await expect(page.getByText('Siwu Connect admin')).toBeVisible();
  await expect(page.getByPlaceholder('Message', { exact: true })).toBeVisible();
  // Members cannot edit town pages.
  await page.goto('/towns/odomi');
  await expect(page.getByText(about)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit town' })).toHaveCount(0);
});

test('sign-in help: the Super Admin finds a member’s email and gets a reset link for WhatsApp', async ({ page }) => {
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await signIn(page, 'demo_admin');
  await page.goto('/admin/signin');
  await page.getByLabel('Name, @username or email').fill('kofi');
  await page.getByRole('list', { name: 'Members found' }).getByRole('button').first().click();
  const card = page.getByLabel('Sign-in details');
  await expect(card.getByText('kofi_mensah@example.com')).toBeVisible();
  await expect(card.getByText('Email and password')).toBeVisible();
  await card.getByRole('button', { name: 'Get reset link' }).click();
  const box = page.getByRole('region', { name: 'Reset link' });
  await expect(box.getByText(/oobCode=/)).toBeVisible();
  await expect(box.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', /wa\.me/);
  await page.screenshot({ path: '/tmp/claude-0/-home-user-Siwu-Connect/4b624bef-d325-5d04-baaa-9fb8525accaa/scratchpad/signin-help.png', fullPage: true });
  await card.getByRole('button', { name: 'Send reset email' }).click();
  await expect(page.getByText('Reset email sent to kofi_mensah@example.com', { exact: false })).toBeVisible();
  // By email, and an unknown email.
  await page.getByLabel('Name, @username or email').fill('ama_serwaa@example.com');
  await page.getByRole('button', { name: 'Look up this email' }).click();
  await expect(card.getByText('ama_serwaa@example.com')).toBeVisible();
  await page.getByLabel('Name, @username or email').fill('nobody@example.com');
  await page.getByRole('button', { name: 'Look up this email' }).click();
  await expect(page.getByText('No account uses that email.')).toBeVisible();
  // Members don't get the tab.
  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await signIn(page, 'kofi_mensah');
  await page.goto('/admin/signin');
  await expect(page.getByLabel('Name, @username or email')).toHaveCount(0);
});

test('editing my own chat message: Edit, change the text, Send; it shows "edited"', async ({ page }) => {
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = Date.now().toString(36);
  await signIn(page, 'kofi_mensah');
  await page.goto('/chat/grp_demofamily');
  await page.getByPlaceholder('Message', { exact: true }).fill(`Meet at 5 ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const bubble = page.locator('[data-message]').filter({ hasText: `Meet at 5 ${tag}` }).first();
  await expect(bubble).toBeVisible();
  await bubble.click({ button: 'right' });
  await page.getByRole('menu', { name: 'Message options' }).getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByRole('status', { name: 'Editing message' })).toBeVisible();
  await expect(page.getByPlaceholder('Message', { exact: true })).toHaveValue(`Meet at 5 ${tag}`);
  await page.getByPlaceholder('Message', { exact: true }).fill(`Meet at 6 ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const edited = page.locator('[data-message]').filter({ hasText: `Meet at 6 ${tag}` }).first();
  await expect(edited).toBeVisible();
  await expect(page.getByText(/^edited ·/).last()).toBeVisible();
  await expect(page.getByText(`Meet at 5 ${tag}`)).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Editing message' })).toHaveCount(0);
  await expect(page.getByPlaceholder('Message', { exact: true })).toHaveValue('');
  // The chat list shows the new text.
  await page.goto('/chat');
  await expect(page.getByText(`Meet at 6 ${tag}`).first()).toBeVisible();
  // Other people's messages have no Edit.
  await signInAs(page, 'ama_serwaa');
  await page.goto('/chat/grp_demofamily');
  await page.locator('[data-message]').filter({ hasText: `Meet at 6 ${tag}` }).first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Message options' });
  await expect(menu.getByRole('menuitem', { name: 'Reply' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
});

async function signInAs(page: Page, username: string) {
  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await signIn(page, username);
}

test('town-only posts: in my own town’s and the All Akpafu feed for me; other towns’ stay hidden', async ({ page }) => {
  for (const url of ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']) {
    await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  }
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = Date.now().toString(36);
  const now = Date.now();
  const posts = [
    ['pub', 'akpafu', 'mempeasem', `Public from Mempeasem ${tag}`],
    ['memonly', 'town', 'mempeasem', `Mempeasem only ${tag}`],
    ['todonly', 'town', 'todzi', `Todzi only ${tag}`],
  ];
  const writes = posts.map(([id, visibility, townId, text], i) => ({
    update: {
      name: `projects/demo-siwu/databases/(default)/documents/posts/vis_${id}_${tag}`,
      fields: {
        authorId: { stringValue: 'someone_else' },
        townId: { stringValue: townId! },
        text: { stringValue: text! },
        visibility: { stringValue: visibility! },
        status: { stringValue: 'published' },
        pinned: { booleanValue: false },
        reactionCount: { integerValue: '0' },
        commentCount: { integerValue: '0' },
        reactions: { mapValue: { fields: {} } },
        media: { arrayValue: { values: [] } },
        createdAt: { timestampValue: new Date(now - i * 1000).toISOString() },
      },
    },
  }));
  const r = await fetch('http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents:commit', {
    method: 'POST',
    headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
  expect(r.ok).toBe(true);

  // Kofi is from Todzi.
  await signIn(page, 'kofi_mensah');
  await page.goto('/');
  await expect(page.getByText(`Public from Mempeasem ${tag}`)).toBeVisible();
  await expect(page.getByText(`Todzi only ${tag}`)).toBeVisible(); // his own town's town-only post, in All Akpafu
  await expect(page.getByText(`Mempeasem only ${tag}`)).toHaveCount(0);
  // Another town's tab: only its public posts.
  await page.goto('/?town=mempeasem');
  await expect(page.getByText(`Public from Mempeasem ${tag}`)).toBeVisible();
  await expect(page.getByText(`Mempeasem only ${tag}`)).toHaveCount(0);
  // Opening a link to it: not shown.
  await page.goto(`/p/vis_memonly_${tag}`);
  await expect(page.getByText('Only for Akpafu Mempeasem')).toBeVisible();
  await expect(page.getByText(`Mempeasem only ${tag}`)).toHaveCount(0);

  // Ama is from Mempeasem: she sees it in All Akpafu, but not Todzi's.
  await signInAs(page, 'ama_serwaa');
  await page.goto('/');
  await expect(page.getByText(`Mempeasem only ${tag}`)).toBeVisible();
  await expect(page.getByText(`Todzi only ${tag}`)).toHaveCount(0);

  // The Super Admin looks after every town: sees it on the town's tab.
  await signInAs(page, 'demo_admin');
  await page.goto('/?town=todzi');
  await expect(page.getByText(`Todzi only ${tag}`)).toBeVisible();
});

test('a chat opens at the first unread message, under "New messages"; ↓ goes to the latest', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = Date.now().toString(36);
  // Kofi is in the family chat and has read it.
  await signIn(page, 'kofi_mensah');
  await page.goto('/chat/grp_demofamily');
  await page.getByPlaceholder('Message', { exact: true }).fill(`Merry Christmas everyone ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('sending…')).toHaveCount(0);
  await page.waitForTimeout(1500);
  // Ama sends several long messages while he is away.
  await signInAs(page, 'ama_serwaa');
  await page.goto('/chat/grp_demofamily');
  const box = page.getByPlaceholder('Message', { exact: true });
  for (let i = 1; i <= 6; i++) {
    await box.fill(`Unread ${i} ${tag}\n${'Christmas plans for the family. '.repeat(6)}`);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('[data-message]').filter({ hasText: `Unread ${i} ${tag}` })).toBeVisible();
    await page.waitForTimeout(1100);
  }
  // Kofi opens the chat: it starts at the first of Ama's new messages, not at the bottom.
  await signInAs(page, 'kofi_mensah');
  await page.goto('/chat/grp_demofamily');
  const line = page.getByRole('separator', { name: 'New messages' });
  await expect(line).toBeVisible();
  await expect(line).toContainText('6 new messages');
  await expect(page.locator('[data-message]').filter({ hasText: `Unread 1 ${tag}` })).toBeInViewport();
  await expect(page.locator('[data-message]').filter({ hasText: `Unread 6 ${tag}` })).not.toBeInViewport();
  await page.getByRole('button', { name: 'Go to the latest message' }).click();
  await expect(page.locator('[data-message]').filter({ hasText: `Unread 6 ${tag}` })).toBeInViewport();
  // Opened again (all read): no line, straight to the latest.
  await page.goto('/chat');
  await page.goto('/chat/grp_demofamily');
  await expect(page.locator('[data-message]').filter({ hasText: `Unread 6 ${tag}` })).toBeInViewport();
  await expect(page.getByRole('separator', { name: 'New messages' })).toHaveCount(0);
});

test('tapping the reaction count shows who reacted, with their emoji', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await signIn(page, 'kofi_mensah');
  await page.goto('/?town=all');
  const post = page.getByRole('article', { name: 'Post' }).first();
  await post.getByRole('button', { name: 'Like' }).click();
  await expect(post.getByRole('button', { name: 'Unlike' })).toBeVisible();
  await post.getByRole('button', { name: /^See who reacted/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Reactions' });
  await expect(dialog.getByRole('link', { name: /Kofi Mensah/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/reactions.png' });
});

test('tapping a chat message’s reactions shows who reacted; your own can be removed there', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = Date.now().toString(36);
  await signIn(page, 'kofi_mensah');
  await page.goto('/chat/grp_demofamily');
  await page.getByPlaceholder('Message', { exact: true }).fill(`Happy Boxing Day ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const bubble = page.locator('[data-message]').filter({ hasText: `Happy Boxing Day ${tag}` }).first();
  await expect(page.getByText('sending…')).toHaveCount(0);
  await bubble.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'React ❤️' }).click();
  await page.getByRole('button', { name: 'See who reacted (1)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reactions' });
  await expect(dialog.getByText('You', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Tap to remove')).toBeVisible();
  await dialog.getByRole('button', { name: 'Remove your reaction ❤️' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /^See who reacted/ })).toHaveCount(0);
  // "+" opens every emoji (like Instagram); the one picked shows under the message.
  await bubble.click({ button: 'right' });
  await page.screenshot({ path: '/tmp/claude-0/react-menu.png' });
  await page.getByRole('menuitem', { name: 'More reactions' }).click();
  await page.screenshot({ path: '/tmp/claude-0/react-all.png' });
  const all = page.getByRole('dialog', { name: 'React with any emoji' });
  await all.getByRole('button', { name: 'React 💯' }).click();
  await expect(all).toBeHidden();
  await expect(page.getByRole('button', { name: 'See who reacted (1)' })).toContainText('💯');
  // In the menu it now sits where the "+" was, and tapping it takes it back.
  await bubble.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove your reaction 💯' }).click();
  await expect(page.getByRole('button', { name: /^See who reacted/ })).toHaveCount(0);
});

test('the keyboard stays open after sending a chat message', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = Date.now().toString(36);
  await signIn(page, 'kofi_mensah');
  await page.goto('/chat/grp_demofamily');
  const box = page.getByPlaceholder('Message', { exact: true });
  await box.tap();
  await box.fill(`First ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).tap();
  await expect(page.locator('[data-message]').filter({ hasText: `First ${tag}` })).toBeVisible();
  await expect(box).toBeFocused();
  // The next message can be typed straight away.
  await page.keyboard.type(`Second ${tag}`);
  await expect(box).toHaveValue(`Second ${tag}`);
});

test('a friend can write a reply to a story without it moving on', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  test.setTimeout(120_000);
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  // Make Kofi and Ama friends (straight in the emulator).
  const H = { authorization: 'Bearer owner', 'content-type': 'application/json' };
  const base = 'http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents';
  const uidOf = async (username: string) => {
    const r = await fetch(`${base}:runQuery`, { method: 'POST', headers: H, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'username' }, op: 'EQUAL', value: { stringValue: username } } }, limit: 1 } }) });
    return ((await r.json()) as { document: { name: string } }[])[0]!.document.name.split('/').pop()!;
  };
  const [kofi, ama] = [await uidOf('kofi_mensah'), await uidOf('ama_serwaa')];
  const members = [kofi, ama].sort();
  const now = { timestampValue: new Date().toISOString() };
  await fetch(`${base}/friendships/${members.join('_')}`, {
    method: 'PATCH',
    headers: H,
    body: JSON.stringify({ fields: { members: { arrayValue: { values: members.map((stringValue) => ({ stringValue })) } }, requesterId: { stringValue: ama }, status: { stringValue: 'accepted' }, createdAt: now, acceptedAt: now } }),
  });
  const tag = Date.now().toString(36);
  // Ama shares a text story.
  await signIn(page, 'ama_serwaa');
  await page.goto('/stories/new');
  await page.getByLabel('Story text').fill(`Boxing Day at home ${tag}`);
  await page.getByRole('button', { name: 'Share to your story' }).click();
  await expect(page.getByText('Your story is up for 24 hours')).toBeVisible();
  // Kofi opens it and writes a reply slowly: longer than a story shows (5 s).
  await signInAs(page, 'kofi_mensah');
  await page.goto('/');
  await page.getByRole('button', { name: 'View story' }).first().click();
  const story = page.getByRole('dialog', { name: 'Story' });
  await expect(story.getByText(`Boxing Day at home ${tag}`)).toBeVisible();
  const box = story.getByLabel('Reply to the story');
  await box.tap();
  await page.keyboard.type('Enjoy ');
  await page.waitForTimeout(3500);
  await page.keyboard.type('the day, ');
  // The keyboard closes mid-reply (the box loses focus): the half-written reply still holds the story.
  await box.evaluate((el) => (el as HTMLInputElement).blur());
  await page.waitForTimeout(6000);
  await expect(story.getByText(`Boxing Day at home ${tag}`)).toBeVisible();
  await box.tap();
  await page.keyboard.type('Ama!');
  await expect(story.getByText(`Boxing Day at home ${tag}`)).toBeVisible();
  await story.getByRole('button', { name: 'Send', exact: true }).tap();
  await expect(page.getByText('Reply sent 💬')).toBeVisible();
  await expect(story.getByText(`Boxing Day at home ${tag}`)).toBeVisible();
});

test('a post with 3 photos is shared (tester: 3 or more were refused)', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  test.setTimeout(120_000);
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const tag = Date.now().toString(36);
  await signIn(page, 'kofi_mensah');
  await page.goto('/new');
  await page.getByLabel('Your post').fill(`Christmas in Todzi ${tag} #AkpafuChristmas`);
  const png = readFileSync('apps/web/public/icon-512.png');
  await page.getByLabel('Choose photos or videos').setInputFiles([1, 2, 3].map((n) => ({ name: `photo${n}.png`, mimeType: 'image/png', buffer: png })));
  // One crop screen per photo.
  for (let n = 0; n < 3; n++) await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(3, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('Your post is live.')).toBeVisible();
  await expect(page.getByText("You're posting quickly")).toHaveCount(0);
});

test('opening one notification leaves the others unread; "Mark all as read" clears them', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  const H = { authorization: 'Bearer owner', 'content-type': 'application/json' };
  const base = 'http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents';
  const uidOf = async (username: string) => {
    const r = await fetch(`${base}:runQuery`, { method: 'POST', headers: H, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'username' }, op: 'EQUAL', value: { stringValue: username } } }, limit: 1 } }) });
    return ((await r.json()) as { document: { name: string } }[])[0]!.document.name.split('/').pop()!;
  };
  const [kofi, ama] = [await uidOf('kofi_mensah'), await uidOf('ama_serwaa')];
  // Three unread notifications for Kofi (Ama liked, commented and mentioned him).
  for (const [i, type] of ['like', 'comment', 'mention'].entries()) {
    await fetch(`${base}/users/${kofi}/notifications/t${i}_${type}`, {
      method: 'PATCH',
      headers: H,
      body: JSON.stringify({ fields: { type: { stringValue: type }, actorId: { stringValue: ama }, postId: { stringValue: 'p2' }, commentId: { nullValue: null }, read: { booleanValue: false }, createdAt: { timestampValue: new Date(Date.now() - i * 60_000).toISOString() } } }),
    });
  }
  await signIn(page, 'kofi_mensah');
  await page.goto('/notifications');
  const unread = page.getByLabel('Unread', { exact: true });
  await expect(unread).toHaveCount(3);
  // Open one, come back: only that one is read.
  await page.getByRole('link').filter({ hasText: 'Ama Serwaa' }).first().click();
  await expect(page).not.toHaveURL(/\/notifications$/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await expect(unread).toHaveCount(2);
  await page.reload();
  await expect(unread).toHaveCount(2);
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(unread).toHaveCount(0);
});
