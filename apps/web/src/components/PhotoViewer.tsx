/**
 * Tap a profile or group photo to see it full-screen (like WhatsApp). Profile photos have a large copy
 * ("…-full.webp", saved since December 2026); older ones open at the size they were saved.
 * A real modal window, so it also opens on top of other windows (e.g. Group info).
 */
import { useEffect, useRef, useState } from 'react';
import { useBackToClose } from '../lib/back';
import { Icon } from './Icon';

/** The large copy of a profile photo (the small one is used if there is none). */
export const fullPhotoUrl = (url: string) => (url.includes('/avatars/') ? url.replace(/(-full)?\.(webp|jpg)$/, '-full.$2') : url);

export function PhotoViewer({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const [src, setSrc] = useState(fullPhotoUrl(url));
  const ref = useRef<HTMLDialogElement>(null);
  useBackToClose(true, onClose);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none bg-black p-0 text-white backdrop:bg-black open:flex open:flex-col"
    >
      <div className="flex items-center gap-2 px-2 pb-2 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-white/10">
          <Icon name="back" />
        </button>
        <span className="truncate font-semibold">{title}</span>
      </div>
      <div className="flex flex-1 items-center justify-center" onClick={onClose}>
        <img
          src={src}
          alt={title}
          onError={() => src !== url && setSrc(url)}
          onClick={(e) => e.stopPropagation()}
          className="max-h-full w-full max-w-xl object-contain"
        />
      </div>
    </dialog>
  );
}
