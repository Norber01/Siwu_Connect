import { Link, useNavigate } from 'react-router-dom';
import { useBackToClose } from '../lib/back';
import { useCrop } from './Cropper';
import { autoplayOn } from '../lib/autoplay';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { EXTRA_LIMITS } from '@siwu/shared';
import { compressVideo } from '../lib/compress-video';
import { ApiError } from '../lib/errors';
import { API_URL, auth } from '../lib/firebase';
import type { MediaItem } from '../lib/ops';
import { friendlyError, preparePhoto } from '../lib/util';
import { Icon } from './Icon';
import { useDownload } from './Download';

// ---------------- uploading ----------------

/** Uploads with a progress callback (fetch cannot report upload progress). */
export function uploadWithProgress(path: string, blob: Blob, onProgress: (fraction: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    void (async () => {
      const user = auth.currentUser;
      if (!user) return reject(new ApiError(401, 'Please sign in again.'));
      const token = await user.getIdToken();
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_URL}${path}`);
      xhr.setRequestHeader('authorization', `Bearer ${token}`);
      xhr.setRequestHeader('content-type', blob.type);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onerror = () => reject(new ApiError(0, 'Upload failed. Check your connection and try again.'));
      xhr.onload = () => {
        let body: { url?: string; error?: string } = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 200 && xhr.status < 300 && body.url) resolve(body.url);
        else reject(new ApiError(xhr.status, body.error ?? `Upload failed. Please try again. (server ${xhr.status})`));
      };
      xhr.send(blob);
    })();
  });
}

const VIDEO_TYPES: Record<string, string> = {
  'video/mp4': 'video/mp4',
  'video/quicktime': 'video/quicktime',
  'video/webm': 'video/webm',
};

/** Reads a video's length and grabs a preview frame (shown before the video is played, saving data). */
export function inspectVideo(file: File): Promise<{
  duration: number;
  poster: Blob | null;
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    v.src = url;
    let duration = 0;
    let finished = false;
    const done = (poster: Blob | null) => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(url);
      resolve({
        duration,
        poster,
        width: v.videoWidth || 0,
        height: v.videoHeight || 0,
      });
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This video could not be read. Try an MP4 video.'));
    };
    v.onloadedmetadata = () => {
      duration = v.duration;
      v.currentTime = Math.min(1, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      try {
        const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(v.videoWidth * scale));
        c.height = Math.max(1, Math.round(v.videoHeight * scale));
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => done(b), 'image/webp', 0.75);
      } catch {
        done(null);
      }
    };
    setTimeout(() => done(null), 8000); // some phones never fire "seeked" for metadata-only loads
  });
}

async function imageSize(blob: Blob): Promise<{ width: number; height: number } | Record<string, never>> {
  try {
    const bmp = await createImageBitmap(blob);
    const r = { width: bmp.width, height: bmp.height };
    bmp.close();
    return r;
  } catch {
    return {};
  }
}

interface Pending {
  id: string;
  type: 'image' | 'video';
  preview: string;
  progress: number;
  error: string | null;
  stage?: string | null;
}

/** Photo/video picker for posts: up to 4 items, uploaded as soon as they are chosen. */
export function MediaPicker({
  value,
  onChange,
  onBusyChange,
}: {
  value: MediaItem[];
  onChange: (m: MediaItem[]) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const cameraPhoto = useRef<HTMLInputElement>(null);
  const cameraVideo = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const room = EXTRA_LIMITS.mediaPerPost - value.length - pending.filter((p) => !p.error).length;

  useEffect(() => onBusyChange?.(pending.some((p) => !p.error)), [pending, onBusyChange]);

  const update = (id: string, patch: Partial<Pending>) => setPending((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const addFile = async (file: File) => {
    const id = Math.random().toString(36).slice(2);
    const isVideo = file.type.startsWith('video/');
    const preview = URL.createObjectURL(file);
    setPending((ps) => [
      ...ps,
      {
        id,
        type: isVideo ? 'video' : 'image',
        preview,
        progress: 0,
        error: null,
      },
    ]);
    try {
      let item: MediaItem;
      if (isVideo) {
        const type = VIDEO_TYPES[file.type];
        if (!type) throw new Error('Use an MP4, MOV or WebM video.');
        if (file.size > EXTRA_LIMITS.videoMaxBytes) throw new Error('Videos can be at most 50 MB. Try a shorter clip.');
        const info = await inspectVideo(file);
        if (Number.isFinite(info.duration) && info.duration > EXTRA_LIMITS.videoMaxSeconds + 1)
          throw new Error('Videos can be at most 3 minutes long.');
        let posterUrl: string | null = null;
        if (info.poster) {
          const poster = await preparePhoto(
            new File([info.poster], 'poster.webp', { type: info.poster.type }),
            720,
            EXTRA_LIMITS.imageMaxBytes,
          ).catch(() => null);
          if (poster) posterUrl = await uploadWithProgress('/uploads/image', poster, () => {}).catch(() => null);
        }
        // Only big videos (over 20 MB or 4K) are made smaller first; others go up as they are, in full quality.
        const big = file.size > 20 * 1024 * 1024;
        if (big) update(id, { stage: 'Preparing video…' });
        const small = await compressVideo(file, info, (f) => update(id, { progress: f * 0.4 }));
        update(id, { stage: null });
        const base = small.blob === file ? 0 : 0.4;
        // While the video uploads, the phone makes a light 360p copy for people on slow data (videos over 8 MB only).
        const lightJob =
          file.size > 8 * 1024 * 1024
            ? compressVideo(file, info, () => {}, { maxSide: 640, light: true })
                .then((light) =>
                  light.blob !== file ? uploadWithProgress('/uploads/video', new Blob([light.blob], { type: light.type }), () => {}) : null,
                )
                .catch(() => null)
            : Promise.resolve(null);
        const url = await uploadWithProgress(
          '/uploads/video',
          new Blob([small.blob], {
            type: small.blob === file ? type : small.type,
          }),
          (f) => update(id, { progress: base + f * (1 - base) * 0.95 }),
        );
        update(id, { stage: 'Finishing…' });
        const lowUrl = await lightJob;
        update(id, { stage: null, progress: 1 });
        item = {
          type: 'video',
          url,
          posterUrl,
          ...(small.width && small.height ? { width: small.width, height: small.height } : {}),
          ...(lowUrl ? { lowUrl } : {}),
        };
      } else {
        const blob = await preparePhoto(file, EXTRA_LIMITS.imageMaxPixels, EXTRA_LIMITS.imageMaxBytes);
        const dims = await imageSize(blob);
        const url = await uploadWithProgress('/uploads/image', blob, (f) => update(id, { progress: f * 0.85 }));
        // A small preview for the feed (about 70 KB); the full photo opens on tap.
        let thumbUrl: string | null = null;
        if (blob.size > 90 * 1024) {
          const small = await preparePhoto(file, 720, 90 * 1024).catch(() => null);
          if (small && small.size < blob.size) thumbUrl = await uploadWithProgress('/uploads/image', small, () => {}).catch(() => null);
        }
        item = { type: 'image', url, posterUrl: null, ...dims, ...(thumbUrl ? { thumbUrl } : {}) };
      }
      onChange([...latest.current, item]);
      setPending((ps) => ps.filter((p) => p.id !== id));
      URL.revokeObjectURL(preview);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : e instanceof Error && !('code' in e) ? e.message : friendlyError(e);
      update(id, { error: message });
    }
  };

  const crop = useCrop();
  const pick = async (files: FileList | null) => {
    setError(null);
    if (!files?.length) return;
    const list = [...files];
    for (const el of [input.current, cameraPhoto.current, cameraVideo.current]) if (el) el.value = '';
    if (list.length > room) setError(`You can add ${EXTRA_LIMITS.mediaPerPost} photos or videos per post.`);
    // Each photo can be cropped first (videos go straight up).
    for (const f of list.slice(0, Math.max(0, room))) {
      const file = await crop(f, { shapes: ['free', 'square', 'portrait', 'wide'] });
      if (file) void addFile(file);
    }
  };

  return (
    <div>
      <span className="mb-2 block text-sm font-medium text-gray-800">Photos and videos (optional)</span>
      <ul className="grid grid-cols-4 gap-2">
        {value.map((m, i) => (
          <li key={m.url} className="relative aspect-square overflow-hidden rounded-xl bg-sand-200">
            {m.type === 'image' ? (
              <img src={m.url} alt="" className="h-full w-full object-cover" />
            ) : (
              <>
                {m.posterUrl ? (
                  <img src={m.posterUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="h-full w-full bg-gray-800" />
                )}
                <span className="absolute inset-0 flex items-center justify-center text-2xl text-white">▶</span>
              </>
            )}
            <button
              type="button"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"
              aria-label="Remove"
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {pending.map((p) => (
          <li key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-sand-200">
            {p.type === 'image' ? (
              <img src={p.preview} alt="" className="h-full w-full object-cover opacity-60" />
            ) : (
              <video src={p.preview} muted playsInline className="h-full w-full object-cover opacity-60" />
            )}
            {p.error ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-red-700/85 p-1 text-center text-[10px] font-semibold leading-tight text-white">
                {p.error}
                <button type="button" className="underline" onClick={() => setPending((ps) => ps.filter((x) => x.id !== p.id))}>
                  Remove
                </button>
              </div>
            ) : (
              <>
                {p.stage && (
                  <span className="absolute inset-x-1 top-1 rounded bg-black/60 px-1 text-center text-[10px] font-semibold text-white">
                    {p.stage}
                  </span>
                )}
                <div
                  className="absolute inset-x-1 bottom-1 h-1.5 overflow-hidden rounded-full bg-white/70"
                  role="progressbar"
                  aria-valuenow={Math.round(p.progress * 100)}
                >
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${Math.max(5, p.progress * 100)}%` }} />
                </div>
              </>
            )}
          </li>
        ))}
        {room > 0 && (
          <>
            {/* Phones only offer the camera for single pictures, so the camera has its own buttons. */}
            <li>
              <button type="button" onClick={() => cameraPhoto.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-brand-200 bg-brand-50 text-xs font-semibold text-brand-800 hover:border-brand-400">
                <Icon name="camera" className="h-6 w-6" />
                Camera
              </button>
            </li>
            <li>
              <button type="button" onClick={() => cameraVideo.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-brand-200 bg-brand-50 text-xs font-semibold text-brand-800 hover:border-brand-400">
                <Icon name="play" className="h-6 w-6" />
                Record video
              </button>
            </li>
            <li>
              <button type="button" onClick={() => input.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-brand-200 bg-brand-50 text-xs font-semibold text-brand-800 hover:border-brand-400">
                <Icon name="grid" className="h-6 w-6" />
                Gallery
              </button>
            </li>
          </>
        )}
      </ul>
      <input
        ref={cameraPhoto}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label="Take a photo"
        onChange={(e) => void pick(e.target.files)}
      />
      <input
        ref={cameraVideo}
        type="file"
        accept="video/*"
        capture="environment"
        className="sr-only"
        aria-label="Record a video"
        onChange={(e) => void pick(e.target.files)}
      />
      <input
        ref={input}
        type="file"
        accept="image/*,video/mp4,video/quicktime,video/webm"
        multiple
        className="sr-only"
        aria-label="Choose photos or videos"
        onChange={(e) => void pick(e.target.files)}
      />
      <p className="mt-1 text-xs text-gray-600">Up to 4 photos or videos (videos up to 3 minutes).</p>
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

// ---------------- viewing ----------------

/** Shape of the box for one item: known size, else a sensible default, so nothing jumps while loading. */
function ratio(m: MediaItem): string {
  if (m.width && m.height) return `${m.width} / ${Math.min(m.height, m.width * 1.25)}`;
  return m.type === 'video' ? '9 / 16' : '4 / 3';
}

let playing: HTMLVideoElement | null = null;

/** True on 2G/3G or when the phone's data saver is on. */
export function slowConnection(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (!!c.saveData || ['slow-2g', '2g', '3g'].includes(c.effectiveType ?? ''));
}
/** Videos we paused ourselves (scrolled away, or another video started). */
const autoPaused = new WeakSet<HTMLVideoElement>();

/**
 * A feed video: space is reserved before it loads, the preview frame shows at once, it plays
 * (muted) when mostly on screen and stops when you scroll past. Only one plays at a time.
 */
export function FeedVideo({
  m,
  single,
  bare = false,
  aspect,
  card = false,
  classicTo,
}: {
  m: MediaItem;
  single: boolean;
  bare?: boolean;
  aspect?: string;
  card?: boolean;
  /** Classic preview: a tap opens the video full screen here; the length shows top left, sound bottom right. */
  classicTo?: string;
}) {
  const navigate = useNavigate();
  const [length, setLength] = useState<number | null>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const muted = !useFeedSound();
  const [paused, setPaused] = useState(true);
  // Set when the person pauses it themselves: then we don't start it again on scroll.
  const userPaused = useRef(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    // Smoothness: a video starts only once it has stayed on screen for a moment (not while you're swiping past).
    let wait = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        clearTimeout(wait);
        if (e.intersectionRatio < 0.5) {
          if (!v.paused) {
            autoPaused.add(v);
            v.pause();
          }
          return;
        }
        // Plays muted when on screen, unless switched off in Settings or the person paused it. On slow data the light
        // 360p copy is used.
        if (e.intersectionRatio >= 0.8)
          wait = window.setTimeout(() => {
            if (autoplayOn() && !userPaused.current && v.paused && (!playing || playing === v || playing.paused)) void v.play().catch(() => {});
          }, 350);
      },
      { threshold: [0, 0.5, 0.8] },
    );
    io.observe(v);
    return () => {
      clearTimeout(wait);
      io.disconnect();
      if (playing === v) playing = null;
    };
  }, []);
  const video = (
    <video
      ref={ref}
      data-full={m.url}
      src={m.lowUrl && slowConnection() ? m.lowUrl : m.url}
      poster={m.posterUrl ?? undefined}
      controls={!bare}
      playsInline
      muted={bare ? muted : true}
      loop={bare}
      // With a cover picture, nothing is downloaded until the video plays (saves data and keeps scrolling smooth).
      preload={m.posterUrl && !classicTo ? 'none' : 'metadata'}
      onLoadedMetadata={(e) => {
        const d = e.currentTarget.duration;
        if (Number.isFinite(d) && d > 0) setLength(d);
      }}
      onPlay={(e) => {
        setPaused(false);
        userPaused.current = false;
        if (playing && playing !== e.currentTarget && !playing.paused) {
          autoPaused.add(playing);
          playing.pause();
        }
        playing = e.currentTarget;
        if (bare) e.currentTarget.muted = !soundOn;
      }}
      onPause={(e) => {
        setPaused(true);
        if (autoPaused.has(e.currentTarget)) autoPaused.delete(e.currentTarget);
        else if (!e.currentTarget.ended) userPaused.current = true;
      }}
      style={bare ? { aspectRatio: aspect } : single ? { aspectRatio: ratio(m) } : undefined}
      className={
        bare ? 'block w-full bg-black object-cover' : `w-full bg-black object-contain ${single ? 'max-h-[34rem]' : 'aspect-square object-cover'}`
      }
    />
  );
  if (!bare) return video;
  // Full-width feed video: tap to pause or play; sound is off until you turn it on (then stays on, like other apps).
  return (
    <div className="relative">
      {video}
      <button
        type="button"
        aria-label={paused ? 'Play video' : 'Pause video'}
        onClick={() => {
          if (classicTo) {
            navigate(classicTo);
            return;
          }
          const v = ref.current;
          if (!v) return;
          if (v.paused) void v.play().catch(() => {});
          else v.pause();
        }}
        className="absolute inset-0 flex items-center justify-center"
      >
        {paused && (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/45 text-white ring-2 ring-white/40">
            <Icon name="play" filled className="h-7 w-7" />
          </span>
        )}
      </button>
      {classicTo && length !== null && (
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold tabular-nums text-white backdrop-blur-sm">
          {Math.floor(length / 60)}:{String(Math.floor(length % 60)).padStart(2, '0')}
        </span>
      )}
      {classicTo && (
        <button
          type="button"
          aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
          onClick={() => setFeedSound(muted)}
          className="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H3v6h3l5 4V5z" />
            {muted ? <path d="m16 9 5 6M21 9l-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
          </svg>
        </button>
      )}
      {/* Photo cards: the sound button is in the icon row at the bottom of the card (beside Save). */}
      {!card && !classicTo && (
        <button
          type="button"
          aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
          onClick={() => {
            setFeedSound(muted);
            if (ref.current) ref.current.muted = !soundOn;
          }}
          className="absolute bottom-3 right-3 rounded-xl bg-black/55 px-2.5 py-1.5 text-xs font-bold text-white"
        >
          {muted ? '🔇 Tap for sound' : '🔊 Sound on'}
        </button>
      )}
    </div>
  );
}

/** Sound for feed videos: off until someone turns it on, then on for the rest of the visit. */
let soundOn = false;
const soundListeners = new Set<() => void>();
export function setFeedSound(on: boolean) {
  soundOn = on;
  if (playing) playing.muted = !on;
  soundListeners.forEach((f) => f());
}
export function useFeedSound(): boolean {
  return useSyncExternalStore(
    (f) => {
      soundListeners.add(f);
      return () => soundListeners.delete(f);
    },
    () => soundOn,
  );
}

/** One shape for a full-width post: the first item decides, kept between wide (1.91:1) and tall (4:5). */
function bleedRatio(m: MediaItem): string {
  const w = m.width ?? (m.type === 'video' ? 4 : 1);
  const h = m.height ?? (m.type === 'video' ? 5 : 1);
  const r = Math.min(Math.max(w / h, 0.8), 1.91);
  return `${Math.round(r * 1000)} / 1000`;
}

/** Full-width photos and videos (edge to edge); several items swipe left and right with dots underneath. */
function BleedGallery({ media, postId, onOpen, card = false, classic = false }: { media: MediaItem[]; postId?: string; onOpen: (m: MediaItem) => void; card?: boolean; classic?: boolean }) {
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  // The card takes the first photo's own shape (between 4:5 and 1.91:1, like the feed).
  const aspect = bleedRatio(media[0]!);
  const slow = slowConnection();
  return (
    <div className={`relative bg-black ${card ? '' : 'mt-2.5'}`}>
      <div
        ref={strip}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {media.map((m) => (
          <div key={m.url} className="relative w-full shrink-0 snap-center bg-sand-100">
            {m.type === 'image' ? (
              <button type="button" className="block w-full" onClick={() => onOpen(m)} aria-label="View photo">
                <img
                  data-full={m.url}
                  src={m.thumbUrl ?? m.url}
                  srcSet={m.thumbUrl && !slow ? `${m.thumbUrl} 720w, ${m.url} 1280w` : undefined}
                  sizes={m.thumbUrl && !slow ? '(max-width: 600px) 100vw, 600px' : undefined}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={m.width}
                  height={m.height}
                  style={{ aspectRatio: aspect }}
                  className="block w-full object-cover"
                />
              </button>
            ) : (
              <>
                <FeedVideo m={m} single bare aspect={aspect} card={card} classicTo={classic && postId ? `/videos?start=${postId}` : undefined} />
                {postId && !card && !classic && (
                  <Link
                    to={`/videos?start=${postId}`}
                    aria-label="Watch full screen"
                    className={`absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-xl bg-black/55 text-base font-bold text-white`}
                  >
                    ⛶
                  </Link>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {media.length > 1 && (
        <>
          <span className={`pointer-events-none absolute rounded-lg bg-black/55 px-2 py-0.5 text-xs font-bold text-white ${card ? 'right-4 top-[68px]' : 'left-3 top-3'}`}>
            {at + 1}/{media.length}
          </span>
          <div className={`pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5 ${card ? 'hidden' : ''}`} aria-hidden="true">
            {media.map((m, i) => (
              <span key={m.url} className={`h-1.5 rounded-full transition-all ${i === at ? 'w-4 bg-white' : 'w-1.5 bg-white/60'}`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Photos and videos on a post, with a full-screen photo viewer (swipe or arrows to move between photos). */
export function MediaGallery({ media, postId, bleed = false, card = false, classic = false }: { media: MediaItem[]; postId?: string; bleed?: boolean; card?: boolean; classic?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!media.length) return null;
  const images = media.filter((m) => m.type === 'image');
  if (bleed || card)
    return (
      <>
        <BleedGallery media={media} postId={postId} card={card} classic={classic} onOpen={(m) => setOpen(images.indexOf(m))} />
        {open !== null && <Lightbox images={images.map((m) => m.url)} start={open} onClose={() => setOpen(null)} />}
      </>
    );
  const single = media.length === 1;
  const slow = slowConnection();
  const grid = single ? 'grid-cols-1' : 'grid-cols-2';
  return (
    <>
      <div className={`mt-3 grid gap-0.5 overflow-hidden rounded-2xl border border-sand-200 ${grid}`}>
        {media.map((m, i) => (
          <div key={m.url} className={`relative bg-sand-100 ${media.length === 3 && i === 0 ? 'col-span-2' : ''}`}>
            {m.type === 'image' ? (
              <button type="button" className="block w-full" onClick={() => setOpen(images.indexOf(m))} aria-label="View photo">
                <img
                  data-full={m.url}
                  src={m.thumbUrl ?? m.url}
                  srcSet={m.thumbUrl && single && !slow ? `${m.thumbUrl} 720w, ${m.url} 1280w` : undefined}
                  sizes={m.thumbUrl && single && !slow ? '(max-width: 600px) 100vw, 560px' : undefined}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={m.width}
                  height={m.height}
                  style={single ? { aspectRatio: ratio(m) } : undefined}
                  className={`w-full object-cover ${single ? 'max-h-[34rem]' : 'aspect-square'}`}
                />
              </button>
            ) : (
              <>
                <FeedVideo m={m} single={single} />
                {postId && (
                  <Link
                    to={`/videos?start=${postId}`}
                    aria-label="Watch full screen"
                    className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white"
                  >
                    ⛶ Full screen
                  </Link>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {open !== null && <Lightbox images={images.map((m) => m.url)} start={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function Lightbox({ images, start, onClose }: { images: string[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const touch = useRef<number | null>(null);
  const download = useDownload();
  useBackToClose(true, onClose);
  const go = useCallback((d: number) => setI((x) => (x + d + images.length) % images.length), [images.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = '';
    };
  }, [go, onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95"
      onClick={onClose}
      onTouchStart={(e) => (touch.current = e.touches[0]!.clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0]!.clientX - touch.current;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <img src={images[i]} alt="" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      <button onClick={onClose} className="absolute right-3 top-3 rounded-full bg-white/15 p-2 text-white" aria-label="Close">
        <Icon name="close" />
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          void download([{ url: images[i]!, type: 'image' }]);
        }}
        className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-2 text-sm font-semibold text-white"
        aria-label="Download photo"
      >
        <Icon name="download" className="h-5 w-5" /> Save
      </button>
      {images.length > 1 && (
        <>
          <button
            onClick={(e) => {
              e.stopPropagation();
              go(-1);
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white"
            aria-label="Previous photo"
          >
            <Icon name="back" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              go(1);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white"
            aria-label="Next photo"
          >
            <Icon name="back" className="h-5 w-5 rotate-180" />
          </button>
          <p className="absolute bottom-4 text-sm text-white/80">
            {i + 1} / {images.length}
          </p>
        </>
      )}
    </div>
  );
}
