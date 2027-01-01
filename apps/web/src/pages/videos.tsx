import { CardCaption } from '../components/PostCard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { type DocumentSnapshot, type QueryConstraint, collection, getDocs, limit, orderBy, query, startAfter, where } from 'firebase/firestore';
import { useMe } from '../auth/AuthProvider';
import { CommentsSheet } from '../components/Comments';
import { Icon } from '../components/Icon';
import { slowConnection } from '../components/media';
import { useToast } from '../components/Toast';
import { Avatar } from '../components/ui';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useBookmarks } from '../lib/bookmarks';
import { db } from '../lib/firebase';
import { goBack } from '../lib/back';
import { useProfileById } from '../lib/hooks';
import { createPost, setBookmark, setLike } from '../lib/ops';
import { fetchMyLikes, fetchPost } from '../lib/queries';
import { type Post, toPost } from '../lib/types';
import { friendlyError } from '../lib/util';
import { useNewLook } from '../lib/look';
import { townShortName } from '@siwu/shared';

export type Cursor = DocumentSnapshot | null | 'end';
export interface VideoCursor {
  all: Cursor;
  town: Cursor;
}

/** One page of posts from one source (All Akpafu, or my town), newest first. */
export async function readPage(constraints: QueryConstraint[], cursor: Cursor): Promise<{ posts: Post[]; next: Cursor }> {
  if (cursor === 'end') return { posts: [], next: 'end' };
  const snap = await getDocs(query(collection(db, 'posts'), ...constraints, orderBy('createdAt', 'desc'), limit(40), ...(cursor ? [startAfter(cursor)] : [])));
  return { posts: snap.docs.map(toPost), next: snap.docs.length === 40 ? snap.docs[snap.docs.length - 1]! : 'end' };
}

/** A new random order every time (Fisher–Yates). */
function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Videos for all of Akpafu plus my town's own videos (posts without a video are skipped), shuffled: each time the
 * videos load (opening, refreshing) they come in a new order, not newest first.
 */
export async function fetchVideoPage(townId: string, c: VideoCursor): Promise<{ items: Post[]; cursor: VideoCursor | null }> {
  const [all, town] = await Promise.all([
    readPage([where('visibility', '==', 'akpafu'), where('status', '==', 'published')], c.all),
    readPage([where('townId', '==', townId), where('status', '==', 'published')], c.town),
  ]);
  const seen = new Set<string>();
  const items = [...all.posts, ...town.posts]
    .filter((p) => p.media.some((m) => m.type === 'video') && !seen.has(p.id) && seen.add(p.id));
  const cursor = all.next === 'end' && town.next === 'end' ? null : { all: all.next, town: town.next };
  return { items: shuffle(items), cursor };
}

/**
 * Full-screen videos, like Reels: swipe up for the next one, down for the previous one. The video on screen plays
 * (muted until you tap the speaker); the next one is loaded in advance; the rest wait.
 */
