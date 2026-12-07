import { ApiError } from './errors';
import { API_URL, auth } from './firebase';

export { ApiError };

/** Server answers worth trying again: overloaded, briefly unavailable, or Cloudflare's own limits (shown as 5xx). */
const TRANSIENT = new Set([408, 429, 500, 502, 503, 504, 520, 522, 524]);

/**
 * Calls the Siwu Connect API (Cloudflare Worker) with the user's Firebase ID token.
 * Uploads and reads are tried again (up to 3 times) after a brief server or network hiccup: sending the same photo
 * twice is harmless, so the member doesn't see "Something went wrong" for a passing blip. Other actions are not
 * repeated, so nothing is ever done twice.
 */
export async function api<T = { ok: true }>(
  path: string,
  init: { method?: string; json?: unknown; body?: Blob; contentType?: string } = {},
): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new ApiError(401, 'Please sign in again.');
  const method = init.method ?? 'POST';
  const safe = method === 'GET' || path.startsWith('/uploads/');
  for (let attempt = 0; ; attempt++) {
    const again = safe && attempt < 2;
    const token = await user.getIdToken();
    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': init.contentType ?? 'application/json',
        },
        body: init.body ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
      });
    } catch {
      if (again) {
        await wait(attempt);
        continue;
      }
      throw new ApiError(0, 'Could not reach Siwu Connect. Check your connection and try again.');
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) return data as T;
    if (again && TRANSIENT.has(res.status)) {
      await wait(attempt);
      continue;
    }
    // The error number helps find the cause (e.g. 503 = server busy, 500 = a problem on the server).
    throw new ApiError(res.status, data.error && res.status < 500 ? data.error : `Something went wrong (error ${res.status}). Please try again.`);
  }
}

const wait = (attempt: number) => new Promise((r) => setTimeout(r, attempt === 0 ? 800 : 2500));
