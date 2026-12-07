import { useEffect, useRef } from 'react';

/**
 * Swipe left or right on a main page to move to the next or previous tab of the bottom bar (like Instagram or
 * TikTok): Home ⇄ Sports ⇄ Chat ⇄ Me.
 *
 * A swipe counts only when it is clearly sideways, quick and long enough. It is ignored when it starts in a text
 * box, a video, an open dialog, anything that scrolls sideways itself (story bar, chips, photo strips) or anything
 * marked `data-no-swipe`, and near the screen edges (where Android's own Back gesture lives).
 */
export function useSwipeTabs(order: string[], current: string | null, go: (to: string, dir: 1 | -1) => void, enabled: boolean) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const latest = useRef({ order, current, go });
  latest.current = { order, current, go };

  useEffect(() => {
    if (!enabled) return;
    const EDGE = 24;
    const blocked = (target: EventTarget | null): boolean => {
      let el = target instanceof Element ? target : null;
      while (el && el !== document.body) {
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
        if (el instanceof HTMLVideoElement || (el instanceof HTMLElement && el.isContentEditable)) return true;
        if (el.hasAttribute('data-no-swipe') || el.getAttribute('aria-modal') === 'true' || el.getAttribute('role') === 'dialog') return true;
        if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 4) {
          const ox = getComputedStyle(el).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        }
        el = el.parentElement;
      }
      // Something is open on top of the page (a sheet or dialog put straight into <body>).
      return !!document.querySelector('[aria-modal="true"]');
    };
    const onStart = (e: TouchEvent) => {
      start.current = null;
      if (e.touches.length !== 1) return;
      const p = e.touches[0]!;
      if (p.clientX < EDGE || p.clientX > window.innerWidth - EDGE) return;
      if (blocked(e.target)) return;
      start.current = { x: p.clientX, y: p.clientY, t: e.timeStamp };
    };
    const onEnd = (e: TouchEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const p = e.changedTouches[0];
      if (!p) return;
      const dx = p.clientX - s.x;
      const dy = p.clientY - s.y;
      // When the finger moved (not when the busy phone got round to it), so a quick swipe on a busy page still counts.
      if (e.timeStamp - s.t > 700 || Math.abs(dx) < Math.max(70, window.innerWidth * 0.2) || Math.abs(dx) < Math.abs(dy) * 2) return;
      // Text being selected: not a swipe.
      if (window.getSelection()?.toString()) return;
      const { order: o, current: c, go: g } = latest.current;
      const i = c ? o.indexOf(c) : -1;
      if (i < 0) return;
      const dir = dx < 0 ? 1 : -1; // finger moves left → next tab
      const next = o[i + dir];
      if (next) g(next, dir);
    };
    const onCancel = () => {
      start.current = null;
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, [enabled]);
}