export function VideosPage() {
  const { user, profile } = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const startId = params.get('start');
  const start = useQuery({ queryKey: ['post', startId], queryFn: () => fetchPost(startId!), enabled: !!startId });
  const pages = useInfiniteQuery({
    queryKey: ['videos', profile.hometownId],
    queryFn: ({ pageParam }) => fetchVideoPage(profile.hometownId, pageParam),
    initialPageParam: { all: null, town: null } as VideoCursor,
    getNextPageParam: (last) => last.cursor,
    // A fresh shuffle each visit, and never a reshuffle while watching (the order must not jump mid-video).
    gcTime: 0,
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
  const fromFeed = (pages.data?.pages ?? []).flatMap((p) => p.items);
  const first = start.data && start.data.media.some((m) => m.type === 'video') ? [start.data] : [];
  const posts = [...first, ...fromFeed.filter((p) => p.id !== first[0]?.id)];

  const likes = useQuery({
    queryKey: ['videoLikes', posts.map((p) => p.id).sort().join(',')],
    queryFn: () => fetchMyLikes(user.uid, posts.map((p) => p.id)),
    enabled: posts.length > 0,
  });

  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);

  // Keep loading while there are few videos (a page of posts may hold only one or two).
  useEffect(() => {
    if (pages.hasNextPage && !pages.isFetchingNextPage && active >= posts.length - 3) void pages.fetchNextPage();
  }, [active, posts.length, pages]);

  // Fill the screen; no page scrolling behind.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const loading = pages.isPending || (!!startId && start.isPending);

  return (
    <div className="fixed inset-0 z-50 bg-black text-white" role="region" aria-label="Videos">
      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-[calc(10px+env(safe-area-inset-top))]">
        <button type="button" onClick={() => goBack(navigate)} className="rounded-full p-2 hover:bg-white/10 v2:rounded-2xl v2:bg-white/20 v2:p-2.5 v2:backdrop-blur-md" aria-label="Close videos">
          <Icon name="back" className="h-6 w-6" />
        </button>
        <p className="text-lg font-black">Videos</p>
        <button type="button" onClick={() => setMuted((m) => !m)} className="rounded-full p-2 text-xl hover:bg-white/10 v2:rounded-2xl v2:bg-white/20 v2:px-2.5 v2:py-1.5 v2:backdrop-blur-md" aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>
          {muted ? '🔇' : '🔊'}
        </button>
      </div>

      {loading ? (
        <div className="flex h-full items-center justify-center text-white/80">Loading videos…</div>
      ) : posts.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="text-lg font-bold">No videos yet</p>
          <p className="text-sm text-white/75">Videos for all of Akpafu and from your town appear here. Share one from Create → Post → Record video.</p>
        </div>
      ) : (
        <div className="h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain [scrollbar-width:none]">
          {posts.map((p, i) => (
            <VideoSlide
              key={p.id}
              post={p}
              index={i}
              active={i === active}
              near={Math.abs(i - active) <= 1}
              muted={muted}
              liked={likes.data?.get(p.id) ?? null}
              onVisible={setActive}
              onComments={() => setCommentsFor(p)}
            />
          ))}
          {pages.isFetchingNextPage && <div className="flex h-24 items-center justify-center text-sm text-white/70">Loading more…</div>}
        </div>
      )}
      {commentsFor && <CommentsSheet post={commentsFor} onClose={() => setCommentsFor(null)} />}
    </div>
  );
}

