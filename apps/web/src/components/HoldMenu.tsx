import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBackToClose } from '../lib/back';
import { fullPhotoUrl } from './PhotoViewer';
import { useDownload } from './Download';
import { Icon, type IconName } from './Icon';
import { useToast } from './Toast';

interface Option {
  label: string;
  icon: IconName;
  run: () => void;
}

/** Only our own photos and videos can be saved (with the stamp); not icons, stickers or other sites' pictures. */
const ownMedia = (url: string) => /\/(images|avatars|videos|chatvideos)\/[A-Za-z0-9]+\/[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(url.split('?')[0]!);

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    t.remove();
    return ok;
  }
}

/**
 * Like an app, not a web page: holding a photo, video or link never opens the browser's own menu ("Open in new tab",
 * "Download image", …). Photos, videos and links get the app's own menu instead; buttons get none. Text boxes keep
 * copy and paste, plain text can still be selected, and parts of the app with their own hold menu (chat messages,
 * the like button) keep theirs.
 */
export function HoldMenu() {
  const [menu, setMenu] = useState<{ title: string; options: Option[] } | null>(null);
  const download = useDownload();
  const toast = useToast();
  const navigate = useNavigate();
  const ctx = useRef({ download, toast, navigate });
  ctx.current = { download, toast, navigate };

  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || e.defaultPrevented || t.closest('input, textarea, select, [contenteditable="true"]')) return;
      // Holding pauses here (stories): no menu at all.
      if (t.closest('[data-no-hold]')) {
        e.preventDefault();
        return;
      }
      const img = t.closest('img');
      const video = t.closest('video');
      const link = t.closest('a[href]') as HTMLAnchorElement | null;
      if (!img && !video && !link && !t.closest('button, [role="button"], [role="menuitem"], [role="option"]')) return; // plain text
      e.preventDefault();
      const { download, toast, navigate } = ctx.current;
      const options: Option[] = [];
      let title = '';
      const media = (img ?? video) as HTMLImageElement | HTMLVideoElement | null;
      const src = media ? (media.dataset.full ?? (img ? img.currentSrc || img.src : (video!.currentSrc || video!.src))) : '';
      if (img && ownMedia(src)) {
        title = 'Photo';
        const full = fullPhotoUrl(src);
        options.push({ label: 'Save photo', icon: 'download', run: () => void download([{ url: full, type: 'image', fallback: full !== src ? src : undefined }]) });
      } else if (video && ownMedia(src)) {
        title = 'Video';
        options.push({ label: 'Save video', icon: 'download', run: () => void download([{ url: src, type: 'video' }]) });
      }
      if (link) {
        const url = new URL(link.href, location.href);
        const inside = url.origin === location.origin;
        // One leading slash only (no "//host" or "\\host" tricks).
        const path = url.pathname.replace(/^[/\\]+/, '/') + url.search + url.hash;
        title ||= inside ? 'Link' : url.hostname.replace(/^www\./, '');
        options.push({
          label: inside ? 'Open' : 'Open link',
          icon: inside ? 'forward' : 'globe',
          run: () => (inside ? navigate(path) : window.open(url.href, '_blank', 'noopener,noreferrer')),
        });
        options.push({
          label: 'Copy link',
          icon: 'copy',
          run: () => void copy(url.href).then((ok) => toast(ok ? 'Link copied' : 'Could not copy on this phone.', ok ? 'success' : 'error')),
        });
        if (typeof navigator.share === 'function') {
          options.push({ label: 'Share link', icon: 'share', run: () => void navigator.share({ url: url.href }).catch(() => {}) });
        }
      }
      if (options.length) {
        navigator.vibrate?.(10);
        setMenu({ title, options });
      }
    };
    document.addEventListener('contextmenu', onMenu);
    return () => document.removeEventListener('contextmenu', onMenu);
  }, []);

  return menu ? <Sheet title={menu.title} options={menu.options} onClose={() => setMenu(null)} /> : null;
}

function Sheet({ title, options, onClose }: { title: string; options: Option[]; onClose: () => void }) {
  useBackToClose(true, onClose);
  const ref = useRef<HTMLDialogElement>(null);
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
      aria-label={`${title} options`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-3xl bg-white p-0 pb-[env(safe-area-inset-bottom)] shadow-2xl backdrop:bg-black/40 sm:mx-auto sm:mb-6 sm:max-w-md sm:rounded-3xl"
    >
      <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-sand-200" />
      <p className="truncate px-5 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-gray-500">{title}</p>
      <ul className="pb-3">
        {options.map((o) => (
          <li key={o.label}>
            <button
              type="button"
              onClick={() => {
                onClose();
                o.run();
              }}
              className="flex w-full items-center gap-4 px-5 py-3.5 text-left text-[15px] font-semibold text-gray-900 hover:bg-sand-100"
            >
              <Icon name={o.icon} className="h-5 w-5 text-brand-700" />
              {o.label}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
