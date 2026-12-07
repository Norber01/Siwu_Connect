import { useSyncExternalStore } from 'react';

/**
 * Chat wallpapers, like WhatsApp: each member chooses their own (the others in the chat don't see it), for one
 * chat or as the default for all chats. Kept on this phone, like the theme.
 */
export type Wallpaper = { preset: string } | { photo: string; dim: number };

export interface WallpaperPreset {
  id: string;
  label: string;
  /** CSS background. */
  css: string;
  /** Dark enough that notes on it need light text. */
  dark?: boolean;
}

export const PRESETS: WallpaperPreset[] = [
  { id: 'sky', label: 'Sky', css: 'linear-gradient(160deg, #dbeafe 0%, #e0f2fe 55%, #f0f9ff 100%)' },
  { id: 'mint', label: 'Mint', css: 'linear-gradient(160deg, #dcfce7 0%, #ccfbf1 100%)' },
  { id: 'blush', label: 'Blush', css: 'linear-gradient(160deg, #fce7f3 0%, #ffe4e6 100%)' },
  { id: 'sunset', label: 'Sunset', css: 'linear-gradient(165deg, #fde68a 0%, #fca5a5 55%, #c4b5fd 100%)' },
  { id: 'gold', label: 'Gold', css: 'linear-gradient(160deg, #fef3c7 0%, #fde68a 100%)' },
  { id: 'dots', label: 'Dots', css: 'radial-gradient(#cbd5e1 1.2px, transparent 1.2px) 0 0 / 18px 18px, #f8fafc' },
  {
    id: 'stripes',
    label: 'Stripes',
    css: 'linear-gradient(rgba(255,255,255,0.84), rgba(255,255,255,0.84)), repeating-linear-gradient(135deg, #f59e0b 0 14px, #16a34a 14px 28px, #111827 28px 42px, #dc2626 42px 56px)',
  },
  { id: 'lilac', label: 'Lilac', css: 'linear-gradient(160deg, #ede9fe 0%, #e0e7ff 100%)' },
  { id: 'night', label: 'Night', css: 'linear-gradient(160deg, #0f172a 0%, #1e3a8a 100%)', dark: true },
  { id: 'forest', label: 'Forest', css: 'linear-gradient(160deg, #064e3b 0%, #14532d 100%)', dark: true },
  { id: 'charcoal', label: 'Charcoal', css: '#1f2937', dark: true },
];

interface Saved {
  /** For every chat without its own. */
  all?: Wallpaper;
  chats: Record<string, Wallpaper>;
}

const KEY = 'siwu.wallpapers';
const listeners = new Set<() => void>();
let current: Saved = load();

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (v && typeof v === 'object' && v.chats && typeof v.chats === 'object') return v;
  } catch {
    /* nothing saved, or unreadable */
  }
  return { chats: {} };
}

function save(next: Saved) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: kept until the app is closed */
  }
  listeners.forEach((l) => l());
}

/** Choose a wallpaper (null = back to the plain background) for one chat, or for all chats. */
export function setWallpaper(chatId: string | null, w: Wallpaper | null) {
  const chats = { ...current.chats };
  if (chatId) {
    if (w) chats[chatId] = w;
    else delete chats[chatId];
    save({ ...current, chats });
  } else {
    save({ ...current, all: w ?? undefined });
  }
}

/** This chat's own wallpaper, if it has one. */
export function chatHasOwn(chatId: string): boolean {
  return !!current.chats[chatId];
}

/** The wallpaper shown in a chat: its own, else the one for all chats, else none. */
export function useWallpaper(chatId: string): { wallpaper: Wallpaper | null; own: boolean } {
  const saved = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
  const own = saved.chats[chatId];
  return { wallpaper: own ?? saved.all ?? null, own: !!own };
}

/** CSS for a wallpaper, and whether it is dark (notes on it then use light text). */
export function wallpaperStyle(w: Wallpaper | null): { style: React.CSSProperties; dark: boolean } | null {
  if (!w) return null;
  if ('photo' in w) {
    // Dimmed photo: a dark layer on top so the messages stay easy to read.
    const a = Math.min(0.7, Math.max(0, w.dim));
    return {
      style: {
        background: `linear-gradient(rgba(0,0,0,${a}), rgba(0,0,0,${a})), url("${w.photo.replace(/"/g, '%22')}") center / cover no-repeat`,
      },
      dark: a >= 0.3,
    };
  }
  const p = PRESETS.find((x) => x.id === w.preset);
  return p ? { style: { background: p.css }, dark: !!p.dark } : null;
}
