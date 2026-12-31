import { useEffect, useSyncExternalStore } from 'react';
import { isSuperAdmin } from '@siwu/shared';
import { useAuth } from '../auth/AuthProvider';

/**
 * The new look (founder's mockups, 2026-12-12): round stories, the new videos screen, and the chats list and
 * conversation with dark rounded headers. Previewed by the Super Admin, then turned on for everyone on 2026-12-12.
 * To go back to the previous look, set NEW_LOOK to false (the old screens are still in the code).
 */
export const NEW_LOOK = true;

/** True when the new look applies (for everyone). */
export function useNewLook(): boolean {
  return NEW_LOOK;
}

/** Marks <html data-look="v2"> so styles can follow (Tailwind `v2:` variant). Used once, in the app layout. */
export function useLookAttribute() {
  useEffect(() => {
    if (NEW_LOOK) document.documentElement.dataset.look = 'v2';
    else delete document.documentElement.dataset.look;
  }, []);
}

/**
 * Photo cards (founder's request, 2026-12-31): posts as big rounded photo cards with the name and the actions over
 * the photo, and a bottom bar where the page you're on is a white circle. A preview: only the Super Admin can switch
 * it on, on their own phone, from Settings → Appearance. Everyone else keeps the current look.
 */
const CARDS_KEY = 'siwu.look.cards';
const CARDS_EVENT = 'siwu-look-cards';
const readCards = () => {
  try {
    return localStorage.getItem(CARDS_KEY) === '1';
  } catch {
    return false;
  }
};
export function setCardsLook(on: boolean) {
  try {
    if (on) localStorage.setItem(CARDS_KEY, '1');
    else localStorage.removeItem(CARDS_KEY);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(CARDS_EVENT));
}
const subscribeCards = (cb: () => void) => {
  window.addEventListener(CARDS_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(CARDS_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
};
/** The switch itself (whether it is on for this phone). */
export function useCardsSwitch(): boolean {
  return useSyncExternalStore(subscribeCards, readCards, () => false);
}
/**
 * On for everyone since 2026-12-31 (founder's go-ahead). To go back to the previous look, set this to false: the
 * Super Admin switch in Settings → Appearance then works again as a preview.
 */
export const CARDS_FOR_EVERYONE = true;

/** True when the photo-cards look applies: on for everyone, or (when that's off) switched on by the Super Admin. */
export function useCardsLook(): boolean {
  const { role } = useAuth();
  const on = useCardsSwitch();
  return CARDS_FOR_EVERYONE || (on && isSuperAdmin(role));
}

/**
 * Classic posts (founder's mockups "real formats", 2026-12-31): a preview only the Super Admin can switch on, on their
 * own phone. Plain full-width posts (name, then caption, then the photo or video edge to edge in its own shape, then
 * the icons), the white header and bottom bar. Everyone else keeps the photo cards.
 */
const CLASSIC_KEY = 'siwu.look.classic';
const readClassic = () => {
  try {
    return localStorage.getItem(CLASSIC_KEY) === '1';
  } catch {
    return false;
  }
};
export function setClassicLook(on: boolean) {
  try {
    if (on) localStorage.setItem(CLASSIC_KEY, '1');
    else localStorage.removeItem(CLASSIC_KEY);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(CARDS_EVENT));
}
export function useClassicSwitch(): boolean {
  return useSyncExternalStore(subscribeCards, readClassic, () => false);
}
/** True when the Super Admin has the classic preview on (this phone only). */
export function useClassicLook(): boolean {
  const { role } = useAuth();
  return useClassicSwitch() && isSuperAdmin(role);
}
