import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from './Icon';

const TRIGGER = 70; // how far to pull (after damping), in pixels
const MAX = 110;

/**
 * Pull down at the top of a page to refresh, like other apps: the page stays on screen while new posts, messages and
 * counts load in. (The browser's own pull-to-refresh, which reloads the whole page and goes blank, is switched off
 * in index.css.) Not inside a chat or the full-screen videos, nor while a window or menu is open.
 */
export function PullToRefresh({ enabled }: { enabled: boolean }) {
  const qc = useQueryClient();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let startY: number | null = null;
    let startX = 0;
    let dist = 0;
    const blocked = (target: EventTarget | null) =>
      busyRef.current ||
      !!document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]') ||
      document.body.style.overflow === 'hidden' ||
      !!(target instanceof Element && target.closest('textarea, input, select, [role="listbox"], [data-no-pull]'));
    const onStart = (e: TouchEvent) => {
      startY = window.scrollY <= 0 && e.touches.length === 1 && !blocked(e.target) ? e.touches[0]!.clientY : null;
      startX = e.touches[0]?.clientX ?? 0;
      dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const t = e.touches[0]!;
      const dy = t.clientY - startY;
      if (dist === 0 && dy > 0 && Math.abs(t.clientX - startX) > dy) {
        startY = null; // swiping sideways (e.g. the town chips): not a pull
        return;
      }
      if (window.scrollY > 0 || dy <= 0) {
        // Scrolling the page: not a pull (yet).
        if (dist) setPull(0);
        dist = 0;
        return;
      }
      dist = Math.min(MAX, dy * 0.5);
      setPull(dist);
    };
    const onEnd = () => {
      if (startY === null) return;
      startY = null;
      if (dist < TRIGGER) {
        setPull(0);
        dist = 0;
        return;
      }
      dist = 0;
      busyRef.current = true;
      setBusy(true);
      setPull(56);
      const done = () => {
        busyRef.current = false;
        setBusy(false);
        setPull(0);
      };
      // Everything on screen loads again; at most 10 seconds of spinner on a slow connection.
      void Promise.race([qc.refetchQueries({ type: 'active' }), new Promise((r) => setTimeout(r, 10_000))]).finally(done);
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [enabled, qc]);

  if (!enabled || (!pull && !busy)) return null;
  const ready = pull >= TRIGGER || busy;
  return (
    <div
      role="status"
      aria-label={busy ? 'Refreshing' : ready ? 'Release to refresh' : 'Pull to refresh'}
      className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center"
      style={{ transform: `translateY(${pull + 8}px)`, transition: busy || !pull ? 'transform 0.2s ease-out' : 'none' }}
    >
      <span className={`flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-lg ring-1 ring-sand-200 ${ready ? 'text-brand-700' : 'text-gray-400'}`}>
        <span className={busy ? 'animate-spin' : ''} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)` }}>
          <Icon name="repeat" className="h-5 w-5" />
        </span>
      </span>
    </div>
  );
}
