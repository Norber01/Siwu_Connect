/**
 * New look (on for everyone since 2026-12-12): round stories, new videos screen, new chats screens.
 * Also saves screenshots of the new screens for the founder (test-results/newlook-*.png).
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

/** A drawn Akpafu scene, standing in for a member's photo. */
const HILLS = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb871"/><stop offset=".6" stop-color="#f7d39a"/><stop offset="1" stop-color="#9fd0a8"/></linearGradient></defs><rect width="400" height="300" fill="url(#s)"/><circle cx="300" cy="90" r="30" fill="#fff2c2"/><path d="M0 170 Q80 110 170 150 T400 135 V300 H0Z" fill="#5fae6f"/><path d="M0 210 Q120 165 230 200 T400 190 V300 H0Z" fill="#2f8a4a"/><path d="M0 250 Q140 222 260 245 T400 240 V300 H0Z" fill="#1c6635"/><g fill="#fff"><rect x="70" y="205" width="34" height="20"/><rect x="250" y="208" width="36" height="20"/></g><g fill="#b45309"><path d="M66 205 87 191 108 205Z"/><path d="M246 208 268 194 290 208Z"/></g><g fill="#14532d"><circle cx="40" cy="205" r="16"/><circle cx="200" cy="203" r="18"/><circle cx="340" cy="200" r="20"/></g></svg>`,
)}`;

async function seedPosts() {
  const uid = async (username: string) => {
    const r = await fetch('http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents:runQuery', {
      method: 'POST',
      headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'username' }, op: 'EQUAL', value: { stringValue: username } } }, limit: 1 } }),
    });
    const [row] = (await r.json()) as { document?: { name: string } }[];
    return row!.document!.name.split('/').pop()!;
  };
  const author = await uid('akpafu_today');
  const me = await uid('demo_admin');
  const now = Date.now();
  const post = (id: string, text: string, media: Record<string, unknown>, minsAgo: number) => ({
    update: {
      name: `projects/demo-siwu/databases/(default)/documents/posts/${id}`,
      fields: {
        authorId: { stringValue: author },
        townId: { stringValue: 'odomi' },
        text: { stringValue: text },
        visibility: { stringValue: 'akpafu' },
        status: { stringValue: 'published' },
        pinned: { booleanValue: false },
        reactionCount: { integerValue: '12' },
        commentCount: { integerValue: '3' },
        reactions: { mapValue: { fields: {} } },
        media: { arrayValue: { values: [{ mapValue: { fields: media } }] } },
        createdAt: { timestampValue: new Date(now - minsAgo * 60_000).toISOString() },
      },
    },
  });
  const r = await fetch('http://127.0.0.1:8080/v1/projects/demo-siwu/databases/(default)/documents:commit', {
    method: 'POST',
    headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: JSON.stringify({
      writes: [
        post('look1', 'Evening view over the hills from Odomi. Home is always beautiful 🌄', { type: { stringValue: 'image' }, url: { stringValue: HILLS }, width: { integerValue: '400' }, height: { integerValue: '300' } }, 1),
        ...(
          [
            ['st1', author, 'image'],
            ['st2', me, 'text'],
          ] as const
        ).map(([id, who, type]) => ({
          update: {
            name: `projects/demo-siwu/databases/(default)/documents/stories/${id}`,
            fields: {
              authorId: { stringValue: who },
              type: { stringValue: type },
              ...(type === 'image' ? { url: { stringValue: HILLS } } : {}),
              text: { stringValue: type === 'text' ? 'Good morning Akpafu ☀️' : '' },
              bg: { stringValue: 'gold' },
              audience: { arrayValue: { values: [{ stringValue: 'public:all' }] } },
              status: { stringValue: 'active' },
              createdAt: { timestampValue: new Date(now - 60_000).toISOString() },
              expiresAt: { timestampValue: new Date(now + 86_400_000).toISOString() },
            },
          },
        })),
        post('look2', 'Drummers leading the procession this morning 🥁 Wishing all our Akpafu people a happy festive season. My first prayer for you all is good health, the second is more blessings, and the third is that we all meet at home next Christmas. END-OF-CAPTION', { type: { stringValue: 'video' }, url: { stringValue: 'http://localhost:8787/videos/x/none.webm' }, posterUrl: { stringValue: HILLS } }, 2),
      ],
    }),
  });
  expect(r.ok).toBe(true);
}

test('new look for everyone: round stories, new videos and chat screens', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  execFileSync('node', ['scripts/demo-data.mjs'], { stdio: 'ignore' });
  await seedPosts();
  const shot = (name: string) => page.screenshot({ path: `test-results/newlook-${name}.png` });

  // Members have the new look; there is no switch any more.
  await signIn(page, 'kofi_mensah');
  await expect(page.locator('html')).toHaveAttribute('data-look', 'v2');
  await page.goto('/chat');
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  await page.goto('/settings/appearance');
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'New look (preview)' })).toHaveCount(0);
  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome/);

  await signIn(page, 'demo_admin');

  // Home: the feed keeps the current look; stories are round.
  await page.goto('/');
  const photoPost = page.getByRole('article', { name: 'Post' }).filter({ hasText: 'Evening view over the hills' });
  await expect(photoPost.getByRole('button', { name: 'Like' })).toBeVisible();
  // Round stories show the latest story (a photo here), and mine comes first with a + to add another.
  const stories = page.getByRole('region', { name: 'Stories' });
  await expect(stories.getByRole('button', { name: 'View story' })).toHaveCount(2);
  await expect(stories.getByRole('button', { name: 'View story' }).first()).toContainText('Your story');
  await expect(stories.getByRole('link', { name: 'Add to your story' })).toBeVisible();
  await expect(stories.locator(`img[src^="data:image/svg"]`)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('home');

  // Feed videos have a sound button that nothing covers (tapping it really reaches it).
  const sound = page.getByRole('button', { name: 'Turn sound on' }).first();
  await sound.scrollIntoViewIfNeeded();
  await sound.click();
  await expect(page.getByRole('button', { name: 'Turn sound off' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Turn sound off' }).first().click();
  await page.evaluate(() => window.scrollTo(0, 0));

  // Videos.
  // Long captions: two lines in the feed, a tap opens the whole caption.
  const cap = page.getByRole('button', { name: 'Show the whole caption' }).first();
  await cap.scrollIntoViewIfNeeded();
  await expect(page.getByText('Read more', { exact: true }).first()).toBeVisible();
  await cap.click();
  await expect(page.getByText(/END-OF-CAPTION/).first()).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));

  await page.goto('/videos?start=look2');
  await expect(page.getByRole('button', { name: 'Add a comment…' }).first()).toBeVisible();
  await shot('videos');
  await page.getByRole('button', { name: 'Close videos' }).click();

  // Chats: dark header, search and tabs.
  await page.goto('/chat');
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search people' })).toBeVisible();
  await shot('chats');

  // A conversation.
  await page.getByText('Odomi town chat').first().click();
  const box = page.getByPlaceholder('Message', { exact: true });
  await box.fill('Good morning everyone! Meeting moved to Saturday 🙌');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Meeting moved to Saturday').last()).toBeVisible();
  await expect(page.getByText(/^sending/)).toHaveCount(0);
  await shot('conversation');

  // Dark mode: the chat screens use the dark card colour.
  await page.evaluate(() => localStorage.setItem('siwu.theme', 'dark'));
  await page.goto('/chat');
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  await shot('chats-dark');
  await page.getByText('Odomi town chat').first().click();
  await expect(page.getByText('Meeting moved to Saturday').last()).toBeVisible();
  await shot('conversation-dark');
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Add to your story' })).toBeVisible();
  await shot('home-dark');
  await page.evaluate(() => localStorage.setItem('siwu.theme', 'light'));
});
