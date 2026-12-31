import { useCardsLook } from '../lib/look';
import { useBackToClose } from '../lib/back';
import { useCrop } from '../components/Cropper';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Timestamp, collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { EXTRA_LIMITS, TOWNS, canModerate, isSuperAdmin, townShortName } from '@siwu/shared';
import { useNewLook } from '../lib/look';
import { useMe } from '../auth/AuthProvider';
import { db } from '../lib/firebase';
import { useProfileById } from '../lib/hooks';
import { STORY_REACTIONS, type StoryBg, createStory, deleteStory, openDm, reactToStory, recordStoryView, sendMessage } from '../lib/ops';
import { fetchFriendIds, useFriendships } from '../lib/friends';
import { friendlyError, isPermissionDenied, preparePhoto, timeAgo } from '../lib/util';
import { inspectVideo, uploadWithProgress } from '../components/media';
import { Icon } from '../components/Icon';
import { AttachSheet } from '../components/AttachSheet';
import { ReportDialog } from '../components/ReportDialog';
import { useToast } from '../components/Toast';
import { Alert, Avatar, Button, PageHeader, SelectField } from '../components/ui';

export interface Story {
  id: string;
  authorId: string;
  townId: string;
  type: 'image' | 'video' | 'text';
  url: string | null;
  posterUrl: string | null;
  text: string;
  bg: StoryBg;
  createdAt: Date | null;
  expiresAt: Date;
  audience?: string[];
}

/** 'all', a town id, or null for a friends-only story. */
export function storyBroadcast(s: Pick<Story, 'audience'>): string | null {
  const t = (s.audience ?? []).find((a) => a.startsWith('public:'));
  return t ? t.slice('public:'.length) : null;
}

export const STORY_BGS: Record<StoryBg, string> = {
  green: 'bg-gradient-to-br from-brand-500 to-brand-900',
  gold: 'bg-gradient-to-br from-gold-400 to-orange-600',
  night: 'bg-gradient-to-br from-indigo-900 to-gray-900',
  sunset: 'bg-gradient-to-br from-pink-500 via-orange-400 to-gold-400',
  ocean: 'bg-gradient-to-br from-cyan-500 to-blue-800',
};

const toDate = (v: unknown) => (v && typeof (v as Timestamp).toDate === 'function' ? (v as Timestamp).toDate() : null);

/** My friends' stories, plus admins' stories for everyone or for my hometown. */
async function fetchStories(uid: string, hometownId: string): Promise<Story[]> {
  const snap = await getDocs(
    query(
      collection(db, 'stories'),
      where('audience', 'array-contains-any', [uid, 'public:all', `public:${hometownId}`]),
      where('status', '==', 'active'),
      where('expiresAt', '>', new Date()),
      orderBy('expiresAt', 'asc'),
      limit(150),
    ),
  );
  return snap.docs.map((d) => toStory(d.id, d.data()));
}

function toStory(id: string, x: Record<string, unknown>): Story {
  return { id, ...(x as Omit<Story, 'id' | 'createdAt' | 'expiresAt'>), createdAt: toDate(x.createdAt), expiresAt: toDate(x.expiresAt) ?? new Date() };
}

/** Loads one story (e.g. one a chat message replied to): null when it has ended (after 24 hours) or was removed. */
export async function fetchStory(id: string): Promise<Story | null> {
  try {
    const d = await getDoc(doc(db, 'stories', id));
    if (!d.exists()) return null;
    const s = toStory(d.id, d.data());
    return d.data().status === 'active' && s.expiresAt.getTime() > Date.now() ? s : null;
  } catch {
    return null; // not allowed to see it any more
  }
}

/** One story opened from a chat (tapping a story reply). */
export function SingleStoryViewer({ story, onClose }: { story: Story; onClose: () => void }) {
  const { user, blocked } = useMe();
  const groups = groupStories([story], user.uid, new Set(), blocked);
  const noop = useCallback(() => {}, []);
  if (!groups.length) return null;
  return <StoryViewer groups={groups} start={0} onSeen={noop} onClose={onClose} />;
}

const SEEN_KEY = 'siwu.seenStories';
function loadSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}
function saveSeen(s: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-500)));
  } catch {
    /* storage unavailable */
  }
}

