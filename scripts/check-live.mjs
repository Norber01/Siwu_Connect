#!/usr/bin/env node
/**
 * Quick check of the LIVE site and API after a deploy (read-only; changes nothing):
 *   node scripts/check-live.mjs [siteUrl] [apiUrl]
 * (Behind an HTTPS proxy, run it with NODE_USE_ENV_PROXY=1 so Node uses the proxy.)
 * Exits with an error if anything is wrong, listing what failed.
 */
const SITE = (process.argv[2] ?? 'https://siwuconnect.com').replace(/\/$/, '');
const API = (process.argv[3] ?? 'https://api.siwuconnect.com').replace(/\/$/, '');
const results = [];
const check = async (name, fn) => {
  try {
    const detail = await fn();
    results.push({ ok: true, name, detail: detail ?? '' });
  } catch (e) {
    results.push({ ok: false, name, detail: e instanceof Error ? e.message : String(e) });
  }
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

await check('Website loads', async () => {
  const r = await fetch(`${SITE}/`);
  expect(r.ok, `status ${r.status}`);
  expect((await r.text()).includes('<div id="root">'), 'page does not contain the app');
  return `status ${r.status}`;
});
await check('Microphone and camera allowed for the site', async () => {
  const p = (await fetch(`${SITE}/chat`)).headers.get('permissions-policy') ?? '';
  expect(p.includes('microphone=(self)') && p.includes('camera=(self)'), `permissions-policy is "${p}"`);
  return p;
});
await check('Cannot be framed; no type sniffing', async () => {
  const h = (await fetch(`${SITE}/`)).headers;
  expect(h.get('x-frame-options') === 'DENY', `x-frame-options is ${h.get('x-frame-options')}`);
  expect(h.get('x-content-type-options') === 'nosniff', `x-content-type-options is ${h.get('x-content-type-options')}`);
});
await check('Pages are loaded fresh (not from the offline cache)', async () => {
  const sw = await (await fetch(`${SITE}/sw.js`)).text();
  expect(sw.includes('NetworkFirst'), 'service worker does not load pages network-first');
  expect(!/["']index\.html["']/.test(sw), 'service worker pre-caches index.html');
  const cc = (await fetch(`${SITE}/`)).headers.get('cache-control');
  expect(cc === 'no-cache', `index cache-control is ${cc}`);
});
// The certificate Google Play really signs the app with (read from Play's signed APK; the Console's
// "App signing" page shows other keys). Without it the Play app opens with a browser bar.
const PLAY_SIGNER = '66:13:99:DD:B5:10:EC:1B:20:67:CC:F0:77:7E:25:62:52:1F:71:86:F5:6F:59:3F:25:E2:E4:1F:68:A4:E3:0C';
await check('Android app opens full-screen (assetlinks.json)', async () => {
  const r = await fetch(`${SITE}/.well-known/assetlinks.json`, { redirect: 'manual' });
  expect(r.status === 200, `status ${r.status}`);
  expect((r.headers.get('content-type') ?? '').startsWith('application/json'), `content-type is ${r.headers.get('content-type')}`);
  const t = (await r.json())[0]?.target ?? {};
  expect(t.package_name === 'com.siwuconnect.app', `package is ${t.package_name}`);
  expect((t.sha256_cert_fingerprints ?? []).includes(PLAY_SIGNER), 'Play signing certificate missing');
  return `${t.sha256_cert_fingerprints.length} certificates`;
});
await check('API is healthy', async () => {
  const r = await fetch(`${API}/health`);
  expect(r.ok, `status ${r.status}`);
  expect((await r.json()).ok === true, 'health is not ok');
});
await check('API accepts requests from the website', async () => {
  const r = await fetch(`${API}/setup/status`, {
    method: 'OPTIONS',
    headers: { origin: SITE, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
  });
  expect(r.headers.get('access-control-allow-origin') === SITE, `CORS allow-origin is ${r.headers.get('access-control-allow-origin')}`);
});
await check('Internal notification address is closed to the internet', async () => {
  const r = await fetch(`${API}/internal/push/send`, { method: 'POST', headers: { 'x-push-key': 'guess' }, body: '{}' });
  expect(r.status === 404, `status ${r.status}`);
});
await check('API refuses requests without sign-in', async () => {
  const r = await fetch(`${API}/admin/approvals`);
  expect(r.status === 401, `status ${r.status}`);
});

for (const r of results) console.log(`${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
if (results.some((r) => !r.ok)) process.exit(1);
