import { describe, expect, it } from 'vitest';
import { beginLoad, isFresh, newMemory, pickSpotlight, rankPosts } from './mix';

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

  it('keeps every post, and stays the same within one refresh', () => {
    const mem = newMemory();
    refresh(mem, 1);
    const a = rankPosts(old, mem, now).map((p) => p.id);
    const b = rankPosts(old, mem, now).map((p) => p.id);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual(old.map((p) => p.id).sort());
  });

  it('shows a new post first for 2 refreshes, then mixes it in', () => {
    const mem = newMemory();
    const posts = [...old, post('new', 1)];
    refresh(mem, 1);
    expect(rankPosts(posts, mem, now)[0]!.id).toBe('new');
    refresh(mem, 2);
    expect(rankPosts(posts, mem, now)[0]!.id).toBe('new');
    refresh(mem, 3);
    expect(isFresh(posts.at(-1)!, mem, now)).toBe(false);
    // From now on it's in the shuffle: not always first.
    const firsts = new Set<string>();
    for (let i = 4; i < 14; i++) {
      refresh(mem, i);
      firsts.add(rankPosts(posts, mem, now)[0]!.id);
    }
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('two lists in the same refresh (or loads seconds apart) count once', () => {
    const mem = newMemory();
    const posts = [post('new', 1), ...old];
    beginLoad(mem, now);
    rankPosts(posts, mem, now);
    beginLoad(mem, now + 5_000); // the second list, a few seconds later
    rankPosts(posts, mem, now);
    expect(mem.seen.new).toEqual([1, 1]);
  });

  it('old posts are never "new", even on a phone that never saw them', () => {
    const mem = newMemory();
    refresh(mem, 1);
    expect(isFresh(post('x', 24 * 4), mem, now)).toBe(false);
  });

  it('shuffles the rest differently on each refresh, favouring popular and recent posts', () => {
    const mem = newMemory();
    const posts = [post('popular', 200, 40, 20), ...Array.from({ length: 9 }, (_, i) => post(`q${i}`, 200 + i))];
    const orders = new Set<string>();
    let popularTop3 = 0;
    for (let i = 1; i <= 40; i++) {
      refresh(mem, i);
      const ids = rankPosts(posts, mem, now).map((p) => p.id);
      orders.add(ids.join());
      if (ids.indexOf('popular') < 3) popularTop3++;
    }
    expect(orders.size).toBeGreaterThan(10);
    expect(popularTop3).toBeGreaterThan(40 * 0.3); // 3 of 10 places by chance; it gets them far more often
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
