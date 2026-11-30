import { describe, expect, it } from 'vitest';
import { mixPosts } from './mix';

const now = Date.parse('2026-11-24T12:00:00Z');
const post = (id: string, hoursAgo: number, reactionCount = 0, commentCount = 0) => ({
  id,
  createdAt: new Date(now - hoursAgo * 3_600_000),
  reactionCount,
  commentCount,
});

describe('feed mixing', () => {
  const posts = Array.from({ length: 12 }, (_, i) => post(`p${i}`, i * 2, i % 3, i % 2));

  it('is stable for one visit and keeps every post', () => {
    expect(mixPosts(posts, 1, now).map((p) => p.id)).toEqual(mixPosts(posts, 1, now).map((p) => p.id));
    expect(mixPosts(posts, 7, now).map((p) => p.id).sort()).toEqual(posts.map((p) => p.id).sort());
  });

  it('shows the last day newest first, then older posts shuffled', () => {
    const mixed = mixPosts(posts, 3, now).map((p) => p.id);
    // p0..p11 are 0, 2, 4 … 22 hours old: all recent, so newest first.
    expect(mixed).toEqual(posts.map((p) => p.id));
    const old = Array.from({ length: 8 }, (_, i) => post(`o${i}`, 30 + i * 5));
    const withOld = mixPosts([...old, post('new2', 2), post('new1', 1)], 9, now).map((p) => p.id);
    expect(withOld.slice(0, 2)).toEqual(['new1', 'new2']);
    const orders = new Set([1, 2, 3, 4, 5].map((seed) => mixPosts(old, seed, now).map((p) => p.id).join(',')));
    expect(orders.size).toBeGreaterThan(1);
  });
});
