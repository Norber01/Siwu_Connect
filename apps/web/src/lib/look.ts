import { useEffect, useSyncExternalStore } from 'react';
import { isSuperAdmin } from '@siwu/shared';
import { useAuth } from '../auth/AuthProvider';

/**
 * The new look (founder's mockups, 2026-12-12) is a preview: only the Super Admin can switch it on, on their own
 * phone, from Settings → Appearance. Everyone else keeps the current look. Kept on the phone only.
 */
const KEY = 'siwu.look';
const EVENT = 'siwu-look';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'v2';
  } catch {
    return false;
  }
}

export function setNewLook(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, 'v2');
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: stays as it was */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** The switch itself (whether it is on for this phone). */
export function useLookSwitch(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

/** True when the new look applies: switched on, and you are the Super Admin. */
export function useNewLook(): boolean {
  const { role } = useAuth();
  return useLookSwitch() && isSuperAdmin(role);
}

/** Marks <html data-look="v2"> so styles can follow (Tailwind `v2:` variant). Used once, in the app layout. */
export function useLookAttribute() {
  const on = useNewLook();
  useEffect(() => {
    if (on) document.documentElement.dataset.look = 'v2';
    else delete document.documentElement.dataset.look;
  }, [on]);
}
