import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { type Feed, type FeedOrder, fetchFeedPage, fetchMyLikes, fetchProfile } from './queries';
import { currentFriendIds } from './friends';
import type { Viewer } from './mix';

// ---------------- "For you" or "Latest" (remembered on this phone) ----------------
const ORDER_KEY = 'siwu.feedOrder';
const orderListeners = new Set<() => void>();
function readOrder(): FeedOrder {
  try {
    return localStorage.getItem(ORDER_KEY) === 'latest' ? 'latest' : 'top';
  } catch {
    return 'top';
  }
}
let order: FeedOrder = readOrder();
export function setFeedOrder(o: FeedOrder) {
  order = o;
  try {
    localStorage.setItem(ORDER_KEY, o);
  } catch {
    // private window: remembered for this visit only
  }
  orderListeners.forEach((l) => l());
}
export function useFeedOrder(): FeedOrder {
  return useSyncExternalStore(
    (cb) => {
      orderListeners.add(cb);
      return () => orderListeners.delete(cb);
    },
    () => order,
  );
}

/** Author profiles are cached for 5 minutes, so a feed costs at most one read per distinct author. */
export function useProfileById(uid: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', uid],
    queryFn: () => fetchProfile(uid!),
    enabled: !!uid,
    staleTime: 5 * 60_000,
  });
}

export function feedKey(feed: Feed, o: FeedOrder = 'top'): unknown[] {
  if (feed.kind === 'author') return ['feed', 'author', feed.uid];
  if (feed.kind === 'town') return ['feed', 'town', feed.townId, o];
  return ['feed', 'akpafu', o];
}

/** The first page as saved on this phone last time (no network), shown while fresh posts load. */
function useCachedFirstPage(feed: Feed, uid: string | undefined, o: FeedOrder, viewer: () => Viewer) {
  return useQuery({
    queryKey: ['feedCache', ...feedKey(feed, o)],
    queryFn: async () => {
      const page = await fetchFeedPage(feed, null, true, o, viewer());
      if (!page.items.length) return null;
      const liked = uid ? await fetchMyLikes(uid, page.items.map((p) => p.id), true).catch(() => new Map<string, string>()) : new Map<string, string>();
      return { ...page, cursor: null, liked };
    },
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
}

export function useFeed(feed: Feed) {
  const { user, profile } = useAuth();
  const o = useFeedOrder();
  const viewer = (): Viewer => ({ friends: currentFriendIds(), townId: profile?.hometownId ?? null });
  const cached = useCachedFirstPage(feed, user?.uid, o, viewer);
  return useInfiniteQuery({
    placeholderData: cached.data ? { pages: [cached.data], pageParams: [null] } : undefined,
    queryKey: feedKey(feed, o),
    initialPageParam: null as Awaited<ReturnType<typeof fetchFeedPage>>['cursor'],
    queryFn: async ({ pageParam }) => {
      const page = await fetchFeedPage(feed, pageParam, false, o, viewer());
      // Your own post from the last 15 minutes stays on top, so you can see it after posting.
      if (user && !pageParam) {
        const recentMine = (p: (typeof page.items)[number]) =>
          p.authorId === user.uid && Date.now() - (p.createdAt?.getTime() ?? Date.now()) < 15 * 60_000;
        page.items = [...page.items.filter(recentMine), ...page.items.filter((p) => !recentMine(p))];
      }
      const liked = user ? await fetchMyLikes(user.uid, page.items.map((p) => p.id)) : new Map<string, string>();
      return { ...page, liked };
    },
    getNextPageParam: (last) => last.cursor ?? undefined,
    staleTime: 30_000,
  });
}

/** Refreshes every list that may contain posts after a change. */
export function useInvalidatePosts() {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['feed'] });
    void qc.invalidateQueries({ queryKey: ['pinned'] });
    void qc.invalidateQueries({ queryKey: ['post'] });
    void qc.invalidateQueries({ queryKey: ['postPage'] });
    void qc.invalidateQueries({ queryKey: ['search'] });
  }, [qc]);
}
