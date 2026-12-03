/**
 * Feed order, like other social apps (pure functions, no database access; unit-tested in mix.test.ts):
 * - Posts you have not seen yet come first, newest at the top. A post counts as seen once it has been on your
 *   screen for about a second (not just because the app was opened).
 * - Posts you have seen go below them, ordered by a score: newer is better, and reactions and comments help,
 *   so an older post only rises above a newer one when it is clearly more popular. Friends' posts and posts
 *   from your own town get a small boost. No random shuffle, and old posts never come back to the top.
 * - "Latest" (a switch above the feed) is plain newest first.
 * - Officials' posts above the feed: new ones come first until shown on 2 refreshes; later, every 2 to 4
 *   refreshes, one of them comes back to the top at random (a "spotlight").
 *
 * "A refresh" is each time the feed is loaded from the internet. Loads within 20 seconds count as one.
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
  /** Post id → when it was first on this phone's screen (ms). */
  viewed: Record<string, number>;
}

export const newMemory = (): FeedMemory => ({ load: 0, lastLoadAt: 0, seen: {}, nextSpotlight: 3, spotlightId: null, spotlightLoad: -1, viewed: {} });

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

/** Who is looking: their friends and hometown give a small boost. */
export interface Viewer {
  friends: ReadonlySet<string>;
  townId: string | null;
}

type Scorable = Rankable & { authorId?: string; townId?: string };

/** Score for posts already seen: newer is better; reactions and comments help; friends and your town a little. */
export function score(p: Scorable, now: number, viewer?: Viewer): number {
  const hours = age(p, now) / 3_600_000;
  const engagement = 1 + 0.4 * Math.log2(1 + p.reactionCount + 2 * p.commentCount);
  const boost = (p.authorId && viewer?.friends.has(p.authorId) ? 1.3 : 1) * (p.townId && p.townId === viewer?.townId ? 1.15 : 1);
  return (engagement * boost) / Math.pow(hours + 2, 1.5);
}

/** Remembers that a post has been on the screen. */
export function markViewed(mem: FeedMemory, id: string, now = Date.now()): boolean {
  if (mem.viewed[id]) return false;
  mem.viewed[id] = now;
  const keys = Object.keys(mem.viewed);
  if (keys.length > 1000) {
    keys
      .sort((a, b) => mem.viewed[a]! - mem.viewed[b]!)
      .slice(0, keys.length - 800)
      .forEach((k) => delete mem.viewed[k]);
  }
  return true;
}

/** Orders one page of posts: not seen yet first (newest first), then the seen ones by score. */
export function rankPosts<T extends Scorable>(posts: T[], mem: FeedMemory, now = Date.now(), viewer?: Viewer): T[] {
  const unseen = posts.filter((p) => !mem.viewed[p.id]).sort((a, b) => age(a, now) - age(b, now));
  const seen = posts
    .filter((p) => mem.viewed[p.id])
    .map((p) => ({ p, s: score(p, now, viewer) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p);
  return [...unseen, ...seen];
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

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** A post has been on the screen: it will sit below unseen posts from the next refresh on. */
export function noteViewed(id: string): void {
  if (!markViewed(feedMemory(), id)) return;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveFeedMemory();
  }, 2000);
}
