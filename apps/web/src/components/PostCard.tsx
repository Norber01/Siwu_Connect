import { useBackToClose } from '../lib/back';
import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import { VerifiedBadge } from './VerifiedBadge';
import { Link, useNavigate } from 'react-router-dom';
import { canAnnounce, canModerate } from '@siwu/shared';
import { useMe } from '../auth/AuthProvider';
import { api } from '../lib/api';
import { db } from '../lib/firebase';
import { useInvalidatePosts, useProfileById } from '../lib/hooks';
import { REACTIONS, type Reaction, createPost, deletePost, setBookmark, setReaction, votePoll } from '../lib/ops';
import { useBookmarks } from '../lib/bookmarks';
import { fetchLastPostAt, fetchMyPollVote, fetchPost, fetchPostReactions } from '../lib/queries';
import { useQuery } from '@tanstack/react-query';
import type { Post } from '../lib/types';
import { friendlyError, fullDate, linkify, timeAgo } from '../lib/util';
import { Icon } from './Icon';
import { Menu, type MenuItem } from './Menu';
import { ReportDialog } from './ReportDialog';
import { useToast } from './Toast';
import { Avatar, Button, Modal } from './ui';
import { MediaGallery, setFeedSound, useFeedSound } from './media';
import { noteViewed } from '../lib/mix';
import { useDownload } from './Download';
import { CommentsSheet } from './Comments';
import { SendToChatDialog } from '../pages/chat';
import { AddFriendPill } from './FriendButton';
import { townShortName } from '@siwu/shared';
import { useCardsLook, useClassicLook } from '../lib/look';