/** Groups stories by author: me first, then unseen, then seen. */
function groupStories(stories: Story[], me: string, seen: Set<string>, blocked: Set<string>) {
  const by = new Map<string, Story[]>();
  for (const s of [...stories].sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0))) {
    if (blocked.has(s.authorId)) continue;
    by.set(s.authorId, [...(by.get(s.authorId) ?? []), s]);
  }
  return [...by.entries()]
    .map(([authorId, items]) => ({
      authorId,
      items,
      unseen: items.some((i) => !seen.has(i.id)),
      official: items.some((i) => storyBroadcast(i) !== null),
    }))
    // Mine first, then admins' announcements, then unseen friends' stories.
    .sort((a, b) =>
      a.authorId === me ? -1 : b.authorId === me ? 1 : Number(b.official) - Number(a.official) || Number(b.unseen) - Number(a.unseen),
    );
}

/** A story as a tall rounded card: the latest photo (or coloured text) behind the person's photo, name and town. */
function StoryCard({ uid, items, unseen, label, official }: { uid: string; items: Story[]; unseen: boolean; label?: string; official?: boolean }) {
  const { data: p } = useProfileById(uid);
  const last = items[items.length - 1]!;
  const pic = last.type === 'image' ? last.url : last.type === 'video' ? last.posterUrl : null;
  return (
    <span
      className={`relative block h-[112px] w-[78px] overflow-hidden rounded-2xl shadow-sm ${last.type === 'text' || !pic ? STORY_BGS[last.bg] : 'bg-brand-900'} ${
        unseen ? (official ? 'ring-[2.5px] ring-gold-400' : 'ring-[2.5px] ring-brand-500') : 'opacity-80'
      } ring-offset-2`}
    >
      {pic && <img src={pic} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
      {!pic && last.text && (
        <span className="absolute inset-x-1.5 top-9 line-clamp-3 text-center text-[10px] font-bold leading-tight text-white">{last.text}</span>
      )}
      <span className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/60" />
      <span className={`absolute left-1.5 top-1.5 rounded-[10px] p-[2px] ${unseen ? 'bg-gold-400' : 'bg-white/80'}`}>
        <Avatar url={p?.photoUrl} name={p?.displayName ?? '?'} size={28} square />
      </span>
      {official && (
        <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-md bg-gold-400 text-[10px]" aria-label="Announcement">
          📢
        </span>
      )}
      <span className="absolute inset-x-1.5 bottom-1.5 text-left leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,.6)]">
        <span className="block truncate text-[11.5px] font-bold">{label ?? p?.displayName.split(' ')[0] ?? '…'}</span>
        {p?.hometownId && <span className="block truncate text-[10px] font-medium opacity-90">{townShortName(p.hometownId)}</span>}
      </span>
    </span>
  );
}

/** The ring around a round story: one segment per story, like WhatsApp (gold for announcements, grey once seen). */
function ringStyle(count: number, unseen: boolean, official: boolean, gold = false): React.CSSProperties {
  // Photo cards preview: new stories are plain gold rings (no blue).
  const color = !unseen ? '#8a97a8' : official || gold ? '#d6b04a' : null;
  if (count <= 1) return { background: color ?? 'conic-gradient(#d6b04a, #2c7699, #d6b04a)' };
  const seg = 360 / count;
  const gap = Math.min(6, seg / 4);
  const stops = Array.from({ length: count }, (_, i) => {
    const c = color ?? (i % 2 ? '#2c7699' : '#d6b04a');
    return `${c} ${i * seg + gap / 2}deg ${(i + 1) * seg - gap / 2}deg, transparent ${(i + 1) * seg - gap / 2}deg ${(i + 1) * seg + gap / 2}deg`;
  });
  return { background: `conic-gradient(transparent 0deg ${gap / 2}deg, ${stops.join(', ')})` };
}

/** New look (preview): a round story showing the latest one (photo, video still or the coloured text), like WhatsApp. */
function StoryCircle({ uid, items, unseen, label, official }: { uid: string; items: Story[]; unseen: boolean; label?: string; official?: boolean }) {
  const { data: p } = useProfileById(uid);
  const cards = useCardsLook();
  const last = items[items.length - 1]!;
  const pic = last.type === 'image' ? last.url : last.type === 'video' ? last.posterUrl : null;
  return (
    <span className="flex w-[72px] flex-col items-center gap-1">
      <span className="relative block rounded-full p-[3px]" style={ringStyle(items.length, unseen, !!official, cards)}>
        <span className="block rounded-full bg-white p-[2px]">
          <span className={`relative flex h-[58px] w-[58px] items-center justify-center overflow-hidden rounded-full ${pic ? 'bg-brand-900' : STORY_BGS[last.bg]}`}>
            {pic ? (
              <img src={pic} alt="" loading="lazy" className="h-full w-full object-cover" />
            ) : last.text ? (
              <span className="line-clamp-3 px-1.5 text-center text-[8.5px] font-bold leading-tight text-white">{last.text}</span>
            ) : (
              <Avatar url={p?.photoUrl} name={p?.displayName ?? '?'} size={58} />
            )}
            {last.type === 'video' && <span className="absolute bottom-1 right-2 text-[10px] text-white [text-shadow:0_1px_2px_rgba(0,0,0,.7)]">▶</span>}
          </span>
        </span>
        {official && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-gold-400 text-[10px]" aria-label="Announcement">
            📢
          </span>
        )}
      </span>
      <span className={`w-full truncate text-center text-[11.5px] ${unseen ? 'font-bold text-gray-900' : 'font-medium text-gray-600'}`}>
        {label ?? p?.displayName.split(' ')[0] ?? '…'}
      </span>
    </span>
  );
}

