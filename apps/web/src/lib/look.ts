import { useEffect } from 'react';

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