/** Plain text with safe links, #hashtags (→ tag page) and @mentions (→ profile). Never renders HTML. */
export function RichText({ text, me, light = false }: { text: string; /** Your @username, highlighted. */ me?: string; /** On a dark bubble. */ light?: boolean }) {
  const parts: React.ReactNode[] = [];
  linkify(text).forEach((part, i) => {
    if (part.href) {
      parts.push(
        <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow ugc" className={light ? 'text-white underline' : 'text-brand-700 underline'}>
          {part.text}
        </a>,
      );
      return;
    }
    const re = /(^|\s)([#@])([\p{L}\p{N}_]{2,30})/gu;
    let last = 0;
    for (const m of part.text.matchAll(re)) {
      const start = m.index! + m[1]!.length;
      if (start > last) parts.push(<span key={`${i}-${last}`}>{part.text.slice(last, start)}</span>);
      const word = m[3]!;
      parts.push(
        m[2] === '#' ? (
          <Link key={`${i}-${start}`} to={`/tag/${word.toLowerCase()}`} className={`font-semibold hover:underline ${light ? 'text-white' : 'text-brand-700'}`}>
            #{word}
          </Link>
        ) : (
          <Link
            key={`${i}-${start}`}
            to={`/u/${word.toLowerCase()}`}
            className={`font-semibold hover:underline ${
              me && word.toLowerCase() === me ? 'rounded bg-gold-100 px-0.5 text-gold-800' : light ? 'text-white underline' : 'text-brand-700'
            }`}
          >
            @{word}
          </Link>
        ),
      );
      last = start + 1 + word.length;
    }
    if (last < part.text.length) parts.push(<span key={`${i}-${last}-end`}>{part.text.slice(last)}</span>);
  });
  return <p className={`whitespace-pre-wrap break-words ${light ? '' : 'text-[15px] leading-relaxed text-gray-900'}`}>{parts}</p>;
}

function PollView({ post }: { post: Post }) {
  const { user, profile } = useMe();
  const toast = useToast();
  const mine = useQuery({ queryKey: ['pollVote', post.id], queryFn: () => fetchMyPollVote(user.uid, post.id) });
  const [counts, setCounts] = useState(post.poll!.counts);
  const [voted, setVoted] = useState<number | null>(null);
  const choice = voted ?? mine.data ?? null;
  const total = counts.reduce((a, b) => a + b, 0);
  const vote = async (i: number) => {
    const before = counts;
    setVoted(i);
    setCounts(counts.map((c, j) => (j === i ? c + 1 : c)));
    try {
      await votePoll(db, user.uid, { id: post.id, poll: { counts: before } }, i);
    } catch (e) {
      setVoted(null);
      setCounts(before);
      toast(friendlyError(e), 'error');
    }
  };
  return (
    <div className="mt-3 space-y-2" aria-label="Poll">
      {post.poll!.options.map((o, i) =>
        choice === null && !mine.isPending && profile.status === 'active' ? (
          <button
            key={i}
            onClick={() => vote(i)}
            className="block min-h-[44px] w-full rounded-xl border-2 border-brand-600 px-4 text-left text-sm font-bold text-brand-700 hover:bg-brand-50"
          >
            {o}
          </button>
        ) : (
          <div key={i} className="relative overflow-hidden rounded-xl bg-sand-100">
            <div className={`absolute inset-y-0 left-0 ${choice === i ? 'bg-brand-200' : 'bg-sand-200'}`} style={{ width: `${total ? (counts[i]! / total) * 100 : 0}%` }} />
            <div className="relative flex min-h-[44px] items-center justify-between px-4 text-sm">
              <span className="font-semibold text-gray-900">
                {o} {choice === i && '✓'}
              </span>
              <span className="font-bold tabular-nums">{total ? Math.round((counts[i]! / total) * 100) : 0}%</span>
            </div>
          </div>
        ),
      )}
      <p className="text-xs text-gray-600">
        {total} {total === 1 ? 'vote' : 'votes'}
        {choice === null ? ' · tap an option to vote' : ''}
      </p>
    </div>
  );
}

export function AuthorLine({ uid, townId, date }: { uid: string; townId?: string; date: Date | null }) {
  const { data: author } = useProfileById(uid);
  const name = author?.displayName ?? (author === null ? 'Deleted account' : '…');
  return (
    <div className="flex min-w-0 items-center gap-3">
      {author ? (
        <Link to={`/u/${author.username}`} aria-label={`${name}'s profile`} className="shrink-0">
          <Avatar url={author.photoUrl} name={name} size={44} />
        </Link>
      ) : (
        <Avatar url={null} name={name} size={44} />
      )}
      <div className="min-w-0">
        {author ? (
          <Link to={`/u/${author.username}`} className="block truncate font-bold text-gray-900 hover:underline">
            {name} {(author.verified || author.official) && <VerifiedBadge gold={!!author.official} className="h-4 w-4" />}
          </Link>
        ) : (
          <span className="block font-bold text-gray-500">{name}</span>
        )}
        <div className="text-[13px] text-gray-600">
          <time dateTime={date?.toISOString()} title={fullDate(date)}>
            {timeAgo(date)}
          </time>
          {townId && (
            <>
              {' · '}
              <Link to={`/towns/${townId}`} className="font-semibold text-brand-700 hover:underline">
                {townShortName(townId)}
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PostAvatar({ uid }: { uid: string }) {
  const { data: author } = useProfileById(uid);
  const name = author?.displayName ?? '…';
  return author ? (
    <Link to={`/u/${author.username}`} className="shrink-0 self-start">
      <Avatar url={author.photoUrl} name={name} size={42} square ring={!!author.official} />
    </Link>
  ) : (
    <span className="shrink-0 self-start">
      <Avatar url={null} name={author === null ? 'Deleted account' : '…'} size={42} square />
    </span>
  );
}

/** Counts a post as seen once most of it (or most of the screen, for a tall one) has been visible for a second. */
function useViewed(id: string, on: boolean) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!on || !el || typeof IntersectionObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        const enough = e.intersectionRect.height >= Math.min(e.boundingClientRect.height * 0.5, window.innerHeight * 0.4);
        if (e.isIntersecting && enough) {
          timer ??= setTimeout(() => {
            noteViewed(id);
            io.disconnect();
          }, 1000);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: [0, 0.1, 0.25, 0.4, 0.5, 0.75, 1] },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [id, on]);
  return ref;
}

/** Compact time like X: now, 5m, 3h, 2d, 24 Nov. */
function shortAgo(d: Date | null): string {
  if (!d) return '';
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}

/** Name (with badge) on the first line; town tag and time on the second. */
function PostHeader({ uid, townId, date }: { uid: string; townId: string; date: Date | null }) {
  const { data: author } = useProfileById(uid);
  const name = author?.displayName ?? (author === null ? 'Deleted account' : '…');
  return (
    <div className="min-w-0 leading-5">
      <div className="flex min-w-0 items-center text-[15px]">
        {author ? (
          <Link to={`/u/${author.username}`} className="truncate font-extrabold text-gray-900 hover:underline">
            {name}
            {(author.verified || author.official) && <VerifiedBadge gold={!!author.official} className="ml-0.5 h-[17px] w-[17px]" />}
            {author.vibe && <span className="ml-1 font-normal">{author.vibe}</span>}
          </Link>
        ) : (
          <span className="font-bold text-gray-500">{name}</span>
        )}
      </div>
      <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-gray-600">
        <Link to={`/towns/${townId}`} className="shrink-0 rounded-md bg-gold-100 px-1.5 text-[11.5px] font-bold text-gold-800 hover:underline">
          {townShortName(townId)}
        </Link>
        {author && <span className="classic-hide truncate">@{author.username}</span>}
        <span aria-hidden="true" className="classic-hide">·</span>
        <time dateTime={date?.toISOString()} title={fullDate(date)} className="shrink-0">
          {shortAgo(date)}
        </time>
      </div>
    </div>
  );
}

/** Photo cards: avatar, name, tick, town and time in a see-through bubble over the photo. */
function CardWho({ uid, townId, date, pinned }: { uid: string; townId: string; date: Date | null; pinned?: boolean }) {
  const { data: author } = useProfileById(uid);
  const name = author?.displayName ?? (author === null ? 'Deleted account' : '…');
  return (
    <Link
      to={author ? `/u/${author.username}` : '#'}
      className="pointer-events-auto flex min-w-0 max-w-[78%] items-center gap-2 rounded-full bg-black/40 py-1 pl-1 pr-4 text-white ring-1 ring-white/20"
    >
      <span className="shrink-0 rounded-full ring-2 ring-white/70">
        <Avatar url={author?.photoUrl} name={name} size={34} />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="flex min-w-0 items-center gap-1 text-[14px] font-bold">
          <span className="truncate">{name}</span>
          {author && (author.verified || author.official) && <VerifiedBadge gold={!!author.official} className="h-[15px] w-[15px] shrink-0" />}
        </span>
        <span className="block truncate text-[11.5px] text-white/85">
          {pinned ? '📌 ' : ''}
          {author ? `@${author.username} · ` : ''}
          {townShortName(townId)} · {shortAgo(date)}
        </span>
      </span>
    </Link>
  );
}

/** The original post inside a repost or quote. */
export function QuotedPost({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['post', id], queryFn: () => fetchPost(id), staleTime: 5 * 60_000 });
  const p = q.data;
  const { data: author } = useProfileById(p?.authorId);
  if (q.isPending) return <div className="mt-2 h-20 animate-pulse rounded-2xl border border-sand-200 bg-sand-100" />;
  if (q.isError)
    return (
      <button onClick={() => void q.refetch()} className="mt-2 block w-full rounded-2xl border border-sand-200 px-3 py-3 text-left text-sm text-gray-600">
        Couldn't load the original post. Tap to try again.
      </button>
    );
  if (!p || p.status !== 'published')
    return <div className="mt-2 rounded-2xl border border-sand-200 px-3 py-3 text-sm text-gray-600">This post is no longer available.</div>;
  const thumb = p.media[0];
  return (
    <Link to={`/p/${p.id}`} className="mt-2 block overflow-hidden rounded-2xl border border-sand-200 hover:bg-sand-100/50">
      <div className="px-3 pt-2.5">
        <div className="flex min-w-0 items-center gap-1.5 text-[14px]">
          <Avatar url={author?.photoUrl} name={author?.displayName ?? '…'} size={20} />
          <span className="truncate font-bold text-gray-900">{author?.displayName ?? '…'}</span>
          {(author?.verified || author?.official) && <VerifiedBadge gold={!!author?.official} className="h-3.5 w-3.5" />}
          <span className="truncate text-gray-600">@{author?.username} · {shortAgo(p.createdAt)}</span>
        </div>
        {p.text && <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words pb-2.5 text-[15px] text-gray-900">{p.text}</p>}
        {!p.text && !thumb && <div className="pb-2.5" />}
      </div>
      {thumb &&
        (thumb.type === 'image' ? (
          <img src={thumb.thumbUrl ?? thumb.url} alt="" loading="lazy" className="max-h-56 w-full object-cover" />
        ) : (
          <div className="relative">
            {thumb.posterUrl ? <img src={thumb.posterUrl} alt="" loading="lazy" className="max-h-56 w-full object-cover" /> : <div className="h-32 bg-black" />}
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="rounded-full bg-black/60 p-3 text-white">
                <Icon name="play" filled className="h-5 w-5" />
              </span>
            </span>
          </div>
        ))}
    </Link>
  );
}

/** Opens the phone's share sheet (WhatsApp etc.), or copies the link on desktop. */
async function sharePost(post: Post, toast: (m: string, k?: 'success' | 'error') => void) {
  const url = `${window.location.origin}/p/${post.id}`;
  const text = post.text.length > 120 ? `${post.text.slice(0, 120)}…` : post.text;
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Siwu Connect', text, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied. Paste it anywhere to share.');
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return; // user closed the share sheet
    toast('Could not share this post on this device.', 'error');
  }
}

/** One button in a post's action bar: icon above a short word (React, Comment, Repost, Share, Save). */
const ACTION =
  'flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold text-brand-700 hover:bg-white disabled:opacity-50';

/** The same buttons over a photo card: white icon and count, no word under it. */
/**
 * The caption on a photo or video card. On the post's own page it is shown whole; in the feed it starts at two lines
 * and a tap opens the rest in place (long captions scroll inside the card so the icons stay put).
 */
export function CardCaption({ text, full }: { text: string; full: boolean }) {
  const [open, setOpen] = useState(full);
  const ref = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = ref.current?.querySelector('p') ?? ref.current;
    if (el && !open) setCut(el.scrollHeight > el.clientHeight + 2);
  }, [text, open]);
  return (
    <div
      ref={ref}
      role={open || !cut ? undefined : 'button'}
      tabIndex={open || !cut ? undefined : 0}
      aria-label={open || !cut ? undefined : 'Show the whole caption'}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a')) return;
        if (!full) setOpen((x) => !x);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !full) setOpen((x) => !x);
      }}
      className={`pointer-events-auto block px-1.5 text-[13.5px] leading-snug [&_a]:!text-gold-400 ${
        open ? 'max-h-[45vh] overflow-y-auto overscroll-contain' : '[&>p]:line-clamp-2'
      }`}
    >
      <RichText text={text} light />
      {!open && cut && <span className="font-bold text-white">Read more</span>}
    </div>
  );
}

function FullScreenIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
    </svg>
  );
}

/** Sound on or off for feed videos, in the card's icon row. */
function CardSoundButton() {
  const on = useFeedSound();
  return (
    <button type="button" onClick={() => setFeedSound(!on)} aria-label={on ? 'Turn sound off' : 'Turn sound on'} className={`${CARD_ACTION} ml-auto`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4V5z" />
        {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m16 9 5 6M21 9l-5 6" />}
      </svg>
    </button>
  );
}

const CARD_ACTION = 'press flex h-9 items-center gap-1.5 rounded-full px-1.5 text-[13.5px] font-bold text-white hover:bg-white/10 disabled:opacity-50';

/** Share: send to friends in chat, or out to WhatsApp and other apps. */
function ShareButton({ post, compact = false }: { post: Post; compact?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  useBackToClose(open, () => setOpen(false));
  const [sending, setSending] = useState(false);
  const first = post.media.find((m) => m.type === 'image');
  return (
    <span className={`relative flex ${compact ? '' : 'flex-1'}`}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Share"
        className={compact ? CARD_ACTION : ACTION}
      >
        <Icon name="share" className={compact ? 'h-5 w-5' : 'h-[18px] w-[18px]'} />
        {!compact && <span>Share</span>}
      </button>
      {open && (
        <div role="menu" className="absolute bottom-full right-0 z-20 mb-1 w-52 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-sand-200">
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setSending(true);
            }}
            className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold text-gray-900 hover:bg-sand-100"
          >
            <Icon name="message" className="h-4 w-4" /> Send in chat
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void sharePost(post, toast);
            }}
            className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold text-gray-900 hover:bg-sand-100"
          >
            <Icon name="share" className="h-4 w-4" /> Share outside (WhatsApp…)
          </button>
        </div>
      )}
      {sending && (
        <SendToChatDialog
          open
          onClose={() => setSending(false)}
          post={{ id: post.id, authorId: post.authorId, text: post.text, imageUrl: first ? (first.thumbUrl ?? first.url) : (post.media[0]?.posterUrl ?? null) }}
        />
      )}
    </span>
  );
}

