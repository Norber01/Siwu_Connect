/**
 * Classic preview (founder's "real formats" mockups 5 and 6): a Videos page with tiles, and a town's photos in a
 * grid where each photo keeps its own shape. Reads the same posts as the videos viewer and the town feed (40 posts
 * per source per page), so no extra database indexes.
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import { where } from 'firebase/firestore';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isTownId, townName, townShortName } from '@siwu/shared';
import { useMe } from '../auth/AuthProvider';
import { TownChips } from '../components/TownChips';
import { Button, EmptyState, ErrorState, PageHeader, PageSpinner } from '../components/ui';
import { useProfileById } from '../lib/hooks';
import type { MediaItem } from '../lib/ops';
import type { Post } from '../lib/types';
import { friendlyError } from '../lib/util';
import { useCanSeePost } from '../lib/visibility';
import { type Cursor, type VideoCursor, fetchVideoPage, readPage } from './videos';
import { useState } from 'react';

function Who({ uid, townId }: { uid: string; townId: string }) {
  const { data: author } = useProfileById(uid);
  return (
    <span className="block min-w-0">
      <span className="block truncate text-[12px] font-bold">{author?.displayName ?? '…'}</span>
      <span className="block truncate text-[11px] opacity-85">{townShortName(townId)}</span>
    </span>
  );
}

/** A video tile: the cover picture (or the first frame), the name and town at the bottom; a tap plays it full screen. */
function VideoTile({ post, tall }: { post: Post; tall: boolean }) {
  const m = post.media.find((x) => x.type === 'video')!;
  return (
    <Link
      to={`/videos?start=${post.id}`}
      aria-label={`Play video${post.text ? `: ${post.text.slice(0, 60)}` : ''}`}
      className="relative block overflow-hidden rounded-2xl bg-black"
      style={{ aspectRatio: tall ? '9 / 15' : '16 / 11' }}
    >
      {m.posterUrl ? (
        <img src={m.posterUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      ) : (
        <video src={`${m.lowUrl ?? m.url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      )}
      <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="ml-0.5 h-3.5 w-3.5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
      </span>
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2.5 pb-2 pt-8 text-white">
        <Who uid={post.authorId} townId={post.townId} />
      </span>
    </Link>
  );
}

const isTall = (m: MediaItem) => (m.width && m.height ? m.height > m.width : true);

export function VideoGridPage() {
  const { profile } = useMe();
  const [mine, setMine] = useState(false);
  const q = useInfiniteQuery({
    queryKey: ['videoGrid', profile.hometownId],
    initialPageParam: { all: null, town: null } as VideoCursor,
    queryFn: ({ pageParam }) => fetchVideoPage(profile.hometownId, pageParam),
    getNextPageParam: (last) => last.cursor ?? undefined,
    staleTime: 60_000,
  });
  if (q.isPending) return <PageSpinner />;
  if (q.isError) return <ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} />;
  const posts = q.data.pages.flatMap((p) => p.items).filter((p) => !mine || p.townId === profile.hometownId);
  const video = (p: Post) => p.media.find((m) => m.type === 'video')!;
  const tall = posts.filter((p) => isTall(video(p)));
  const wide = posts.filter((p) => !isTall(video(p)));
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold ${on ? 'bg-brand-900 text-white' : 'bg-sand-100 text-gray-700 dark:bg-white/10 dark:text-white/80'}`}>
      {label}
    </button>
  );
  return (
    <div>
      <PageHeader title="Videos" />
      <div className="mb-3 flex gap-2">
        {chip(!mine, 'For you', () => setMine(false))}
        {chip(mine, 'My town', () => setMine(true))}
      </div>
      {!posts.length && <EmptyState title="No videos yet" icon="play">Videos people post will appear here.</EmptyState>}
      {tall.length > 0 && (
        <section aria-label="Short videos" className="mb-4">
          <h2 className="mb-2 text-[12px] font-extrabold uppercase tracking-wide text-gray-500">Short videos</h2>
          <div className="grid grid-cols-2 gap-2">
            {tall.map((p) => (
              <VideoTile key={p.id} post={p} tall />
            ))}
          </div>
        </section>
      )}
      {wide.length > 0 && (
        <section aria-label="Longer videos" className="mb-4">
          <h2 className="mb-2 text-[12px] font-extrabold uppercase tracking-wide text-gray-500">Longer videos</h2>
          <div className="grid grid-cols-2 gap-2">
            {wide.map((p) => (
              <VideoTile key={p.id} post={p} tall={false} />
            ))}
          </div>
        </section>
      )}
      {q.hasNextPage && (
        <Button variant="secondary" className="w-full" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
          {q.isFetchingNextPage ? 'Loading…' : 'Show more videos'}
        </Button>
      )}
    </div>
  );
}

/** One town's photos, newest first, two columns; each photo keeps its own shape. A tap opens the post. */
export function TownPhotosPage() {
  const { townId = '' } = useParams();
  const navigate = useNavigate();
  const canSee = useCanSeePost();
  const q = useInfiniteQuery({
    queryKey: ['townPhotos', townId],
    enabled: isTownId(townId),
    initialPageParam: null as Cursor,
    queryFn: async ({ pageParam }) => {
      const r = await readPage([where('townId', '==', townId), where('status', '==', 'published')], pageParam);
      return { items: r.posts, next: r.next };
    },
    getNextPageParam: (last) => (last.next === 'end' ? undefined : last.next),
    staleTime: 60_000,
  });
  if (!isTownId(townId)) return <EmptyState title="Town not found" icon="towns">Choose one of the five towns.</EmptyState>;
  const header = (
    <>
      <PageHeader title={`${townName(townId)} photos`} back />
      <div className="mb-3">
        <TownChips variant="towns" includeAll={false} value={townId} onChange={(v) => navigate(`/towns/${v}/photos`, { replace: true })} />
      </div>
    </>
  );
  if (q.isPending) return (<>{header}<PageSpinner /></>);
  if (q.isError) return (<>{header}<ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} /></>);
  const photos = q.data.pages
    .flatMap((p) => p.items)
    .filter((p) => canSee(p))
    .flatMap((p) => p.media.filter((m) => m.type === 'image').map((m, i) => ({ post: p, m, key: `${p.id}-${i}` })));
  return (
    <div>
      {header}
      {!photos.length && <EmptyState title={`No photos from ${townName(townId)} yet`} icon="camera">Photos posted in this town will appear here.</EmptyState>}
      <div className="columns-2 gap-2">
        {photos.map(({ post, m, key }) => (
          <Link key={key} to={`/p/${post.id}`} className="mb-3 block break-inside-avoid">
            <img
              src={m.thumbUrl ?? m.url}
              alt={post.text ? post.text.slice(0, 80) : 'Photo'}
              loading="lazy"
              decoding="async"
              width={m.width}
              height={m.height}
              style={m.width && m.height ? { aspectRatio: `${m.width} / ${m.height}` } : undefined}
              className="block w-full rounded-2xl bg-sand-100 object-cover"
            />
            {post.text && <span className="mt-1 block truncate px-1 text-[12px] text-gray-700 dark:text-white/80">{post.text}</span>}
          </Link>
        ))}
      </div>
      {q.hasNextPage && (
        <Button variant="secondary" className="w-full" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
          {q.isFetchingNextPage ? 'Loading…' : 'Show more photos'}
        </Button>
      )}
    </div>
  );
}
