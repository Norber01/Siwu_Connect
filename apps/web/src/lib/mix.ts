/**
 * Feed order, like other social apps (pure functions, no database access; unit-tested in mix.test.ts):
 * - New posts come first, newest at the top, until this phone has shown them on 2 refreshes.
 * - After that they join the rest, which is shuffled again on every refresh. Recent posts and posts with more
 *   reactions and comments are more likely to come near the top, but every post gets its turn.
 * - Officials' posts: new ones come first like any new post. Later, every 2 to 4 refreshes, one of them comes
 *   back to the top at random (a "spotlight").
 *
 * "A refresh" is each time the feed is loaded from the internet (opening the app, coming back to Home after a
 * while, tapping Home at the top of the page, after posting). Loads within 20 seconds count as one.
 */

/** What this phone remembers about the feed. */
export interface FeedMemory {
  /** Refresh number. */
  load: number;
  lastLoadAt: number;
  /** Post id → [refreshes it was shown as new, last refresh it was shown]. */
  seen: Record<string, [number, number]>;
  /** The refresh at which the next official post comes back to the top. */
  nextSpotlight: number;
  /** The official post brought back on refresh `spotlightLoad` (so every list in that refresh agrees). */
  spotlightId: string | null;
  spotlightLoad: number;
}

export const newMemory = (): FeedMemory => ({ load: 0, lastLoadAt: 0, seen: {}, nextSpotlight: 3, spotlightId: null, spotlightLoad: -1 });

/** New posts stay first for this many refreshes. */
export const FRESH_LOADS = 2;
/** Older posts never count as new (e.g. on a phone that just installed the app). */
export const FRESH_MAX_DAYS = 3;
/** Officials' posts may come back to the top for this long. */
export const SPOTLIGHT_MAX_DAYS = 30;
const LOAD_GAP_MS = 20_000;
const DAY = 86_400_000;

type Rankable = { id: string; createdAt: Date | null; reactionCount: number; commentCount: number };

/** Stable random number in [0, 1) for a post on one refresh. */
export function jitter(id: string, seed: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}

/** Starts a new refresh, unless one started in the last 20 seconds. Returns the refresh number. */
export function beginLoad(mem: FeedMemory, now = Date.now()): number {
  if (now - mem.lastLoadAt > LOAD_GAP_MS) {
    mem.load += 1;
    mem.lastLoadAt = now;
  }
  return mem.load;
}

/** The shuffle for a refresh: different every refresh, the same while it lasts. */
export const seedFor = (mem: FeedMemory) => (Math.imul(mem.load + 1, 2654435761) >>> 0) ^ 0x5157;

const age = (p: Rankable, now: number) => now - (p.createdAt?.getTime() ?? now); // a post being saved counts as brand new

/** Shown as new on fewer than 2 earlier refreshes (this refresh doesn't count against it), and not old. */
export function isFresh(p: Rankable, mem: FeedMemory, now = Date.now(), maxDays = FRESH_MAX_DAYS): boolean {
  if (age(p, now) >= maxDays * DAY) return false;
  const [count, last] = mem.seen[p.id] ?? [0, -1];
  return count - (last === mem.load ? 1 : 0) < FRESH_LOADS;
}

/** Remembers that these posts were shown as new on this refresh (once per refresh). */
export function markSeen(ids: string[], mem: FeedMemory): void {
  for (const id of ids) {
    const [count, last] = mem.seen[id] ?? [0, -1];
    if (last !== mem.load) mem.seen[id] = [count + 1, mem.load];
  }
  // Keep the memory small: forget the posts shown longest ago.
  const keys = Object.keys(mem.seen);
  if (keys.length > 600) {
    keys
      .sort((a, b) => mem.seen[a]![1] - mem.seen[b]![1])
      .slice(0, keys.length - 500)
      .forEach((k) => delete mem.seen[k]);
  }
}

/** How likely a post is to come near the top of the shuffle (1 = normal). */
function weight(p: Rankable, now: number): number {
  const days = age(p, now) / DAY;
  const engagement = Math.log2(1 + p.reactionCount + 2 * p.commentCount);
  return 1 + 0.6 * engagement + (days < 7 ? 1.5 : days < 30 ? 0.5 : 0);
}

/**
 * Orders one page of posts: new ones first (newest first), then a weighted shuffle of the rest. Marks the new ones
 * as shown when `mark` is true (a real refresh, not a page from the phone's cache).
 */
export function rankPosts<T extends Rankable>(posts: T[], mem: FeedMemory, now = Date.now(), mark = true): T[] {
  const seed = seedFor(mem);
  const fresh = posts.filter((p) => isFresh(p, mem, now)).sort((a, b) => age(a, now) - age(b, now));
  const freshIds = new Set(fresh.map((p) => p.id));
  const rest = posts
    .filter((p) => !freshIds.has(p.id))
    // Weighted shuffle: each post draws a random number, raised to 1/weight, so heavier posts tend to draw higher.
    .map((p) => ({ p, k: Math.pow(Math.max(jitter(p.id, seed), 1e-9), 1 / weight(p, now)) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.p);
  if (mark) markSeen([...freshIds], mem);
  return [...fresh, ...rest];
}

/**
 * Every 2 to 4 refreshes, one official post (not new any more, from the last 30 days) comes back to the top.
 * Returns its id, or null. The same answer for the whole refresh.
 */
export function pickSpotlight(officials: Rankable[], mem: FeedMemory, now = Date.now()): string | null {
  if (mem.spotlightLoad === mem.load) return mem.spotlightId;
  if (mem.load < mem.nextSpotlight) return null;
  let pool = officials.filter((p) => !isFresh(p, mem, now) && age(p, now) < SPOTLIGHT_MAX_DAYS * DAY);
  if (pool.length > 1) pool = pool.filter((p) => p.id !== mem.spotlightId); // not the same one twice in a row
  if (!pool.length) return null;
  const seed = seedFor(mem);
  const pick = pool.reduce((best, p) => (jitter(p.id, seed) > jitter(best.id, seed) ? p : best));
  mem.spotlightId = pick.id;
  mem.spotlightLoad = mem.load;
  mem.nextSpotlight = mem.load + 2 + Math.floor(jitter('next', seed) * 3); // 2, 3 or 4 refreshes from now
  return pick.id;
}

// ---------------- the phone's memory ----------------

const KEY = 'siwu.feedMemory.v1';
let memory: FeedMemory | null = null;

/** This phone's feed memory (kept in the browser's storage; works without it, forgetting on restart). */
export function feedMemory(): FeedMemory {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    memory = raw ? { ...newMemory(), ...(JSON.parse(raw) as Partial<FeedMemory>) } : newMemory();
  } catch {
    memory = newMemory();
  }
  return memory;
}

export function saveFeedMemory(): void {
  try {
    if (memory) localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // private window or storage full: the order still works for this visit
  }
}
