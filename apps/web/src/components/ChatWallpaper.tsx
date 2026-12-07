import { useRef, useState } from 'react';
import { EXTRA_LIMITS } from '@siwu/shared';
import { api } from '../lib/api';
import { friendlyError, preparePhoto } from '../lib/util';
import { PRESETS, type Wallpaper, setWallpaper, useWallpaper, wallpaperStyle } from '../lib/wallpaper';
import { useCrop } from './Cropper';
import { useToast } from './Toast';
import { Button, Modal } from './ui';

/**
 * The chat's wallpaper, behind the messages. It stays put while the messages scroll over it.
 * Put it first inside the conversation (which must be `relative`).
 */
export function ChatWallpaperLayer({ chatId }: { chatId: string }) {
  const { wallpaper } = useWallpaper(chatId);
  const w = wallpaperStyle(wallpaper);
  if (!w) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 -inset-x-4 z-0" data-testid="chat-wallpaper">
      <div className="sticky top-0 h-[100dvh] w-full" style={w.style} />
    </div>
  );
}

/** "🎨" in the chat header: opens the wallpaper chooser. */
export function WallpaperButton({ chatId }: { chatId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full p-2 text-xl leading-none hover:bg-sand-100"
        aria-label="Chat wallpaper"
        title="Chat wallpaper"
      >
        🎨
      </button>
      <WallpaperDialog chatId={chatId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function same(a: Wallpaper | null, b: Wallpaper | null): boolean {
  if (!a || !b) return a === b;
  if ('preset' in a && 'preset' in b) return a.preset === b.preset;
  return 'photo' in a && 'photo' in b && a.photo === b.photo;
}

function WallpaperDialog({ chatId, open, onClose }: { chatId: string; open: boolean; onClose: () => void }) {
  const { wallpaper, own } = useWallpaper(chatId);
  const [scope, setScope] = useState<'chat' | 'all'>('chat');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const crop = useCrop();
  const toast = useToast();
  const target = scope === 'chat' ? chatId : null;
  const choose = (w: Wallpaper | null) => {
    setWallpaper(target, w);
    // Choosing for all chats: this chat follows too (its own choice is cleared).
    if (scope === 'all') setWallpaper(chatId, null);
  };

  const pickPhoto = async (picked: File | undefined) => {
    if (input.current) input.current.value = '';
    const file = picked && (await crop(picked, { shapes: ['story', 'free'], title: 'Wallpaper photo' }));
    if (!file) return;
    setBusy(true);
    try {
      const blob = await preparePhoto(file, EXTRA_LIMITS.imageMaxPixels, EXTRA_LIMITS.imageMaxBytes);
      const { url } = await api<{ url: string }>('/uploads/image', { body: blob, contentType: blob.type });
      choose({ photo: url, dim: 0.15 });
      toast('Wallpaper set 🎨');
    } catch (e) {
      toast(e instanceof Error && !('code' in e) && !('status' in e) ? e.message : friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const photo = wallpaper && 'photo' in wallpaper ? wallpaper : null;
  return (
    <Modal open={open} onClose={onClose} title="Chat wallpaper">
      <p className="-mt-2 mb-3 text-sm text-gray-600">Only you see your wallpaper.</p>
      <div role="radiogroup" aria-label="Use it for" className="mb-3 grid grid-cols-2 gap-1 rounded-full bg-sand-100 p-1">
        {(
          [
            ['chat', 'This chat'],
            ['all', 'All chats'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={scope === id}
            onClick={() => setScope(id)}
            className={`rounded-full py-1.5 text-sm font-semibold ${scope === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <ul className="grid grid-cols-4 gap-2" aria-label="Wallpapers">
        <li>
          <button
            type="button"
            onClick={() => choose(null)}
            aria-pressed={!wallpaper}
            className={`flex aspect-[3/4] w-full items-center justify-center rounded-xl bg-white text-xs font-semibold text-gray-700 ring-1 ring-sand-200 ${!wallpaper ? 'outline outline-[3px] outline-brand-600' : ''}`}
          >
            Plain
          </button>
        </li>
        {PRESETS.map((p) => {
          const on = same(wallpaper, { preset: p.id });
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => choose({ preset: p.id })}
                aria-pressed={on}
                aria-label={p.label}
                className={`flex aspect-[3/4] w-full items-end justify-center rounded-xl pb-1 ring-1 ring-sand-200 ${on ? 'outline outline-[3px] outline-brand-600' : ''}`}
                style={{ background: p.css }}
              >
                <span className={`rounded-full px-1.5 text-[10px] font-semibold ${p.dark ? 'bg-black/30 text-white' : 'bg-white/70 text-gray-800'}`}>{p.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <input ref={input} type="file" accept="image/*" className="sr-only" aria-label="Choose a wallpaper photo" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button small variant="secondary" icon="camera" busy={busy} onClick={() => input.current?.click()}>
          Use my photo
        </Button>
        {own && scope === 'chat' && (
          <Button small variant="ghost" onClick={() => setWallpaper(chatId, null)}>
            Use my "All chats" wallpaper here
          </Button>
        )}
      </div>
      {photo && (
        <label className="mt-3 flex items-center gap-3 text-sm text-gray-700">
          <span className="shrink-0">Darken photo</span>
          <input
            type="range"
            min={0}
            max={0.7}
            step={0.05}
            value={photo.dim}
            onChange={(e) => setWallpaper(own ? chatId : null, { photo: photo.photo, dim: Number(e.target.value) })}
            className="w-full accent-brand-600"
            aria-label="Darken photo"
          />
        </label>
      )}
      <div className="mt-5 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
