/**
 * "Check connection" on the slow-loading screen: finds out why the app can't load on this phone
 * (no internet, the phone's clock is wrong, Google's services are blocked on this network, …)
 * and says what to do. The result can be screenshotted for support.
 */
import { useState } from 'react';
import { useAuth, lastLoadError } from '../auth/AuthProvider';
import { doc, getDocFromServer } from 'firebase/firestore';
import { API_URL, auth, compatMode, db, lastTokenRoute, usingEmulators } from '../lib/firebase';
import { Button } from './ui';

type Result = { label: string; ok: boolean; note?: string };

/** Reachable at all? (An opaque answer is fine; only a network failure throws.) */
async function reachable(url: string): Promise<boolean> {
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return true;
  } catch {
    return false;
  }
}

async function runChecks(signedIn: boolean | undefined, uid: string | null): Promise<Result[]> {
  const out: Result[] = [];
  out.push({ label: 'Internet', ok: navigator.onLine, note: navigator.onLine ? undefined : 'This phone is offline.' });

  let serverTime: number | null = null;
  try {
    const r = await fetch(`${API_URL}/health`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    serverTime = ((await r.json()) as { time?: number }).time ?? null;
    out.push({ label: 'Siwu Connect server', ok: r.ok });
  } catch {
    out.push({ label: 'Siwu Connect server', ok: false, note: 'Could not reach it.' });
  }

  if (serverTime) {
    const off = Math.round((Date.now() - serverTime) / 60_000);
    out.push({
      label: "Phone's date and time",
      ok: Math.abs(off) < 5,
      note: Math.abs(off) < 5 ? undefined : `About ${Math.abs(off)} minutes ${off > 0 ? 'ahead' : 'behind'}. Set the date and time to automatic in the phone's settings.`,
    });
  }

  const [authOk, dbOk, tokenHostOk] = await Promise.all([
    reachable('https://identitytoolkit.googleapis.com/'),
    reachable('https://firestore.googleapis.com/'),
    reachable('https://securetoken.googleapis.com/'),
  ]);
  out.push({ label: 'Google sign-in service', ok: authOk, note: authOk ? undefined : 'Blocked on this network or by a VPN / private DNS / ad blocker.' });
  out.push({ label: 'Google database service', ok: dbOk, note: dbOk ? undefined : 'Blocked on this network or by a VPN / private DNS / ad blocker.' });
  out.push({ label: 'Google sign-in renewal service', ok: tokenHostOk, note: tokenHostOk ? undefined : 'Blocked on this network or by a VPN / private DNS / ad blocker.' });

  out.push({
    label: 'Signed in',
    ok: signedIn === true,
    note: signedIn === undefined ? 'Still checking the sign-in.' : signedIn ? undefined : 'Not signed in.',
  });
  let token: string | null = null;
  if (uid && auth.currentUser) {
    // The app needs a fresh sign-in pass (renewed every hour) to read the database.
    try {
      token = await Promise.race([
        auth.currentUser.getIdToken(true),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out after 15 seconds')), 15_000)),
      ]);
      out.push({ label: 'Renewing your sign-in', ok: true, note: lastTokenRoute === 'server' ? 'Through the Siwu server (this network blocks the direct way).' : undefined });
    } catch (e) {
      out.push({ label: 'Renewing your sign-in', ok: false, note: `Error: ${(e as { code?: string }).code ?? ''} ${(e as Error).message}`.trim() });
    }
  }
  if (uid && token && !usingEmulators) {
    // The same read, as a plain web request (not the app's live database connection).
    try {
      const project = import.meta.env.VITE_FIREBASE_PROJECT_ID as string;
      const r = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/users/${uid}?mask.fieldPaths=username`, {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      out.push({ label: 'Reading your account (direct)', ok: r.ok, note: r.ok ? undefined : `Error: HTTP ${r.status}` });
    } catch (e) {
      out.push({ label: 'Reading your account (direct)', ok: false, note: `Error: ${(e as Error).message}` });
    }
  }
  if (uid) {
    // The real test: read this account's profile straight from the database (not the phone's copy).
    try {
      const snap = await Promise.race([
        getDocFromServer(doc(db, 'users', uid)),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out after 15 seconds')), 15_000)),
      ]);
      out.push({ label: 'Reading your account', ok: snap.exists(), note: snap.exists() ? undefined : 'Your profile was not found.' });
    } catch (e) {
      const code = (e as { code?: string }).code;
      out.push({ label: 'Reading your account', ok: false, note: `Error: ${code ? `${code} · ` : ''}${(e as Error).message}`.slice(0, 300) });
    }
  }
  if (lastLoadError) out.push({ label: 'Loading your profile', ok: false, note: `Error: ${lastLoadError}` });
  return out;
}

export function ConnectionCheck() {
  const { user } = useAuth();
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setResults(await runChecks(user === undefined ? undefined : !!user, user?.uid ?? null));
    setBusy(false);
  };
  return (
    <div className="space-y-2">
      <Button small variant="secondary" busy={busy} onClick={() => void run()}>
        Check connection
      </Button>
      {results && (
        <ul aria-label="Connection check" className="space-y-1.5 rounded-xl bg-white p-3 text-left text-sm shadow-sm">
          {results.map((r) => (
            <li key={r.label}>
              <span aria-hidden="true">{r.ok ? '✅' : '❌'}</span> <span className="font-semibold text-gray-900">{r.label}</span>
              {r.note && <span className="block pl-6 text-xs text-gray-600">{r.note}</span>}
            </li>
          ))}
          <li className="pt-1 text-[11px] text-gray-500">{compatMode ? 'Compatibility mode · ' : ''}{navigator.userAgent.match(/Chrome\/[\d]+/)?.[0] ?? ''} · {new Date().toLocaleString()} · send a screenshot of this to support</li>
        </ul>
      )}
    </div>
  );
}
