import { useCallback } from 'react';
import { friendlyError } from '../lib/util';
import { downloadPhoto, downloadVideo } from '../lib/watermark';
import { useToast } from './Toast';

/** Downloads photos (with the Siwu Connect stamp) and videos (as they are), with messages along the way. */
export function useDownload() {
  const toast = useToast();
  return useCallback(
    async (items: { url: string; type: 'image' | 'video'; /** Tried if `url` is missing (e.g. no large copy of an older profile photo). */ fallback?: string }[]) => {
      if (!items.length) return;
      const photos = items.filter((m) => m.type === 'image').length;
      const what = items.length > 1 ? `${items.length} files` : photos ? 'photo' : 'video';
      toast(`Saving ${what}…`);
      try {
        for (const m of items) await (m.type === 'image' ? downloadPhoto(m.url, m.fallback) : downloadVideo(m.url));
        toast(`Saved to your phone's Downloads ✔`, 'success');
      } catch (e) {
        toast(friendlyError(e), 'error');
      }
    },
    [toast],
  );
}
