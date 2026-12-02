import { describe, expect, it } from 'vitest';
import { TOKEN_URL, VIA_SERVER_KEY, installTokenFallback } from './token-fallback';

const renewal = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=r1' };

function setup(directWorks: 'ok' | 'error' | 'hang') {
  const calls: string[] = [];
  const store = new Map<string, string>();
  const win = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(TOKEN_URL)) {
        if (directWorks === 'error') throw new TypeError('Failed to fetch');
        if (directWorks === 'hang') return new Promise<Response>(() => {});
        return new Response('direct');
      }
      if (url.startsWith('https://api.example/auth/token')) return new Response(`server:${init?.body}`);
      return new Response('other');
    }) as typeof fetch,
  };
  installTokenFallback(win, 'https://api.example', { direct: 50, server: 1000 });
  return { win, calls, store };
}

describe('sign-in renewal fallback', () => {
  it('uses Google directly when that works', async () => {
    const { win, calls, store } = setup('ok');
    expect(await (await win.fetch(`${TOKEN_URL}?key=k`, renewal)).text()).toBe('direct');
    expect(calls).toEqual([`${TOKEN_URL}?key=k`]);
    expect(store.size).toBe(0);
  });

  it('goes through the Siwu server when the direct way fails, and remembers it', async () => {
    const { win, calls, store } = setup('error');
    expect(await (await win.fetch(`${TOKEN_URL}?key=k`, renewal)).text()).toBe('server:grant_type=refresh_token&refresh_token=r1');
    expect(calls).toEqual([`${TOKEN_URL}?key=k`, 'https://api.example/auth/token?key=k']);
    expect(Number(store.get(VIA_SERVER_KEY))).toBeGreaterThan(Date.now());
    // Next time: straight to the server.
    calls.length = 0;
    await win.fetch(`${TOKEN_URL}?key=k`, renewal);
    expect(calls).toEqual(['https://api.example/auth/token?key=k']);
  });

  it('also when Google never answers', async () => {
    const { win } = setup('hang');
    expect(await (await win.fetch(`${TOKEN_URL}?key=k`, renewal)).text()).toMatch(/^server:/);
  });

  it('leaves every other request alone', async () => {
    const { win, calls } = setup('error');
    expect(await (await win.fetch('https://firestore.googleapis.com/x')).text()).toBe('other');
    expect(calls).toEqual(['https://firestore.googleapis.com/x']);
  });
});