/** Repost straight away, or open the composer to quote with your own words. */
function RepostButton({ post, disabled, compact = false }: { post: Post; disabled: boolean; compact?: boolean }) {
  const { user, profile } = useMe(); // a repost goes into the reposter's own town
  const toast = useToast();
  const navigate = useNavigate();
  const invalidate = useInvalidatePosts();
  const [open, setOpen] = useState(false);
  useBackToClose(open, () => setOpen(false));
  const [busy, setBusy] = useState(false);
  // Reposting a repost shares the original.
  const target = post.quoteOf && !post.text && !post.media.length ? post.quoteOf : post.id;
  const repost = async () => {
    setOpen(false);
    setBusy(true);
    try {
      const last = await fetchLastPostAt(user.uid);
      if (last && Date.now() - last.getTime() < 20_000) throw new Error("You're posting quickly. Please wait a few seconds and try again.");
      const original = target === post.id ? post : await fetchPost(target);
      if (!original) throw new Error('This post is no longer available.');
      await createPost(db, user.uid, { townId: profile.hometownId as never, text: '', visibility: 'akpafu' }, [], {
        quoteOf: { id: original.id, authorId: original.authorId },
      });
      invalidate();
      toast('Reposted 🔁');
    } catch (e) {
      toast(e instanceof Error && !('code' in e) ? e.message : friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className={`relative flex ${compact ? '' : 'flex-1'}`}>
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={disabled || busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Repost"
        className={compact ? CARD_ACTION : ACTION}
      >
        <Icon name="repeat" className={compact ? 'h-5 w-5' : 'h-[18px] w-[18px]'} />
        {!compact && <span>Repost</span>}
      </button>
      {open && (
        <div role="menu" className="absolute bottom-full left-1/2 z-20 mb-1 w-44 -translate-x-1/2 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-sand-200">
          <button role="menuitem" onClick={repost} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold text-gray-900 hover:bg-sand-100">
            <Icon name="repeat" className="h-4 w-4" /> Repost
          </button>
          <button
            role="menuitem"
            onClick={() => navigate(`/new?quote=${target}`)}
            className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold text-gray-900 hover:bg-sand-100"
          >
            <Icon name="edit" className="h-4 w-4" /> Quote
          </button>
        </div>
      )}
    </span>
  );
}

export function PostCard({
  post,
  liked: initialReaction,
  linkToDetail = true,
  trackView = false,
}: {
  post: Post;
  liked: string | null;
  linkToDetail?: boolean;
  /** In a feed: remember once the post has been on the screen, so it moves below unseen posts next time. */
  trackView?: boolean;
}) {
  const viewRef = useViewed(post.id, trackView);
  const download = useDownload();
  const { user, profile, role } = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidatePosts();
  const [reaction, setReactionState] = useState<Reaction | null>(initialReaction as Reaction | null);
  const [likes, setLikes] = useState(post.reactionCount);
  const [who, setWho] = useState(false);
  const [liking, setLiking] = useState(false);
  const [picker, setPicker] = useState(false);
  const pressTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  useBackToClose(picker, () => setPicker(false));
  // Tapping anywhere else closes the emoji picker.
  useEffect(() => {
    if (!picker) return;
    const away = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPicker(false);
    };
    const t = setTimeout(() => document.addEventListener('pointerdown', away), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', away);
    };
  }, [picker]);
  // Fresh data from the server (e.g. replacing the copy saved on the phone) updates the card in place, so a menu or
  // window you just opened on it stays open. Skipped while your own reaction is being saved.
  useEffect(() => {
    if (liking) return;
    setReactionState(initialReaction as Reaction | null);
    setLikes(post.reactionCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReaction, post.reactionCount]);
  const liked = !!reaction;
  const [reporting, setReporting] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const saved = useBookmarks().has(post.id);
  const closeComments = useCallback(() => setCommenting(false), []);
  const [confirm, setConfirm] = useState<null | 'delete' | 'remove'>(null);
  const [busy, setBusy] = useState(false);
  const isAuthor = post.authorId === user.uid;
  const { data: author } = useProfileById(post.authorId);
  const active = profile.status === 'active';

  const react = async (next: Reaction | null) => {
    if (liking || next === reaction) return;
    const prev = reaction;
    setPicker(false);
    setLiking(true);
    setReactionState(next);
    setLikes((n) => n + (next ? 1 : 0) - (prev ? 1 : 0));
    try {
      await setReaction(db, user.uid, post, prev, next);
    } catch (e) {
      setReactionState(prev);
      setLikes(post.reactionCount);
      toast(friendlyError(e), 'error');
    } finally {
      setLiking(false);
    }
  };
  const toggleLike = () => react(reaction ? null : 'like');
  const current = REACTIONS.find((r) => r.id === reaction);

  const runConfirmed = async () => {
    setBusy(true);
    try {
      if (confirm === 'delete') {
        await deletePost(db, post.id);
        toast('Post deleted.');
      } else {
        await api(`/admin/posts/${post.id}/remove`, { json: { note: '' } });
        toast('Post removed from Siwu Connect.');
      }
      setConfirm(null);
      invalidate();
      if (!linkToDetail) navigate('/', { replace: true });
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const togglePin = async () => {
    try {
      await api(`/admin/posts/${post.id}/pin`, { json: { pinned: !post.pinned } });
      toast(post.pinned ? 'Post unpinned.' : 'Post pinned to the top of the town feed.');
      invalidate();
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };

  const items: MenuItem[] = [];
  if (post.media.length) {
    const photos = post.media.every((m) => m.type === 'image');
    const many = post.media.length > 1;
    items.push({
      label: many ? (photos ? 'Download photos' : 'Download photos and videos') : photos ? 'Download photo' : 'Download video',
      icon: 'download',
      onSelect: () => void download(post.media.map((m) => ({ url: m.url, type: m.type }))),
    });
  }
  if (isAuthor && active) items.push({ label: 'Edit post', icon: 'edit', onSelect: () => navigate(`/p/${post.id}/edit`) });
  if (isAuthor) items.push({ label: 'Delete post', icon: 'trash', danger: true, onSelect: () => setConfirm('delete') });
  if (!isAuthor && active) items.push({ label: 'Report post', icon: 'flag', onSelect: () => setReporting(true) });
  if (canAnnounce(role, post.townId))
    items.push({ label: post.pinned ? 'Unpin post' : 'Pin post', icon: 'pin', onSelect: togglePin });
  if (!isAuthor && canModerate(role, post.townId))
    items.push({ label: 'Remove post (moderator)', icon: 'shield', danger: true, onSelect: () => setConfirm('remove') });

  const cards = useCardsLook();
  // Photo cards preview: photos and videos with the name and the actions over them.
  const classic = useClassicLook();
  const photoCard = cards && !classic && post.media.length > 0 && !post.quoteOf && !post.poll;
  const reactProps = {
    onClick: () => {
      // A long press opened the emoji picker instead.
      if (held.current) {
        held.current = false;
        return;
      }
      void toggleLike();
    },
    onPointerDown: () => {
      held.current = false;
      pressTimer.current = window.setTimeout(() => {
        held.current = true;
        setPicker(true);
        navigator.vibrate?.(10);
      }, 450);
    },
    onPointerUp: () => clearTimeout(pressTimer.current),
    onPointerLeave: () => clearTimeout(pressTimer.current),
    onPointerCancel: () => clearTimeout(pressTimer.current),
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      setPicker(true);
    },
    disabled: !active,
    'aria-pressed': liked,
    'aria-label': liked ? 'Unlike' : 'Like',
    title: 'Tap to react · hold to choose an emoji',
  };
  const reactIcon = (size: string) =>
    current && current.id !== 'like' ? (
      <span key={current.id} className={`block ${size} animate-pop text-center text-[15px] leading-[18px]`}>{current.emoji}</span>
    ) : (
      // The heart pops when you like (the key restarts the little animation).
      <span key={liked ? 'on' : 'off'} className={liked ? 'animate-pop' : ''}>
        <Icon name="heart" filled={liked} className={size} />
      </span>
    );
  const pickerEl = picker && (
    <div ref={pickerRef} className="absolute -top-14 left-0 z-10 flex gap-1 rounded-full bg-white px-2 py-1.5 shadow-xl ring-1 ring-sand-200" role="menu" aria-label="Reactions">
      {REACTIONS.map((r) => (
        <button
          key={r.id}
          role="menuitem"
          onClick={() => react(r.id)}
          className={`rounded-full p-1 text-2xl transition-transform hover:scale-125 ${reaction === r.id ? 'bg-brand-50' : ''}`}
          aria-label={`React ${r.id}`}
        >
          {r.emoji}
        </button>
      ))}
    </div>
  );
  const pickerKey = (
    // For keyboards and screen readers (on phones: hold React).
    <button
      onClick={() => setPicker((x) => !x)}
      disabled={!active}
      className="sr-only focus:not-sr-only focus:rounded-full focus:p-1.5"
      aria-label="Choose a reaction"
      aria-expanded={picker}
    >
      😊
    </button>
  );
  const openComments = (e: MouseEvent) => {
    // In the feed, comments slide up over the post instead of opening a new page.
    if (linkToDetail) {
      e.preventDefault();
      setCommenting(true);
    }
  };
  const saveToggle = () =>
    void setBookmark(db, user.uid, post.id, !saved)
      .then(() => toast(saved ? 'Removed from saved.' : 'Saved 🔖 Find it on your profile → Saved.'))
      .catch((e) => toast(friendlyError(e), 'error'));
  const dialogs = (
    <>
      <ReactionsDialog postId={post.id} open={who} onClose={() => setWho(false)} />
      {commenting && <CommentsSheet post={post} onClose={closeComments} />}
      <ReportDialog
        open={reporting}
        onClose={() => setReporting(false)}
        target={{ targetType: 'post', targetId: post.id, targetPath: `posts/${post.id}`, townId: post.townId }}
      />
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'delete' ? 'Delete this post?' : 'Remove this post?'}>
        <p className="text-sm text-gray-700">
          {confirm === 'delete'
            ? 'Your post and its text will be permanently removed. This cannot be undone.'
            : 'The post will be hidden from everyone. This action is recorded in the audit log and can be reversed from the admin area.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button variant="danger" busy={busy} onClick={runConfirmed}>
            {confirm === 'delete' ? 'Delete' : 'Remove'}
          </Button>
        </div>
      </Modal>
    </>
  );

  // Photo cards look: the same row of icons under every post (photos, text, reposts and polls).
  const hasVideo = post.media.some((m) => m.type === 'video');
  const cardActions = (
    // relative: the emoji choice opens just above this row, inside the card (the card's round corners clip anything outside).
    <div className="relative">
    {pickerEl}
    <div className="flex items-center gap-2.5">
      <button {...reactProps} className={`${CARD_ACTION} select-none [-webkit-touch-callout:none] ${liked ? 'text-pink-300' : ''}`}>
        {reactIcon('h-5 w-5')}
      </button>
      {likes > 0 && (
        <button type="button" onClick={() => setWho(true)} aria-label={`See who reacted (${likes})`} className="hit -ml-2 rounded-full px-1 text-[13.5px] font-bold tabular-nums">
          {likes}
        </button>
      )}
      {pickerKey}
      <Link
        to={`/p/${post.id}#comments`}
        onClick={openComments}
        className={CARD_ACTION}
        aria-label={`Comment${post.commentCount ? `, ${post.commentCount} comments` : ''}`}
      >
        <Icon name="comment" className="h-5 w-5" />
        {post.commentCount > 0 && <span className="tabular-nums">{post.commentCount}</span>}
      </Link>
      <RepostButton post={post} disabled={!active} compact />
      <ShareButton post={post} compact />
      {/* Videos: sound and full screen sit beside Save, so nothing covers the top of the video. */}
      {hasVideo && <CardSoundButton />}
      {hasVideo && (
        <Link to={`/videos?start=${post.id}`} aria-label="Watch full screen" className={CARD_ACTION}>
          <FullScreenIcon />
        </Link>
      )}
      <button
        onClick={saveToggle}
        aria-pressed={saved}
        aria-label={saved ? 'Remove from saved' : 'Save post'}
        className={`${CARD_ACTION} ${hasVideo ? '' : 'ml-auto'} ${saved ? 'text-gold-400' : ''}`}
      >
        <Icon name="bookmark" filled={saved} className="h-5 w-5" />
      </button>
    </div>
    </div>
  );
  const cardMenu = (
    <div className="cards-menu pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/40 ring-1 ring-white/30 [&>div>button]:!m-0 [&>div>button]:!rounded-full [&>div>button]:!text-white [&>div>button:hover]:!bg-white/10">
      <Menu items={items} label="Post actions" />
    </div>
  );
  // "+ Add" (send the poster a friend request) beside the ⋯ button.
  const cardSide = (
    <div className="flex shrink-0 items-center gap-1.5">
      <span className="cards-add pointer-events-auto">
        <AddFriendPill uid={post.authorId} />
      </span>
      {cardMenu}
    </div>
  );

  // Text posts, reposts and polls in the photo cards look: the same dark, edge-to-edge block as photo posts.
  if (cards && !classic && !photoCard)
    return (
      <article ref={viewRef} className="cards-text relative -mx-1 mb-3.5 overflow-hidden rounded-[28px] pb-1 pt-3" aria-label="Post">
        <div className="flex items-start justify-between gap-2 px-3">
          <CardWho uid={post.authorId} townId={post.townId} date={post.createdAt} pinned={post.pinned} />
          {cardSide}
        </div>
        {post.quoteOf && !post.text && !post.media.length && (
          <p className="mt-2 flex items-center gap-1 px-4 text-[12px] font-bold text-white/80">
            <Icon name="repeat" className="h-3.5 w-3.5" /> reposted
          </p>
        )}
        {post.text && (
          <div className="mt-2.5 px-4 text-[15px]">
            {linkToDetail ? (
              <Link to={`/p/${post.id}`} className="cards-caption block [&_a]:!text-gold-400">
                <RichText text={post.text.length > 600 ? `${post.text.slice(0, 600)}…` : post.text} light />
              </Link>
            ) : (
              <RichText text={post.text} light />
            )}
          </div>
        )}
        {post.media.length > 0 && (
          <div className="mt-2.5">
            <MediaGallery media={post.media} postId={post.id} bleed />
          </div>
        )}
        {(post.quoteOf || post.poll) && (
          <div className="px-4 text-gray-900">
            {post.quoteOf && (
              <div className="mt-2 rounded-2xl bg-white [&>*]:!mt-0">
                <QuotedPost id={post.quoteOf} />
              </div>
            )}
            {post.poll && <PollView post={post} />}
          </div>
        )}
        <div className="px-4 py-2.5">
          {post.visibility === 'town' && <p className="px-1.5 text-[11px] text-white/75">Shared in this town's feed only</p>}
          {cardActions}
        </div>
        {dialogs}
      </article>
    );

  if (photoCard)
    return (
      <article ref={viewRef} className="cards-photo relative -mx-1 mb-3.5 overflow-hidden rounded-[28px] bg-brand-900" aria-label="Post">
        <MediaGallery media={post.media} postId={post.id} card />
        {/* Who posted, in a see-through bubble over the photo; the ⋯ menu in a round button. */}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <CardWho uid={post.authorId} townId={post.townId} date={post.createdAt} pinned={post.pinned} />
          {cardSide}
        </div>
        {/* Reactions, comments, repost, share and save, then the caption, straight on the photo over a soft dark fade
            (the photo is slightly blurred behind the words so they stay readable on busy pictures). */}
        <div className="cards-overlay pointer-events-none absolute inset-x-0 bottom-0 isolate bg-gradient-to-t from-black/75 via-black/40 to-transparent px-3 pb-3 pt-12 text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.45)] [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          {cardActions}
          {post.text && <CardCaption text={post.text} full={!linkToDetail} />}
          {post.visibility === 'town' && <p className="px-1.5 text-[11px] text-white/75">Shared in this town's feed only</p>}
        </div>
        {dialogs}
      </article>
    );

  return (
    <article
      ref={viewRef}
      className={classic ? 'classic-post -mx-4 border-b border-sand-200 bg-white pb-0.5 pt-3' : '-mx-4 border-b-8 border-sky-50 bg-white pb-1 pt-3'}
      aria-label="Post"
    >
      {post.quoteOf && !post.text && !post.media.length && (
        <div className="mb-1.5 flex items-center gap-1 px-4 text-[13px] font-bold text-gray-600">
          <span className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">
            <Icon name="repeat" className="h-3 w-3" /> reposted
          </span>
        </div>
      )}
      {post.pinned && (
        <div className="mb-1.5 flex items-center gap-1 px-4 text-[13px] font-bold text-gray-600">
          <Icon name="pin" className="h-3.5 w-3.5" /> Pinned
        </div>
      )}
      {/* Who posted: rounded-square photo, name, town tag, time (and a gold OFFICIAL label for officials). */}
      <div className="flex items-center gap-3 px-4">
        <span className={classic ? 'classic-av' : 'contents'}>
          <PostAvatar uid={post.authorId} />
        </span>
        <div className="min-w-0 flex-1">
          <PostHeader uid={post.authorId} townId={post.townId} date={post.createdAt} />
        </div>
        <AddFriendPill uid={post.authorId} />
        {author?.official && (
          <span className="shrink-0 rounded-lg bg-gradient-to-r from-gold-100 to-gold-400 px-2 py-0.5 text-[10px] font-black tracking-wide text-gold-800">OFFICIAL</span>
        )}
        <div className="-mr-2 shrink-0">
          <Menu items={items} label="Post actions" />
        </div>
      </div>
      {post.text && (
        <div className="mt-2 px-4">
          {linkToDetail ? (
            <Link to={`/p/${post.id}`} className="block">
              <RichText text={post.text.length > 600 ? `${post.text.slice(0, 600)}…` : post.text} />
            </Link>
          ) : (
            <RichText text={post.text} />
          )}
        </div>
      )}
      {/* Photos and videos fill the screen from edge to edge. */}
      <MediaGallery media={post.media} postId={post.id} bleed classic={classic} />
      {(post.quoteOf || post.poll || post.visibility === 'town') && (
        <div className="px-4">
          {post.quoteOf && <QuotedPost id={post.quoteOf} />}
          {post.poll && <PollView post={post} />}
          {post.visibility === 'town' && <p className="mt-2 text-xs text-gray-600">Shared in this town's feed only</p>}
        </div>
      )}

      {classic && (
        // Classic preview: one thin row — ♥ count, comments, repost … save (like the founder's mockup).
        <div className="classic-row relative px-2.5 pb-1.5 pt-1.5">
          {pickerEl}
          <div className="flex items-center gap-3">
            <button {...reactProps} className={`${CARD_ACTION} select-none [-webkit-touch-callout:none] ${liked ? 'text-pink-300' : ''}`}>
              {reactIcon('h-[22px] w-[22px]')}
            </button>
            {likes > 0 && (
              <button type="button" onClick={() => setWho(true)} aria-label={`See who reacted (${likes})`} className="hit -ml-3 rounded-full px-1 text-[13.5px] tabular-nums">
                {likes}
              </button>
            )}
            {pickerKey}
            <Link to={`/p/${post.id}#comments`} onClick={openComments} className={`${CARD_ACTION} font-normal`} aria-label={`Comment${post.commentCount ? `, ${post.commentCount} comments` : ''}`}>
              <Icon name="comment" className="h-[22px] w-[22px]" />
              {post.commentCount > 0 && <span className="tabular-nums">{post.commentCount}</span>}
            </Link>
            <span className="classic-repost">
              <RepostButton post={post} disabled={!active} compact />
            </span>
            <ShareButton post={post} compact />
            <button onClick={saveToggle} aria-pressed={saved} aria-label={saved ? 'Remove from saved' : 'Save post'} className={`${CARD_ACTION} ml-auto ${saved ? 'text-gold-400' : ''}`}>
              <Icon name="bookmark" filled={saved} className="h-[22px] w-[22px]" />
            </button>
          </div>
        </div>
      )}
      {!classic && (likes > 0 || post.commentCount > 0) && (
        <div className="mt-2.5 flex items-center justify-between px-4 text-[12.5px] text-gray-600">
          <span className="flex items-center gap-1.5">
            {likes > 0 && (
              <button
                type="button"
                onClick={() => setWho(true)}
                aria-label={`See who reacted (${likes})`}
                className="-my-1 flex items-center gap-1.5 rounded-full py-1 pr-2 hover:bg-sand-100"
              >
                <span className="flex -space-x-1">
                  {topEmojis(post.reactions, current?.emoji).map((e) => (
                    <span key={e} className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-white text-[12px] ring-1 ring-sand-200">
                      {e}
                    </span>
                  ))}
                </span>
                <span className="font-bold tabular-nums text-gray-900">{likes}</span>
              </button>
            )}
          </span>
          {post.commentCount > 0 && (
            <span className="tabular-nums">
              {post.commentCount} comment{post.commentCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
      )}

      <ReactionsDialog postId={post.id} open={who} onClose={() => setWho(false)} />
      <div className={`relative mx-3 mb-2 mt-2 flex items-center justify-between rounded-2xl bg-sky-50 px-1 text-[12px] font-bold text-brand-700 ${classic ? 'hidden' : ''}`}>
        {picker && (
          <div ref={pickerRef} className="absolute -top-14 left-0 z-10 flex gap-1 rounded-full bg-white px-2 py-1.5 shadow-xl ring-1 ring-sand-200" role="menu" aria-label="Reactions">
            {REACTIONS.map((r) => (
              <button
                key={r.id}
                role="menuitem"
                onClick={() => react(r.id)}
                className={`rounded-full p-1 text-2xl transition-transform hover:scale-125 ${reaction === r.id ? 'bg-brand-50' : ''}`}
                aria-label={`React ${r.id}`}
              >
                {r.emoji}
              </button>
            ))}
          </div>
        )}
        <button
          onClick={() => {
            // A long press opened the emoji picker instead.
            if (held.current) {
              held.current = false;
              return;
            }
            void toggleLike();
          }}
          onPointerDown={() => {
            held.current = false;
            pressTimer.current = window.setTimeout(() => {
              held.current = true;
              setPicker(true);
              navigator.vibrate?.(10);
            }, 450);
          }}
          onPointerUp={() => clearTimeout(pressTimer.current)}
          onPointerLeave={() => clearTimeout(pressTimer.current)}
          onPointerCancel={() => clearTimeout(pressTimer.current)}
          onContextMenu={(e) => {
            e.preventDefault();
            setPicker(true);
          }}
          disabled={!active}
          aria-pressed={liked}
          aria-label={liked ? 'Unlike' : 'Like'}
          title="Tap to react · hold to choose an emoji"
          className={`${ACTION} select-none [-webkit-touch-callout:none] ${liked ? 'text-pink-600' : ''}`}
        >
          {current && current.id !== 'like' ? (
            <span key={current.id} className="block h-[18px] w-[18px] animate-pop text-center text-[15px] leading-[18px]">{current.emoji}</span>
          ) : (
            // The heart pops when you like (the key restarts the little animation).
            <span key={liked ? 'on' : 'off'} className={liked ? 'animate-pop' : ''}>
              <Icon name="heart" filled={liked} className="h-[18px] w-[18px]" />
            </span>
          )}
          <span>React</span>
        </button>
        {/* For keyboards and screen readers (on phones: hold React). */}
        <button
          onClick={() => setPicker((x) => !x)}
          disabled={!active}
          className="sr-only focus:not-sr-only focus:rounded-full focus:p-1.5"
          aria-label="Choose a reaction"
          aria-expanded={picker}
        >
          😊
        </button>
        <Link
          to={`/p/${post.id}#comments`}
          onClick={(e) => {
            // In the feed, comments slide up over the post instead of opening a new page.
            if (linkToDetail) {
              e.preventDefault();
              setCommenting(true);
            }
          }}
          className={ACTION}
          aria-label={`Comment${post.commentCount ? `, ${post.commentCount} comments` : ''}`}
        >
          <Icon name="comment" className="h-[18px] w-[18px]" />
          <span>Comment</span>
        </Link>
        <RepostButton post={post} disabled={!active} />
        <ShareButton post={post} />
        <button
          onClick={() =>
            void setBookmark(db, user.uid, post.id, !saved)
              .then(() => toast(saved ? 'Removed from saved.' : 'Saved 🔖 Find it on your profile → Saved.'))
              .catch((e) => toast(friendlyError(e), 'error'))
          }
          aria-pressed={saved}
          aria-label={saved ? 'Remove from saved' : 'Save post'}
          className={`${ACTION} ${saved ? 'text-gold-600' : ''}`}
        >
          <Icon name="bookmark" filled={saved} className="h-[18px] w-[18px]" />
          <span>{saved ? 'Saved' : 'Save'}</span>
        </button>
      </div>

      {commenting && <CommentsSheet post={post} onClose={closeComments} />}
      <ReportDialog
        open={reporting}
        onClose={() => setReporting(false)}
        target={{ targetType: 'post', targetId: post.id, targetPath: `posts/${post.id}`, townId: post.townId }}
      />
      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm === 'delete' ? 'Delete this post?' : 'Remove this post?'}
      >
        <p className="text-sm text-gray-700">
          {confirm === 'delete'
            ? 'Your post and its text will be permanently removed. This cannot be undone.'
            : 'The post will be hidden from everyone. This action is recorded in the audit log and can be reversed from the admin area.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button variant="danger" busy={busy} onClick={runConfirmed}>
            {confirm === 'delete' ? 'Delete' : 'Remove'}
          </Button>
        </div>
      </Modal>
    </article>
  );
}

/** Up to three emoji, most used first (yours included), for the reaction count. */
function topEmojis(counts: Record<string, number>, mine: string | undefined): string[] {
  const byId = new Map<string, string>(REACTIONS.map((r) => [r.id, r.emoji]));
  const top = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => byId.get(id))
    .filter((e): e is string => !!e);
  const list = mine && !top.includes(mine) ? [mine, ...top] : top;
  return (list.length ? list : ['❤️']).slice(0, 3);
}

/** The people who reacted to a post, with their emoji (read only when opened). */
function ReactionsDialog({ postId, open, onClose }: { postId: string; open: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['reactions', postId], queryFn: () => fetchPostReactions(postId), enabled: open, staleTime: 30_000 });
  const [filter, setFilter] = useState<string | null>(null);
  const emoji = (t: string) => REACTIONS.find((r) => r.id === t)?.emoji ?? '👍';
  const all = q.data ?? [];
  const types = [...new Set(all.map((r) => r.type))];
  const shown = filter ? all.filter((r) => r.type === filter) : all;
  return (
    <Modal open={open} onClose={onClose} title="Reactions">
      {q.isPending ? (
        <p className="py-6 text-center text-sm text-gray-500">Loading…</p>
      ) : q.isError ? (
        <p className="py-6 text-center text-sm text-gray-600">Could not load the reactions. Please try again.</p>
      ) : all.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-600">No reactions yet.</p>
      ) : (
        <>
          {types.length > 1 && (
            <div role="tablist" aria-label="Filter reactions" className="mb-3 flex flex-wrap gap-1.5">
              <button
                role="tab"
                aria-selected={!filter}
                onClick={() => setFilter(null)}
                className={`rounded-full px-3 py-1 text-sm font-bold ${!filter ? 'bg-brand-700 text-white' : 'bg-sand-100 text-gray-800'}`}
              >
                All {all.length}
              </button>
              {types.map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={filter === t}
                  onClick={() => setFilter(t)}
                  className={`rounded-full px-3 py-1 text-sm font-bold ${filter === t ? 'bg-brand-700 text-white' : 'bg-sand-100 text-gray-800'}`}
                >
                  {emoji(t)} {all.filter((r) => r.type === t).length}
                </button>
              ))}
            </div>
          )}
          <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
            {shown.map((r) => (
              <ReactorRow key={r.uid} uid={r.uid} emoji={emoji(r.type)} onOpen={onClose} />
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

function ReactorRow({ uid, emoji, onOpen }: { uid: string; emoji: string; onOpen: () => void }) {
  const { data: p } = useProfileById(uid);
  const inner = (
    <>
      <span className="relative">
        <Avatar url={p?.photoUrl} name={p?.displayName ?? '…'} size={40} />
        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[12px] shadow ring-1 ring-sand-200">{emoji}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold text-gray-900">{p?.displayName ?? '…'}</span>
        {p && <span className="block truncate text-xs text-gray-500">From {townShortName(p.hometownId)}</span>}
      </span>
    </>
  );
  return (
    <li>
      {p ? (
        <Link to={`/u/${p.username}`} onClick={onOpen} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-sand-100">
          {inner}
        </Link>
      ) : (
        <div className="flex items-center gap-3 px-2 py-2">{inner}</div>
      )}
    </li>
  );
}
