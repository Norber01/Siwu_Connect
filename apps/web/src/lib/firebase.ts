import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  type Firestore,
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { installTokenFallback } from './token-fallback';
export { lastTokenRoute } from './token-fallback';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

if (!config.apiKey || !config.projectId) {
  throw new Error('Firebase is not configured. Copy apps/web/.env.example and fill in your project values.');
}

export const app = initializeApp(config);
export const auth = getAuth(app);
/**
 * Posts, profiles and chats are kept on the phone (IndexedDB), so the app opens instantly with what
 * was seen last time and works on a weak connection; fresh data loads in behind it.
 * Falls back to memory only where storage is unavailable (e.g. some private browsing modes).
 */
/**
 * Compatibility mode: on some phones and networks the database's normal live connection is blocked, and the app
 * would wait forever. Then the loading screen switches this on (it is remembered on the phone) and the app uses
 * plain, slower requests that get through.
 */
export const COMPAT_KEY = 'siwu.compatConnection';
export const compatMode = (() => {
  try {
    return localStorage.getItem(COMPAT_KEY) === '1';
  } catch {
    return false;
  }
})();

function makeDb(): Firestore {
  const network = compatMode ? { experimentalForceLongPolling: true } : {};
  try {
    return initializeFirestore(app, { ...network, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    return initializeFirestore(app, { ...network, localCache: memoryLocalCache() });
  }
}
export const db = makeDb();

export const usingEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';
if (usingEmulators) {
  const host = window.location.hostname === 'localhost' ? 'localhost' : '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
}

export const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

// Sign-in renewal fallback (see token-fallback.ts).
if (!usingEmulators && API_URL && typeof window !== 'undefined') installTokenFallback(window, API_URL);
