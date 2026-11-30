/** Feed mixing: pure functions, no database access (unit-tested in mix.test.ts). */

/** A new mix each time the app is opened (kept while it stays open, so the feed doesn't jump around). */
export function feedSeed(): number {
  const g = globalThis as { __siwuFeedSeed?: number };
  if (g.__siwuFeedSeed === undefined) g.__siwuFeedSeed = Math.floor(Math.random() * 2 ** 31);
  return g.__siwuFeedSeed;
}

/** Stable random number in [0, 1) for a post within this visit. */
function jitter(id: string, seed: number): number {
  let h = seed ^ 0x9e3779b9;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return (Math.imul(h, 0xc2b2ae35) >>> 0) / 2 ** 32;
}

/** Posts newer than this are shown first, newest at the top. */
export const RECENT_HOURS = 24;

/**
 * Feed order: posts from the last day come first, newest first; older posts follow in a shuffle that changes
 * each visit (stable while the app stays open).
 */
export function mixPosts<T extends { id: string; createdAt: Date | null; reactionCount: number; commentCount: number }>(
  posts: T[],
  seed = feedSeed(),
  now = Date.now(),
): T[] {
  const time = (p: T) => p.createdAt?.getTime() ?? now; // a post being saved right now counts as newest
  const recent = posts.filter((p) => now - time(p) < RECENT_HOURS * 3_600_000).sort((a, b) => time(b) - time(a));
  const older = posts
    .filter((p) => now - time(p) >= RECENT_HOURS * 3_600_000)
    .map((p) => ({ p, s: jitter(p.id, seed) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p);
  return [...recent, ...older];
}