function VideoSlide({
  post,
  index,
  active,
  near,
  muted,
  liked: initialLiked,
  onVisible,
  onComments,
}: {
  post: Post;
  index: number;
  active: boolean;
  near: boolean;
  muted: boolean;
  liked: string | null;
  onVisible: (i: number) => void;
  onComments: () => void;
}) {
  const { user, profile } = useMe();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [liked, setLiked] = useState(!!initialLiked);
  const [likes, setLikes] = useState(post.reactionCount);
  const saved = useBookmarks().has(post.id);
  const { data: author } = useProfileById(post.authorId);
  const m = post.media.find((x) => x.type === 'video')!;
  const nl = useNewLook();
  const [progress, setProgress] = useState(0);
  useEffect(() => setLiked(!!initialLiked), [initialLiked]);

  // Which slide is on screen.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e && e.intersectionRatio > 0.6 && onVisible(index), { threshold: [0.6] });
    io.observe(el);
    return () => io.disconnect();
  }, [index, onVisible]);

  // Only the slide on screen plays; it starts from the beginning each time you come to it.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (active) {
      setPaused(false);
      void v.play().catch(() => setPaused(true));
    } else {
      v.pause();
      if (v.currentTime > 0) v.currentTime = 0;
    }
  }, [active, near]);

  const togglePlay = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      setPaused(false);
    } else {
      v.pause();
      setPaused(true);
    }
  }, []);

  const like = async () => {
    const next = !liked;
    setLiked(next);
    setLikes((n) => n + (next ? 1 : -1));
    try {
      await setLike(db, user.uid, post, next);
    } catch (e) {
      setLiked(!next);
      setLikes((n) => n + (next ? -1 : 1));
      toast(friendlyError(e), 'error');
    }
  };
  const repost = async () => {
    try {
      await createPost(db, user.uid, { townId: profile.hometownId as never, text: '', visibility: 'akpafu' }, [], { quoteOf: { id: post.quoteOf ?? post.id, authorId: post.authorId } });
      toast('Reposted 🔁');
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };
  const share = async () => {
    const url = `${window.location.origin}/p/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Siwu Connect', text: post.text.slice(0, 100), url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copied.');
      }
    } catch {
      // cancelled
    }
  };
  const save = () =>
    void setBookmark(db, user.uid, post.id, !saved)
      .then(() => toast(saved ? 'Removed from saved.' : 'Saved 🔖'))
      .catch((e) => toast(friendlyError(e), 'error'));

  const action = 'flex flex-col items-center gap-0.5 text-xs font-bold drop-shadow';
  return (
    <div ref={box} className="relative h-[100dvh] w-full snap-start snap-always" aria-label="Video">
      <video
        ref={video}
        data-full={m.url}
        src={near ? (m.lowUrl && slowConnection() ? m.lowUrl : m.url) : undefined}
        poster={m.posterUrl ?? undefined}
        muted={muted}
        loop
        playsInline
        preload={near ? 'auto' : 'none'}
        onClick={togglePlay}
        onTimeUpdate={nl ? (e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0) : undefined}
        className="h-full w-full bg-black object-contain"
      />
      {paused && (
        <button type="button" onClick={togglePlay} aria-label="Play" className="absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/40 p-5 text-5xl leading-none">▶</span>
        </button>
      )}

      {/* Actions, on the right like Reels */}
      <div
        className={`absolute right-3 z-10 flex flex-col items-center gap-5 ${
          nl ? 'bottom-[calc(190px+env(safe-area-inset-bottom))] rounded-full bg-white/15 px-2 py-4 backdrop-blur-md' : 'bottom-[calc(96px+env(safe-area-inset-bottom))]'
        }`}
      >
        <button type="button" onClick={() => void like()} className={action} aria-pressed={liked} aria-label={liked ? 'Unlike' : 'Like'}>
          <Icon name="heart" filled={liked} className={`h-8 w-8 v2:h-7 v2:w-7 ${liked ? 'text-pink-500' : ''}`} />
          {likes > 0 && likes}
        </button>
        <button type="button" onClick={onComments} className={action} aria-label="Comments">
          <Icon name="comment" className="h-8 w-8 v2:h-7 v2:w-7" />
          {post.commentCount > 0 && post.commentCount}
        </button>
        <button type="button" onClick={() => void repost()} className={action} aria-label="Repost">
          <Icon name="repeat" className="h-8 w-8 v2:h-7 v2:w-7" />
        </button>
        <button type="button" onClick={() => void share()} className={action} aria-label="Share">
          <Icon name="share" className="h-8 w-8 v2:h-7 v2:w-7" />
        </button>
        <button type="button" onClick={save} className={action} aria-pressed={saved} aria-label={saved ? 'Remove from saved' : 'Save'}>
          <Icon name="bookmark" filled={saved} className="h-8 w-8 v2:h-7 v2:w-7" />
        </button>
      </div>

      {/* Who posted it, and the text */}
      {nl ? (
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-4 pb-[calc(18px+env(safe-area-inset-bottom))] pt-16">
          <div className="pr-16">
            {author && (
              <Link to={`/u/${author.username}`} className="flex items-center gap-2.5">
                <span className="rounded-full ring-2 ring-gold-400">
                  <Avatar url={author.photoUrl} name={author.displayName} size={40} />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 font-bold">
                    <span className="truncate">{author.displayName}</span>
                    {(author.verified || author.official) && <VerifiedBadge gold={!!author.official} className="h-4 w-4" />}
                  </span>
                  <span className="block text-xs text-white/80">From {townShortName(author.hometownId)}</span>
                </span>
              </Link>
            )}
            {post.text && (
              <div className="-mx-1.5 mt-2">
                <CardCaption text={post.text} full={false} />
              </div>
            )}
          </div>
          <div className="mt-3 h-[3px] overflow-hidden rounded-full bg-white/30" aria-hidden="true">
            <div className="h-full rounded-full bg-white transition-[width] duration-300 ease-linear" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <button
            type="button"
            onClick={onComments}
            className="mt-3 flex h-12 w-full items-center gap-2.5 rounded-full bg-white pl-4 pr-1.5 text-left text-sm text-gray-500"
          >
            <Icon name="comment" className="h-5 w-5" />
            <span className="flex-1">Add a comment…</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-white">
              <Icon name="forward" className="h-4 w-4" />
            </span>
          </button>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 to-transparent px-4 pb-[calc(20px+env(safe-area-inset-bottom))] pr-20 pt-12">
          {author && (
            <Link to={`/u/${author.username}`} className="flex items-center gap-2 font-bold">
              <Avatar url={author.photoUrl} name={author.displayName} size={36} />
              <span className="truncate">{author.displayName}</span>
              {(author.verified || author.official) && <VerifiedBadge gold={!!author.official} className="h-4 w-4" />}
            </Link>
          )}
          {post.text && (
            <div className="-mx-1.5 mt-2">
              <CardCaption text={post.text} full={false} />
            </div>
          )}
          <Link to={`/p/${post.id}`} className="mt-1 inline-block text-xs font-semibold text-white/75 underline">
            Open post
          </Link>
        </div>
      )}
    </div>
  );
}
