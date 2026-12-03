import { describe, expect, it } from 'vitest';
import { beginLoad, markViewed, newMemory, pickSpotlight, rankPosts, score } from './mix';

const now = Date.parse('2026-12-02T12:00:00Z');
const post = (id: string, hoursAgo: number, reactionCount = 0, commentCount = 0) => ({
  id,
  createdAt: new Date(now - hoursAgo * 3_600_000),
  reactionCount,
  commentCount,
});
/** One refresh, a minute after the last. */
const refresh = (mem: ReturnType<typeof newMemory>, i: number) => beginLoad(mem, now + i * 60_000);

describe('feed order', () => {
  const old = Array.from({ length: 10 }, (_, i) => post(`o${i}`, 100 + i * 10, i % 3, i % 2));

  const ids = (xs: { id: string }[]) => xs.map((p) => p.id);

  it('keeps every post and is the same every time for the same phone', () => {
    const mem = newMemory();
    markViewed(mem, 'o3', now);
    const a = ids(rankPosts(old, mem, now));
    expect(ids(rankPosts(old, mem, now))).toEqual(a);
    expect([...a].sort()).toEqual(ids(old).sort());
  });

  it('posts not seen yet come first, newest first; seen ones go below, however new', () => {
    const mem = newMemory();
    const posts = [...old, post('new', 1), post('newer', 0.5)];
    expect(ids(rankPosts(posts, mem, now)).slice(0, 3)).toEqual(['newer', 'new', 'o0']); // nothing seen: newest first
    markViewed(mem, 'newer', now);
    markViewed(mem, 'new', now);
    const order = ids(rankPosts(posts, mem, now));
    expect(order.slice(0, 10).sort()).toEqual(ids(old).sort()); // the unseen ones first
    expect(order.slice(10)).toEqual(['newer', 'new']); // then the seen ones, newest best
  });

  it('among seen posts, newer wins unless the older one is clearly more popular', () => {
    const a = post('a', 24); // yesterday, no reactions
    expect(score(a, now)).toBeGreaterThan(score(post('b', 48, 2), now)); // a day older, 2 reactions: still below
    expect(score(post('c', 48, 20, 5), now)).toBeGreaterThan(score(a, now)); // a day older but very popular: above
    expect(score(a, now)).toBeGreaterThan(score(post('d', 24 * 14, 50, 20), now)); // old posts don't come back
  });

  it("friends' posts and your own town's get a small boost", () => {
    const viewer = { friends: new Set(['f']), townId: 'todzi' };
    const base = score({ ...post('x', 24), authorId: 'z', townId: 'sokpo' }, now, viewer);
    expect(score({ ...post('x', 24), authorId: 'f', townId: 'sokpo' }, now, viewer)).toBeGreaterThan(base);
    expect(score({ ...post('x', 24), authorId: 'z', townId: 'todzi' }, now, viewer)).toBeGreaterThan(base);
    // a small boost: a friend's post from 3 days ago stays below a stranger's from yesterday
    expect(score({ ...post('x', 72), authorId: 'f', townId: 'todzi' }, now, viewer)).toBeLessThan(base);
  });

  it('remembers what was seen without growing forever', () => {
    const mem = newMemory();
    expect(markViewed(mem, 'p', now)).toBe(true);
    expect(markViewed(mem, 'p', now + 1)).toBe(false);
    for (let i = 0; i < 1100; i++) markViewed(mem, `x${i}`, now + i);
    expect(Object.keys(mem.viewed).length).toBeLessThanOrEqual(1000);
    expect(mem.viewed.x1099).toBeDefined();
  });

  it('brings an official post back to the top every 2 to 4 refreshes', () => {
    const mem = newMemory();
    const officials = [post('a', 100), post('b', 120), post('c', 140)]; // already shown as new
    const hits: number[] = [];
    for (let i = 1; i <= 30; i++) {
      const load = refresh(mem, i);
      const id = pickSpotlight(officials, mem, now);
      expect(pickSpotlight(officials, mem, now)).toBe(id); // the same answer for the whole refresh
      if (id) hits.push(load);
    }
    expect(hits.length).toBeGreaterThan(5);
    for (let i = 1; i < hits.length; i++) {
      const gap = hits[i]! - hits[i - 1]!;
      expect(gap).toBeGreaterThanOrEqual(2);
      expect(gap).toBeLessThanOrEqual(4);
    }
  });

  it('does not bring back an official post that is still new, or one older than a month', () => {
    const mem = newMemory();
    mem.nextSpotlight = 1;
    refresh(mem, 1);
    expect(pickSpotlight([post('fresh', 2), post('ancient', 24 * 40)], mem, now)).toBeNull();
  });
});
