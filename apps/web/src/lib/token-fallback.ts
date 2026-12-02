/**
 * Sign-in renewal fallback.
 *
 * Every hour the sign-in is renewed with Google (securetoken.googleapis.com). On some phones and networks that one
 * request fails while everything else works, and the app then sits on the loading screen (the database needs a fresh
 * sign-in). When it fails or gets no answer, the same renewal goes through the Siwu server instead (POST /auth/token,
 * which passes it to Google and stores nothing). A phone that needed this goes straight there for a week.
 * Unit-tested in token-fallback.test.ts.
 */

export const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
export const VIA_SERVER_KEY = 'siwu.tokenViaServer';
const WEEK = 7 * 86_400_000;

/** How the last sign-in renewal went: 'direct' to Google, or 'server' through the Siwu server (shown in Check connection). */
export let lastTokenRoute: 'direct' | 'server' | null = null;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

interface Win {
  fetch: typeof fetch;
  localStorage?: Pick<Storage, 'getItem' | 'setItem'>;
}

export function installTokenFallback(win: Win, apiUrl: string, timeouts = { direct: 10_000, server: 20_000 }): void {
  const direct = win.fetch.bind(win);
  const store = {
    get: () => {
      try {
        return Number(win.localStorage?.getItem(VIA_SERVER_KEY) ?? 0);
      } catch {
        return 0;
      }
    },
    set: (v: number) => {
      try {
        win.localStorage?.setItem(VIA_SERVER_KEY, String(v));
      } catch {
        // private window: it just tries Google first again next time
      }
    },
  };
  win.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(TOKEN_URL) || init?.method !== 'POST' || typeof init.body !== 'string') return direct(input, init);
    const viaServer = async () => {
      const res = await withTimeout(
        direct(`${apiUrl}/auth/token${url.slice(TOKEN_URL.length)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: init.body,
        }),
        timeouts.server,
      );
      lastTokenRoute = 'server';
      return res;
    };
    if (store.get() > Date.now()) {
      try {
        return await viaServer();
      } catch {
        // the server didn't answer either: try Google directly below
      }
    }
    try {
      const res = await withTimeout(direct(input, init), timeouts.direct);
      lastTokenRoute = 'direct';
      return res;
    } catch (e) {
      try {
        const res = await viaServer();
        store.set(Date.now() + WEEK);
        return res;
      } catch {
        throw e;
      }
    }
  };
}
