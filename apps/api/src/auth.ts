import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { type Env, isEmulator } from './env';
import { googleAccessToken } from './google-auth';

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

export interface Caller {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

function callerFrom(claims: Record<string, unknown>): Caller {
  return {
    uid: claims.sub as string,
    email: typeof claims.email === 'string' ? claims.email.toLowerCase() : null,
    emailVerified: claims.email_verified === true,
  };
}

/** Verifies a Firebase Authentication ID token (signature, issuer, audience, expiry). */
export async function verifyIdToken(token: string, env: Env): Promise<Caller> {
  if (isEmulator(env)) {
    // Auth emulator tokens are unsigned; accepted only for demo-* projects.
    const claims = decodeJwt(token);
    if (claims.aud !== env.FIREBASE_PROJECT_ID || typeof claims.sub !== 'string' || !claims.sub) {
      throw new Error('invalid emulator token');
    }
    return callerFrom(claims);
  }
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
    audience: env.FIREBASE_PROJECT_ID,
    algorithms: ['RS256'],
  });
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('token has no subject');
  if (typeof payload.auth_time === 'number' && payload.auth_time > Math.floor(Date.now() / 1000) + 300) {
    throw new Error('auth_time in the future');
  }
  return callerFrom(payload);
}

/** Deletes a Firebase Authentication account (used for account deletion). */
export async function deleteAuthUser(env: Env, uid: string): Promise<void> {
  const base = env.FIREBASE_AUTH_EMULATOR_HOST
    ? `http://${env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com`
    : 'https://identitytoolkit.googleapis.com';
  const token = isEmulator(env) ? 'owner' : await googleAccessToken(env);
  const res = await fetch(`${base}/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:delete`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ localId: uid }),
  });
  if (res.ok) return;
  const text = await res.text();
  if (res.status === 404 || text.includes('USER_NOT_FOUND')) return; // already gone
  throw new Error(`Failed to delete auth user (${res.status})`);
}

// ---------------- Sign-in help (Super Admin) ----------------

export interface SignInInfo {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  /** "password", "google.com", … */
  providers: string[];
  createdAt: number | null;
  lastSignInAt: number | null;
  disabled: boolean;
}

async function authAdmin<T>(env: Env, action: string, body: unknown): Promise<T> {
  const base = env.FIREBASE_AUTH_EMULATOR_HOST
    ? `http://${env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com`
    : 'https://identitytoolkit.googleapis.com';
  const token = isEmulator(env) ? 'owner' : await googleAccessToken(env);
  const res = await fetch(`${base}/v1/projects/${env.FIREBASE_PROJECT_ID}/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new AuthAdminError(res.status, text);
  return JSON.parse(text || '{}') as T;
}

export class AuthAdminError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Firebase Auth request failed (${status}): ${body.slice(0, 200)}`);
  }
}

interface RawAuthUser {
  localId: string;
  email?: string;
  emailVerified?: boolean;
  providerUserInfo?: { providerId: string }[];
  passwordHash?: string;
  createdAt?: string;
  lastLoginAt?: string;
  lastRefreshAt?: string;
  disabled?: boolean;
}

function toInfo(u: RawAuthUser): SignInInfo {
  const providers = new Set((u.providerUserInfo ?? []).map((p) => p.providerId));
  if (u.passwordHash) providers.add('password');
  const last = Math.max(Number(u.lastLoginAt ?? 0), u.lastRefreshAt ? Date.parse(u.lastRefreshAt) || 0 : 0);
  return {
    uid: u.localId,
    email: u.email ?? null,
    emailVerified: !!u.emailVerified,
    providers: [...providers],
    createdAt: u.createdAt ? Number(u.createdAt) : null,
    lastSignInAt: last || null,
    disabled: !!u.disabled,
  };
}

/** A member's sign-in details (email, how they sign in, last sign-in), by uid or by email. Null when not found. */
export async function lookupSignIn(env: Env, by: { uid: string } | { email: string }): Promise<SignInInfo | null> {
  const body = 'uid' in by ? { localId: [by.uid] } : { email: [by.email] };
  const r = await authAdmin<{ users?: RawAuthUser[] }>(env, 'accounts:lookup', body);
  const u = r.users?.[0];
  return u ? toInfo(u) : null;
}

/**
 * Password reset for a member who forgot it. `link`: returns the one-time link (the admin sends it on WhatsApp; the
 * member chooses the new password; the admin never sees it). Otherwise Firebase emails the member the reset link.
 */
export async function passwordReset(env: Env, email: string, link: boolean): Promise<string | null> {
  const r = await authAdmin<{ oobLink?: string }>(env, 'accounts:sendOobCode', {
    requestType: 'PASSWORD_RESET',
    email,
    ...(link ? { returnOobLink: true } : {}),
  });
  return link ? (r.oobLink ?? null) : null;
}