/** The row of story cards at the top of the home feed. */
export function StoriesBar() {
  const { user, profile, blocked } = useMe();
  const q = useQuery({ queryKey: ['stories', user.uid], queryFn: () => fetchStories(user.uid, profile.hometownId), staleTime: 60_000 });
  const [seen, setSeen] = useState(loadSeen);
  const [open, setOpen] = useState<number | null>(null);
  const groups = groupStories(q.data ?? [], user.uid, seen, blocked);
  const mineIndex = groups.findIndex((g) => g.authorId === user.uid);
  const nl = useNewLook();

  const markSeen = useCallback((id: string) => {
    setSeen((s) => {
      if (s.has(id)) return s;
      const n = new Set(s).add(id);
      saveSeen(n);
      return n;
    });
  }, []);

  return (
    <section aria-label="Stories" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
      <ul className="flex items-center gap-2.5 py-1">
        {profile.status === 'active' && !(nl && mineIndex >= 0) && (
          <li className="shrink-0">
            {nl ? (
              <Link to="/stories/new" className="flex w-[72px] flex-col items-center gap-1" aria-label="Add to your story">
                <span className="relative block rounded-full bg-sand-200 p-[3px]">
                  <span className="block rounded-full bg-white p-[2px]">
                    <Avatar url={profile.photoUrl} name={profile.displayName} size={58} />
                  </span>
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-gold-400 text-white">
                    <Icon name="plus" className="h-3.5 w-3.5" />
                  </span>
                </span>
                <span className="text-[11.5px] font-medium text-gray-600">Your story</span>
              </Link>
            ) : (
            <Link
              to="/stories/new"
              className="flex h-[112px] w-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-brand-300 bg-white text-[11.5px] font-bold text-brand-700"
              aria-label="Add to your story"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand-600 text-white">
                <Icon name="plus" className="h-5 w-5" />
              </span>
              Your story
            </Link>
            )}
          </li>
        )}
        {groups.map((g, i) => (
          <li key={g.authorId} className="relative shrink-0">
            <button onClick={() => setOpen(i)} className="block p-0.5" aria-label="View story">
              {nl ? (
                <StoryCircle uid={g.authorId} items={g.items} unseen={g.unseen} official={g.official} label={i === mineIndex ? 'Your story' : undefined} />
              ) : (
                <StoryCard uid={g.authorId} items={g.items} unseen={g.unseen} official={g.official} label={i === mineIndex ? 'You' : undefined} />
              )}
            </button>
            {nl && i === mineIndex && profile.status === 'active' && (
              // Add another story without opening yours (like WhatsApp's + on "My status").
              <Link
                to="/stories/new"
                aria-label="Add to your story"
                className="absolute right-1.5 top-[50px] flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-gold-400 text-white"
              >
                <Icon name="plus" className="h-3.5 w-3.5" />
              </Link>
            )}
          </li>
        ))}
      </ul>
      {open !== null && groups[open] && (
        <StoryViewer
          groups={groups}
          start={open}
          onSeen={markSeen}
          onClose={() => {
            setOpen(null);
            void q.refetch();
          }}
        />
      )}
    </section>
  );
}

