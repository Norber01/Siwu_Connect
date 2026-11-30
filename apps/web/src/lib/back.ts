/**
 * The phone's Back button, like in an app:
 * - an open pop-up (window, menu, comments, photo viewer…) closes first, instead of leaving the page;
 * - the ‹ arrow goes to the previous page in Siwu Connect, never out of the app.
 */
import { useEffect, useRef } from 'react';
import { type NavigateFunction } from 'react-router-dom';

/** Open pop-ups, oldest first. Back closes the newest one only. */
const stack: string[] = [];

/** While `open`, the Back button calls onClose (and nothing else happens). */
export function useBackToClose(open: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const marker = Math.random().toString(36).slice(2);
    let pushed = false;
    let closedByBack = false;
    // A moment later (React may run this twice while starting up), add a history step for the pop-up.
    const t = window.setTimeout(() => {
      window.history.pushState({ ...(window.history.state ?? {}), siwuOverlay: marker }, '');
      stack.push(marker);
      pushed = true;
    }, 0);
    const onPop = (e: PopStateEvent) => {
      if (!pushed || closedByBack) return;
      const current = (e.state as { siwuOverlay?: string } | null)?.siwuOverlay;
      // Back went below this pop-up's step: close it (only the newest pop-up per press).
      if (current !== marker && stack.indexOf(current ?? '') < stack.indexOf(marker)) {
        closedByBack = true;
        stack.splice(stack.indexOf(marker), 1);
        close.current();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', onPop);
      if (!pushed || closedByBack) return;
      const i = stack.indexOf(marker);
      if (i >= 0) stack.splice(i, 1);
      // Closed with its own button: remove the extra history step so Back works normally afterwards.
      if ((window.history.state as { siwuOverlay?: string } | null)?.siwuOverlay === marker) window.history.back();
    };
  }, [open]);
}

/** The ‹ arrow: back within the app, or to a sensible page if this is the first page opened. */
export function goBack(navigate: NavigateFunction, fallback = '/'): void {
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (idx > 0) navigate(-1);
  else navigate(fallback, { replace: true });
}

// ---------------- tabs ----------------
// Pages visited in this session, by history position, so a tab can tell where Back would go.
const visited: string[] = [];
const position = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/** Keeps track of the pages visited (call once, in the app layout). */
export function useTrackPages(pathname: string): void {
  useEffect(() => {
    visited.length = Math.min(visited.length, position() + 1);
    visited[position()] = pathname;
  }, [pathname]);
}

/** Main tabs (bottom bar / side menu): they don't pile up in history. */
export const TAB_ROOTS = ['/', '/sports', '/chat', '/explore', '/notifications', '/events', '/market', '/directory', '/towns', '/saved', '/settings'];

/**
 * Opening a tab like an app: going back to the page you came from if that's the tab (e.g. Home), switching
 * tabs without piling them up, so Back from any tab returns Home and Back from Home leaves the app.
 */
export function openTab(navigate: NavigateFunction, current: string, to: string): void {
  if (current === to) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  if (position() > 0 && visited[position() - 1] === to) {
    navigate(-1);
    return;
  }
  const onTab = TAB_ROOTS.includes(current) && current !== '/';
  navigate(to, onTab ? { replace: true } : undefined);
}