function StoryViewer({
  groups,
  start,
  onSeen,
  onClose,
}: {
  groups: ReturnType<typeof groupStories>;
  start: number;
  onSeen: (id: string) => void;
  onClose: () => void;
}) {
  const { user } = useMe();
  const toast = useToast();
  useBackToClose(true, onClose);
  const [g, setG] = useState(start);
  const [i, setI] = useState(() => Math.max(0, groups[start]!.items.findIndex((s) => !loadSeen().has(s.id))));
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reporting, setReporting] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const group = groups[g]!;
  const story = group.items[i]!;
  const { data: author } = useProfileById(group.authorId);

  const next = useCallback(() => {
    if (i + 1 < group.items.length) setI(i + 1);
    else if (g + 1 < groups.length) {
      setG(g + 1);
      setI(0);
    } else onClose();
  }, [g, i, group.items.length, groups.length, onClose]);
  const prev = () => {
    if (i > 0) setI(i - 1);
    else if (g > 0) {
      setG(g - 1);
      setI(0);
    }
  };

  useEffect(() => {
    onSeen(story.id);
    setProgress(0);
    if (group.authorId !== user.uid) void recordStoryView(db, user.uid, story.id).catch(() => {});
  }, [story.id, onSeen, group.authorId, user.uid]);
  const mine = group.authorId === user.uid;
  const friends = useFriendships();
  const friendsWithAuthor = friends.get(group.authorId)?.status === 'accepted';
  // Quick reactions (like WhatsApp/Instagram): one emoji per story, shown to its author.
  const [reacted, setReacted] = useState<string | null>(null);
  const [burst, setBurst] = useState<{ emoji: string; key: number } | null>(null);
  useEffect(() => {
    setReacted(null);
    if (mine) return;
    void getDoc(doc(db, 'stories', story.id, 'views', user.uid))
      .then((d) => setReacted((d.data()?.reaction as string) ?? null))
      .catch(() => {});
  }, [story.id, mine, user.uid]);
  const react = async (emoji: string) => {
    setReacted(emoji);
    setBurst({ emoji, key: Date.now() });
    try {
      await reactToStory(db, user.uid, story.id, emoji);
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };
  const [reply, setReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFocused, setReplyFocused] = useState(false);
  const replyBox = useRef<HTMLInputElement>(null);
  // Hold the story still while a reply is being written or sent (tester feedback: it moved on mid-comment).
  const holding = paused || replyFocused || !!reply.trim() || sendingReply;
  const sendReply = async () => {
    const text = reply.trim();
    if (!text) return;
    setSendingReply(true);
    try {
      const chatId = await openDm(db, user.uid, group.authorId);
      await sendMessage(db, user.uid, chatId, text, null, null, {
        story: { id: story.id, text: story.text, url: story.type === 'image' ? story.url : story.posterUrl },
      });
      setReply('');
      replyBox.current?.blur();
      toast('Reply sent 💬');
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setSendingReply(false);
    }
  };
  const [showViewers, setShowViewers] = useState(false);
  const viewers = useQuery({
    queryKey: ['storyViews', story.id],
    queryFn: () => fetchStoryViews(story.id),
    enabled: mine,
    refetchInterval: mine ? 20_000 : false,
  });
  useEffect(() => setPaused(showViewers), [showViewers]);

  // Photos and text show for 5 seconds; videos play to the end.
  useEffect(() => {
    if (story.type === 'video' || holding) return;
    const t = setInterval(() => setProgress((p) => (p >= 1 ? 1 : p + 0.02)), 100);
    return () => clearInterval(t);
  }, [story.id, story.type, holding]);
  // Videos pause too, so they don't end (and move on) under the reply.
  useEffect(() => {
    const v = video.current;
    if (!v || story.type !== 'video') return;
    if (holding) v.pause();
    else void v.play().catch(() => {});
  }, [holding, story.id, story.type]);
  useEffect(() => {
    if (progress >= 1) next();
  }, [progress, next]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
    };
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = '';
    };
  });

  const remove = async () => {
    try {
      await deleteStory(db, story.id);
      toast('Story deleted.');
      onClose();
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Story" data-no-hold className="fixed inset-0 z-50 flex items-center justify-center bg-black">
      <div className={`relative h-full w-full max-w-md overflow-hidden ${story.type === 'text' ? STORY_BGS[story.bg] : 'bg-black'}`}>
        {story.type === 'image' && <img src={story.url!} alt="" className="h-full w-full object-contain" />}
        {story.type === 'video' && (
          <video
            ref={video}
            src={story.url!}
            poster={story.posterUrl ?? undefined}
            autoPlay
            playsInline
            className="h-full w-full object-contain"
            onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
            onEnded={next}
          />
        )}
        {story.type === 'text' && (
          <div className="flex h-full items-center justify-center p-8">
            <p className="whitespace-pre-wrap break-words text-center text-3xl font-black leading-tight text-white drop-shadow">{story.text}</p>
          </div>
        )}
        {!mine && (
          <div
            role="group"
            aria-label="React to this story"
            className={`absolute inset-x-3 z-10 flex justify-center gap-1.5 ${friendsWithAuthor ? 'bottom-[68px]' : 'bottom-4'}`}
          >
            {STORY_REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => void react(e)}
                aria-label={`React ${e}`}
                aria-pressed={reacted === e}
                className={`rounded-full p-1.5 text-2xl transition-transform active:scale-125 ${reacted === e ? 'bg-white/35 ring-2 ring-white' : 'bg-black/25'}`}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        {burst && (
          <span
            key={burst.key}
            aria-hidden
            onAnimationEnd={() => setBurst(null)}
            className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 animate-story-burst text-8xl"
          >
            {burst.emoji}
          </span>
        )}
        {!mine && friendsWithAuthor && (
          <form
            className="absolute inset-x-3 bottom-3 z-10 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendReply();
            }}
          >
            <label htmlFor="story-reply" className="sr-only">
              Reply to the story
            </label>
            <input
              id="story-reply"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              ref={replyBox}
              onFocus={() => setReplyFocused(true)}
              onBlur={() => setReplyFocused(false)}
              maxLength={500}
              placeholder={`Reply to ${author?.displayName.split(' ')[0] ?? ''}…`}
              className="min-h-[44px] flex-1 rounded-full border border-white/60 bg-black/30 px-4 text-white placeholder-white/70 outline-none backdrop-blur"
            />
            <button
              type="submit"
              disabled={!reply.trim() || sendingReply}
              // Tapping Send must not unfocus the box first (that would let the story move before the reply goes).
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              className="rounded-full bg-white px-4 text-sm font-bold text-gray-900 disabled:opacity-50">
              Send
            </button>
          </form>
        )}
        {mine && (
          <button
            onClick={() => setShowViewers(true)}
            className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/50 px-4 py-2 text-sm font-bold text-white"
            aria-label="See who viewed your story"
          >
            <Icon name="eye" className="h-4 w-4" /> {viewers.data ? viewers.data.length : '…'} {viewers.data?.length === 1 ? 'view' : 'views'}
            {(viewers.data ?? []).some((v) => v.reaction) && (
              <span className="ml-1">· {[...new Set((viewers.data ?? []).map((v) => v.reaction).filter(Boolean))].slice(0, 3).join('')} {(viewers.data ?? []).filter((v) => v.reaction).length}</span>
            )}
          </button>
        )}
        {story.type !== 'text' && story.text && (
          <p className={`absolute inset-x-0 bg-black/40 px-4 py-3 text-center text-lg font-semibold text-white ${mine ? 'bottom-16' : friendsWithAuthor ? 'bottom-[124px]' : 'bottom-16'}`}>
            {story.text}
          </p>
        )}

        {/* tap zones */}
        <button className="absolute inset-y-0 left-0 w-1/3" aria-label="Previous" onClick={prev} />
        <button
          className="absolute inset-y-0 right-0 w-2/3"
          aria-label="Next"
          onClick={next}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
        />

        <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent p-3 pb-8">
          <div className="flex gap-1">
            {group.items.map((s, j) => (
              <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/35">
                <div className="h-full bg-white" style={{ width: `${j < i ? 100 : j === i ? progress * 100 : 0}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2 text-white">
            <Avatar url={author?.photoUrl} name={author?.displayName ?? '?'} size={32} />
            <span className="text-sm font-bold">{author?.displayName ?? '…'}</span>
            <span className="text-xs text-white/75">{timeAgo(story.createdAt)}</span>
            {storyBroadcast(story) && (
              <span className="rounded-full bg-gold-400 px-2 py-0.5 text-[11px] font-bold text-[#0f2f41]">
                📢 {storyBroadcast(story) === 'all' ? 'All towns' : townShortName(storyBroadcast(story)!)}
              </span>
            )}
            <span className="flex-1" />
            {group.authorId === user.uid ? (
              <button onClick={remove} className="relative z-10 rounded-full bg-white/15 p-2" aria-label="Delete story">
                <Icon name="trash" className="h-4 w-4" />
              </button>
            ) : (
              <button onClick={() => setReporting(true)} className="relative z-10 rounded-full bg-white/15 p-2" aria-label="Report story">
                <Icon name="flag" className="h-4 w-4" />
              </button>
            )}
            <button onClick={onClose} className="relative z-10 rounded-full bg-white/15 p-2" aria-label="Close story">
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      {showViewers && (
        <div className="absolute inset-x-0 bottom-0 z-20 mx-auto max-h-[60vh] max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 text-gray-900 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold">
              <Icon name="eye" className="mr-1 inline h-4 w-4" />
              Viewed by {viewers.data?.length ?? 0}
            </h2>
            <button onClick={() => setShowViewers(false)} className="rounded-full p-2 hover:bg-sand-100" aria-label="Close viewers">
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
          {viewers.data?.length === 0 && <p className="py-6 text-center text-sm text-gray-600">No views yet. Your friends will show here when they watch.</p>}
          <ul className="divide-y divide-sand-200">
            {(viewers.data ?? []).map((v) => (
              <ViewerRow key={v.uid} uid={v.uid} at={v.viewedAt} reaction={v.reaction} />
            ))}
          </ul>
        </div>
      )}
      {reporting && (
        <ReportDialog
          open
          onClose={() => setReporting(false)}
          target={{ targetType: 'story', targetId: story.id, targetPath: `stories/${story.id}`, townId: story.townId }}
        />
      )}
    </div>
  );
}

async function fetchStoryViews(storyId: string): Promise<{ uid: string; viewedAt: Date | null; reaction: string | null }[]> {
  const snap = await getDocs(query(collection(db, 'stories', storyId, 'views'), orderBy('viewedAt', 'desc'), limit(500)));
  return snap.docs.map((d) => ({ uid: d.id, viewedAt: toDate(d.data().viewedAt), reaction: (d.data().reaction as string) ?? null }));
}

function ViewerRow({ uid, at, reaction }: { uid: string; at: Date | null; reaction: string | null }) {
  const { data: p } = useProfileById(uid);
  return (
    <li className="flex items-center gap-3 py-2">
      <Avatar url={p?.photoUrl} name={p?.displayName ?? '…'} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{p?.displayName ?? '…'}</span>
        <span className="block text-xs text-gray-600">{p ? `@${p.username} · ` : ''}{timeAgo(at)}</span>
      </span>
      {reaction && (
        <span className="text-2xl" aria-label={`Reacted ${reaction}`}>
          {reaction}
        </span>
      )}
    </li>
  );
}

export function NewStoryPage() {
  const { user, profile, role } = useMe();
  // Admins can post a story for everyone (all towns) or everyone from one town, e.g. announcements.
  const audiences: { id: string; label: string }[] = [
    { id: '', label: '👥 My friends' },
    ...(isSuperAdmin(role) ? [{ id: 'all', label: '📢 Everyone — all towns' }] : []),
    ...TOWNS.filter((t) => canModerate(role, t.id)).map((t) => ({ id: t.id as string, label: `📢 Everyone from ${t.shortName}` })),
  ];
  const [audience, setAudience] = useState('');
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [attaching, setAttaching] = useState(false);
  const [mode, setMode] = useState<'text' | 'media'>('text');
  const [text, setText] = useState('');
  const [bg, setBg] = useState<StoryBg>('sunset');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const crop = useCrop();
  const pick = async (picked: File | undefined) => {
    const f = picked && (await crop(picked, { shapes: ['story', 'free', 'square'] }));
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setMode('media');
  };

  const share = async () => {
    setBusy(true);
    setError(null);
    try {
      const friendIds = audience ? [] : await fetchFriendIds(user.uid);
      if (mode === 'text') {
        if (!text.trim()) throw new Error('Write something for your story.');
        await createStory(db, user.uid, profile.hometownId, { type: 'text', url: null, posterUrl: null, text: text.trim().slice(0, 200), bg }, friendIds, audience || null);
      } else if (file) {
        const isVideo = file.type.startsWith('video/');
        let url: string;
        let posterUrl: string | null = null;
        if (isVideo) {
          if (file.size > EXTRA_LIMITS.videoMaxBytes) throw new Error('Videos can be at most 50 MB.');
          const info = await inspectVideo(file);
          if (Number.isFinite(info.duration) && info.duration > 61) throw new Error('Story videos can be at most 60 seconds.');
          if (info.poster) posterUrl = await uploadWithProgress('/uploads/image', info.poster, () => {}).catch(() => null);
          url = await uploadWithProgress('/uploads/video', file, setProgress);
        } else {
          const blob = await preparePhoto(file, EXTRA_LIMITS.imageMaxPixels, EXTRA_LIMITS.imageMaxBytes);
          url = await uploadWithProgress('/uploads/image', blob, setProgress);
        }
        await createStory(db, user.uid, profile.hometownId, { type: isVideo ? 'video' : 'image', url, posterUrl, text: text.trim().slice(0, 200), bg }, friendIds, audience || null);
      }
      void qc.invalidateQueries({ queryKey: ['stories'] });
      toast('Your story is up for 24 hours ✨');
      navigate('/', { replace: true });
    } catch (e) {
      setError(isPermissionDenied(e) ? 'Wait a few seconds between stories.' : e instanceof Error && !('code' in e) && !('status' in e) ? e.message : friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (profile.status !== 'active') return <Alert kind="warning">Your account is suspended.</Alert>;

  return (
    <div className="space-y-4">
      <PageHeader title="New story" back />
      <div className="flex gap-2">
        <Button variant={mode === 'text' ? 'primary' : 'secondary'} small onClick={() => setMode('text')}>
          Aa Text
        </Button>
        <Button variant={mode === 'media' ? 'primary' : 'secondary'} small icon="camera" onClick={() => setAttaching(true)}>
          Photo or video
        </Button>
        <AttachSheet open={attaching} onClose={() => setAttaching(false)} onFile={pick} galleryLabel="Choose story photo or video" />
      </div>
      <div className={`relative mx-auto aspect-[9/16] max-h-[60vh] overflow-hidden rounded-3xl shadow-lg ${mode === 'text' ? STORY_BGS[bg] : 'bg-black'}`}>
        {mode === 'media' && preview && file?.type.startsWith('video/') && <video src={preview} className="h-full w-full object-contain" muted autoPlay loop playsInline />}
        {mode === 'media' && preview && !file?.type.startsWith('video/') && <img src={preview} alt="" className="h-full w-full object-contain" />}
        <label htmlFor="story-text" className="sr-only">
          Story text
        </label>
        <textarea
          id="story-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={200}
          placeholder={mode === 'text' ? 'Type something…' : 'Add a caption (optional)'}
          className={`absolute inset-x-0 ${mode === 'text' ? 'top-1/3 h-1/3 text-3xl font-black' : 'bottom-0 h-24 bg-black/40 text-lg font-semibold'} resize-none bg-transparent px-6 text-center text-white placeholder-white/60 outline-none`}
        />
      </div>
      {mode === 'text' && (
        <div className="flex justify-center gap-2" role="radiogroup" aria-label="Background">
          {(Object.keys(STORY_BGS) as StoryBg[]).map((b) => (
            <button
              key={b}
              role="radio"
              aria-checked={bg === b}
              aria-label={b}
              onClick={() => setBg(b)}
              className={`h-9 w-9 rounded-full ${STORY_BGS[b]} ${bg === b ? 'ring-4 ring-brand-300' : ''}`}
            />
          ))}
        </div>
      )}
      {busy && mode === 'media' && progress > 0 && (
        <div className="h-2 overflow-hidden rounded-full bg-sand-200">
          <div className="h-full bg-brand-600" style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      <Button className="w-full" busy={busy} onClick={share} disabled={mode === 'media' && !file}>
        Share to your story
      </Button>
      {audiences.length > 1 && (
        <SelectField label="Who can see this story?" value={audience} onChange={(e) => setAudience(e.target.value)}>
          {audiences.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </SelectField>
      )}
      <p className="text-center text-xs text-gray-600">
        {audience
          ? `Everyone ${audience === 'all' ? 'in all five towns' : `from ${townShortName(audience)}`} will see this story, friends or not. It disappears after 24 hours.`
          : 'Only your friends can see your story. It disappears after 24 hours.'}
      </p>
    </div>
  );
}
