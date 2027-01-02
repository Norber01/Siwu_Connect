/**
 * All client-side writes. Every function here is exercised by the security-rules
 * tests in tests/rules, so what the app does is exactly what the rules allow.
 */
import { isPermissionDenied } from './util';
import {
  type Firestore,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  FieldPath,
  type FieldValue,
  getDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  type EventInput,
  type ListingInput,
  type MatchInput,
  type MatchStatus,
  type MatchUpdateInput,
  type PostInput,
  type ProfileInput,
  type PushNotifyInput,
  type ReportTargetType,
  clockTimes,
  matchClock,
  nameTokens,
  searchTokens,
} from '@siwu/shared';
import type { Match } from './types';

// ---------------- phone notifications ----------------
type PushPing = (kind: PushNotifyInput['kind'], path: string, event?: PushNotifyInput['event']) => void;
let ping: PushPing = () => {};
/**
 * The app sets this (lib/push.ts) so that saved messages, comments, goals and so on notify people's phones.
 * The server checks each one; the rules tests leave it switched off.
 */
export function setPushPing(fn: PushPing): void {
  ping = fn;
}

export interface NewProfile extends ProfileInput {
  username: string;
  photoUrl: string | null;
}

/** Creates the public profile, claims the username and records consent — atomically. */
export async function createProfile(db: Firestore, uid: string, p: NewProfile): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'usernames', p.username), { uid });
  batch.set(doc(db, 'users', uid), {
    displayName: p.displayName,
    displayNameLower: p.displayName.toLowerCase(),
    nameTokens: nameTokens(p.displayName, p.username),
    username: p.username,
    photoUrl: p.photoUrl,
    hometownId: p.hometownId,
    residence: p.residence,
    countryCode: p.countryCode,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users_private', uid), {
    rulesAcceptedAt: serverTimestamp(),
    ageConfirmedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function updateProfile(
  db: Firestore,
  uid: string,
  p: ProfileInput & { photoUrl: string | null; username: string },
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), {
    displayName: p.displayName,
    displayNameLower: p.displayName.toLowerCase(),
    nameTokens: nameTokens(p.displayName, p.username),
    photoUrl: p.photoUrl,
    hometownId: p.hometownId,
    residence: p.residence,
    countryCode: p.countryCode,
    updatedAt: serverTimestamp(),
  });
}

export interface MediaItem {
  type: 'image' | 'video';
  url: string;
  posterUrl: string | null;
  /** Pixel size, so the feed can reserve the right space before it loads. */
  width?: number;
  height?: number;
  /** Light 360p copy of a video for slow connections. */
  lowUrl?: string;
  /** Small preview of a photo for the feed (full size opens on tap). */
  thumbUrl?: string;
}

export interface PostExtras {
  poll?: string[] | null;
  /** uids of mentioned members (resolved from @usernames). */
  mentions?: string[];
  /** Repost or quote of another post. */
  quoteOf?: { id: string; authorId: string } | null;
  /** The Super Admin's post: alert everyone who can see it (the server checks the role). */
  announce?: boolean;
}

/** #hashtags in a text, lowercase, without "#". */
export function extractTags(text: string): string[] {
  return [...new Set([...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]{2,30})/gu)].map((m) => m[1]!.toLowerCase()))].slice(0, 10);
}

/** @usernames in a text. */
export function extractMentions(text: string): string[] {
  return [...new Set([...text.matchAll(/(?:^|\s)@([a-z0-9_]{3,20})/gi)].map((m) => m[1]!.toLowerCase()))].slice(0, 10);
}

export async function createPost(
  db: Firestore,
  uid: string,
  input: PostInput,
  media: MediaItem[] = [],
  extras: PostExtras = {},
): Promise<string> {
  const ref = doc(collection(db, 'posts'));
  // Officials' posts are marked, so every feed shows them first for a while (the rules check the flag).
  const official = (await getDoc(doc(db, 'users', uid))).data()?.official === true;
  const batch = writeBatch(db);
  const mentions = (extras.mentions ?? []).filter((m) => m !== uid).slice(0, 10);
  const quoteOf = extras.quoteOf ?? null;
  const poll = extras.poll && extras.poll.length >= 2 ? { options: extras.poll.slice(0, 4), counts: extras.poll.slice(0, 4).map(() => 0) } : null;
  batch.set(ref, {
    poll,
    tags: extractTags(input.text),
    mentions,
    reactions: {},
    ...(quoteOf ? { quoteOf: quoteOf.id } : {}),
    ...(official ? { official: true } : {}),
    authorId: uid,
    townId: input.townId,
    text: input.text,
    imageUrl: null,
    media,
    visibility: input.visibility,
    status: 'published',
    pinned: false,
    reactionCount: 0,
    commentCount: 0,
    lastCommentOp: null,
    searchTokens: searchTokens(input.text),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    editedAt: null,
  });
  batch.set(doc(db, 'rate_limits', uid), { lastPostAt: serverTimestamp() }, { merge: true });
  if (quoteOf && quoteOf.authorId !== uid) {
    batch.set(doc(db, 'users', quoteOf.authorId, 'notifications', `repost_${ref.id}`), {
      type: 'repost',
      actorId: uid,
      postId: ref.id,
      commentId: null,
      read: false,
      createdAt: serverTimestamp(),
    });
  }
  for (const m of mentions) {
    batch.set(doc(db, 'users', m, 'notifications', `mention_${ref.id}`), {
      type: 'mention',
      actorId: uid,
      postId: ref.id,
      commentId: null,
      read: false,
      createdAt: serverTimestamp(),
    });
  }
  await batch.commit();
  if (quoteOf && quoteOf.authorId !== uid) ping('notification', `users/${quoteOf.authorId}/notifications/repost_${ref.id}`);
  if (official || extras.announce) ping('officialpost', `posts/${ref.id}`);
  for (const m of mentions) ping('notification', `users/${m}/notifications/mention_${ref.id}`);
  return ref.id;
}

export async function votePoll(db: Firestore, uid: string, post: { id: string; poll: { counts: number[] } }, option: number): Promise<void> {
  const b = writeBatch(db);
  b.set(doc(db, 'posts', post.id, 'pollVotes', uid), { option, createdAt: serverTimestamp() });
  const counts = [...post.poll.counts];
  counts[option] = (counts[option] ?? 0) + 1;
  // Firestore cannot increment inside an array, so the new counts are written; the rules check
  // that exactly the chosen option went up by one compared with what is stored.
  b.update(doc(db, 'posts', post.id), { 'poll.counts': counts });
  await b.commit();
}

export async function editPost(
  db: Firestore,
  postId: string,
  input: Pick<PostInput, 'text' | 'visibility'>,
  media: MediaItem[] = [],
): Promise<void> {
  await updateDoc(doc(db, 'posts', postId), {
    text: input.text,
    imageUrl: null,
    media,
    tags: extractTags(input.text),
    visibility: input.visibility,
    searchTokens: searchTokens(input.text),
    updatedAt: serverTimestamp(),
    editedAt: serverTimestamp(),
  });
}

/** Soft delete: the post disappears everywhere and its text is wiped. */
export async function deletePost(db: Firestore, postId: string): Promise<void> {
  await updateDoc(doc(db, 'posts', postId), {
    status: 'deleted',
    text: '',
    imageUrl: null,
    media: [],
    searchTokens: [],
    updatedAt: serverTimestamp(),
  });
}

export const REACTIONS = [
  { id: 'like', emoji: '👍' },
  { id: 'love', emoji: '❤️' },
  { id: 'haha', emoji: '😂' },
  { id: 'fire', emoji: '🔥' },
  { id: 'wow', emoji: '😮' },
  { id: 'sad', emoji: '😢' },
] as const;
export type Reaction = (typeof REACTIONS)[number]['id'];

/**
 * Sets, changes or removes the caller's reaction. Each step moves the total and the
 * per-emoji count by exactly one (switching emoji = remove, then add).
 */
export async function setReaction(
  db: Firestore,
  uid: string,
  post: { id: string; authorId: string },
  current: Reaction | null,
  next: Reaction | null,
): Promise<void> {
  if (current === next) return;
  const reaction = doc(db, 'posts', post.id, 'reactions', uid);
  if (current) {
    const b = writeBatch(db);
    b.delete(reaction);
    b.update(doc(db, 'posts', post.id), { reactionCount: increment(-1), [`reactions.${current}`]: increment(-1) });
    await b.commit();
  }
  if (next) {
    const b = writeBatch(db);
    b.set(reaction, { type: next, userId: uid, postId: post.id, createdAt: serverTimestamp() });
    b.update(doc(db, 'posts', post.id), { reactionCount: increment(1), [`reactions.${next}`]: increment(1) });
    if (post.authorId !== uid) {
      b.set(doc(db, 'users', post.authorId, 'notifications', `like_${post.id}_${uid}`), {
        type: 'like',
        actorId: uid,
        postId: post.id,
        commentId: null,
        read: false,
        createdAt: serverTimestamp(),
      });
    }
    await b.commit();
    if (post.authorId !== uid) ping('notification', `users/${post.authorId}/notifications/like_${post.id}_${uid}`);
  }
}

/** Simple like/unlike (👍). */
export async function setLike(db: Firestore, uid: string, post: { id: string; authorId: string }, like: boolean): Promise<void> {
  await setReaction(db, uid, post, like ? null : 'like', like ? 'like' : null);
}

export async function addComment(
  db: Firestore,
  uid: string,
  post: { id: string; townId: string; authorId: string },
  text: string,
  /** Replying to a comment: the top-level comment's id, and the person being answered. */
  reply: { to: string; uid: string } | null = null,
  /** uids of members tagged with @username in the comment. */
  mentions: string[] = [],
): Promise<string> {
  const ref = doc(collection(db, 'posts', post.id, 'comments'));
  const batch = writeBatch(db);
  batch.set(ref, {
    authorId: uid,
    townId: post.townId,
    text,
    status: 'published',
    createdAt: serverTimestamp(),
    ...(reply ? { replyTo: reply.to, replyToUid: reply.uid } : {}),
    ...(mentions.length ? { mentions: [...new Set(mentions)].slice(0, 10) } : {}),
  });
  batch.update(doc(db, 'posts', post.id), {
    commentCount: increment(1),
    lastCommentOp: { id: ref.id, op: 'add' },
  });
  batch.set(doc(db, 'rate_limits', uid), { lastCommentAt: serverTimestamp() }, { merge: true });
  const notifyReply = !!reply && reply.uid !== uid;
  // The post's author hears about every comment (unless it's their own, or they're the one being replied to).
  const notifyAuthor = post.authorId !== uid && !(notifyReply && reply!.uid === post.authorId);
  if (notifyAuthor) {
    batch.set(doc(db, 'users', post.authorId, 'notifications', `comment_${ref.id}`), {
      type: 'comment',
      actorId: uid,
      postId: post.id,
      commentId: ref.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  }
  if (notifyReply) {
    batch.set(doc(db, 'users', reply!.uid, 'notifications', `reply_${ref.id}`), {
      type: 'reply',
      actorId: uid,
      postId: post.id,
      commentId: ref.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  }
  // Tagged people hear about it too (not the caller, and not someone already told about this comment).
  const tagged = [...new Set(mentions)]
    .slice(0, 10)
    .filter((m) => m !== uid && !(notifyAuthor && m === post.authorId) && !(notifyReply && m === reply!.uid));
  for (const m of tagged) {
    batch.set(doc(db, 'users', m, 'notifications', `cmention_${ref.id}`), {
      type: 'mention',
      actorId: uid,
      postId: post.id,
      commentId: ref.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  }
  await batch.commit();
  for (const m of tagged) ping('notification', `users/${m}/notifications/cmention_${ref.id}`);
  if (notifyAuthor) ping('notification', `users/${post.authorId}/notifications/comment_${ref.id}`);
  if (notifyReply) ping('notification', `users/${reply!.uid}/notifications/reply_${ref.id}`);
  return ref.id;
}

/** My stickers: add a picture sticker (already uploaded), or remove one. */
export async function addMySticker(db: Firestore, uid: string, url: string): Promise<void> {
  await setDoc(doc(collection(db, 'users', uid, 'stickers')), { url, createdAt: serverTimestamp() });
}
export async function removeMySticker(db: Firestore, uid: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'stickers', id));
}

/** Like or unlike a comment. */
export async function setCommentLike(db: Firestore, uid: string, postId: string, commentId: string, like: boolean): Promise<void> {
  await updateDoc(doc(db, 'posts', postId, 'comments', commentId), { likedBy: like ? arrayUnion(uid) : arrayRemove(uid) });
}

export async function deleteComment(
  db: Firestore,
  postId: string,
  commentId: string,
  postIsPublished: boolean,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'posts', postId, 'comments', commentId), { status: 'deleted', text: '' });
  if (postIsPublished) {
    batch.update(doc(db, 'posts', postId), {
      commentCount: increment(-1),
      lastCommentOp: { id: commentId, op: 'remove' },
    });
  }
  await batch.commit();
}

export interface ReportTarget {
  targetType: ReportTargetType;
  targetId: string;
  targetPath: string;
  townId: string;
}

export function reportId(uid: string, t: Pick<ReportTarget, 'targetType' | 'targetId'>): string {
  return `${uid}_${t.targetType}_${t.targetId}`;
}

export async function submitReport(
  db: Firestore,
  uid: string,
  target: ReportTarget,
  reason: string,
  details: string,
): Promise<void> {
  await setDoc(doc(db, 'reports', reportId(uid, target)), {
    reporterId: uid,
    targetType: target.targetType,
    targetId: target.targetId,
    targetPath: target.targetPath,
    townId: target.townId,
    reason,
    details,
    status: 'open',
    createdAt: serverTimestamp(),
    resolvedBy: null,
    resolvedAt: null,
    resolution: null,
  });
  ping('report', `reports/${reportId(uid, target)}`);
}

export async function blockUser(db: Firestore, uid: string, otherUid: string): Promise<void> {
  await setDoc(doc(db, 'users', uid, 'blocks', otherUid), { createdAt: serverTimestamp() });
}

export async function unblockUser(db: Firestore, uid: string, otherUid: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'blocks', otherUid));
}

// ---------------- notifications ----------------

export async function markNotificationsRead(db: Firestore, uid: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const batch = writeBatch(db);
  for (const id of ids) batch.update(doc(db, 'users', uid, 'notifications', id), { read: true });
  await batch.commit();
}

// ---------------- feedback ----------------

export async function sendFeedback(db: Firestore, uid: string, text: string, page: string): Promise<void> {
  await setDoc(doc(collection(db, 'feedback')), { userId: uid, text, page: page.slice(0, 200), createdAt: serverTimestamp() });
}

// ---------------- events ----------------

export async function createEvent(db: Firestore, uid: string, e: EventInput, imageUrl: string | null): Promise<string> {
  const ref = doc(collection(db, 'events'));
  const batch = writeBatch(db);
  batch.set(ref, {
    authorId: uid,
    townId: e.townId,
    title: e.title,
    description: e.description,
    category: e.category,
    location: e.location,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    imageUrl,
    status: 'published',
    goingCount: 0,
    interestedCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rate_limits', uid), { lastEventAt: serverTimestamp() }, { merge: true });
  await batch.commit();
  ping('event', `events/${ref.id}`);
  return ref.id;
}

export async function updateEvent(db: Firestore, id: string, e: EventInput, imageUrl: string | null): Promise<void> {
  await updateDoc(doc(db, 'events', id), {
    townId: e.townId,
    title: e.title,
    description: e.description,
    category: e.category,
    location: e.location,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    imageUrl,
    updatedAt: serverTimestamp(),
  });
}

export async function setEventStatus(db: Firestore, id: string, status: 'cancelled' | 'deleted'): Promise<void> {
  await updateDoc(doc(db, 'events', id), { status, updatedAt: serverTimestamp() });
}

export type RsvpStatus = 'going' | 'interested';

/** Sets, changes or removes (null) the user's RSVP, keeping the event counters exact. */
export async function setRsvp(
  db: Firestore,
  uid: string,
  eventId: string,
  current: RsvpStatus | null,
  next: RsvpStatus | null,
): Promise<void> {
  if (current === next) return;
  const batch = writeBatch(db);
  const ref = doc(db, 'events', eventId, 'rsvps', uid);
  if (next) batch.set(ref, { status: next, userId: uid, eventId, createdAt: serverTimestamp() });
  else batch.delete(ref);
  const counters: Record<string, ReturnType<typeof increment>> = {};
  const add = (s: RsvpStatus | null, n: number) => {
    if (s) counters[s === 'going' ? 'goingCount' : 'interestedCount'] = increment(n);
  };
  add(current, -1);
  add(next, 1);
  batch.update(doc(db, 'events', eventId), counters);
  await batch.commit();
}

// ---------------- marketplace ----------------

function listingFields(l: ListingInput, imageUrl: string | null) {
  return {
    townId: l.townId,
    title: l.title,
    description: l.description,
    category: l.category,
    price: l.price,
    priceUnit: l.priceUnit,
    imageUrl,
    contactPhone: l.contactPhone,
    contactWhatsApp: l.contactPhone ? l.contactWhatsApp : false,
    searchTokens: searchTokens(l.title, l.description),
  };
}

/** `staff`: admins' listings go live at once; members' wait for moderator approval. */
export async function createListing(db: Firestore, uid: string, l: ListingInput, imageUrl: string | null, staff = false): Promise<string> {
  const ref = doc(collection(db, 'listings'));
  const batch = writeBatch(db);
  batch.set(ref, {
    sellerId: uid,
    ...listingFields(l, imageUrl),
    status: staff ? 'available' : 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rate_limits', uid), { lastListingAt: serverTimestamp() }, { merge: true });
  await batch.commit();
  if (!staff) ping('approval', `listings/${ref.id}`);
  return ref.id;
}

export async function updateListing(
  db: Firestore,
  id: string,
  l: ListingInput,
  imageUrl: string | null,
  status: 'available' | 'sold' | 'pending',
): Promise<void> {
  await updateDoc(doc(db, 'listings', id), { ...listingFields(l, imageUrl), status, updatedAt: serverTimestamp() });
  if (status === 'pending') ping('approval', `listings/${id}`);
}

export async function setListingStatus(db: Firestore, id: string, status: 'available' | 'sold' | 'deleted'): Promise<void> {
  await updateDoc(doc(db, 'listings', id), { status, updatedAt: serverTimestamp() });
}

// ---------------- sports centre ----------------

export async function createMatch(db: Firestore, uid: string, m: MatchInput): Promise<string> {
  const ref = doc(collection(db, 'matches'));
  await setDoc(ref, {
    competition: m.competition,
    home: m.home,
    away: m.away,
    venue: m.venue,
    kickoffAt: m.kickoffAt,
    durationMinutes: m.durationMinutes,
    breakMinutes: m.breakMinutes,
    actualKickoffAt: null,
    secondHalfStartAt: null,
    status: 'scheduled',
    homeScore: 0,
    awayScore: 0,
    minute: null,
    votesHome: 0,
    votesDraw: 0,
    votesAway: 0,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateMatchState(
  db: Firestore,
  id: string,
  state: { status: MatchStatus; homeScore: number; awayScore: number; minute: number | null },
): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { ...state, updatedAt: serverTimestamp() });
  matchPing(id, state.status);
}

function matchPing(id: string, status: MatchStatus): void {
  if (status === 'live') ping('match', `matches/${id}`, 'kickoff');
  if (status === 'halftime') ping('match', `matches/${id}`, 'halftime');
  if (status === 'finished') ping('match', `matches/${id}`, 'fulltime');
}

/**
 * Posts a live update. A goal also increases the score in the same write.
 */
export async function addMatchUpdate(
  db: Firestore,
  uid: string,
  match: { id: string; homeScore: number; awayScore: number; status: MatchStatus },
  u: MatchUpdateInput,
): Promise<void> {
  const batch = writeBatch(db);
  const updateRef = doc(collection(db, 'matches', match.id, 'updates'));
  batch.set(updateRef, {
    type: u.type,
    team: u.team,
    minute: u.minute,
    text: u.text,
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  const patch: { [k: string]: number | string | ReturnType<typeof serverTimestamp> } = { updatedAt: serverTimestamp() };
  if (u.minute !== null) patch.minute = u.minute;
  if (u.type === 'goal' && u.team === 'home') patch.homeScore = match.homeScore + 1;
  if (u.type === 'goal' && u.team === 'away') patch.awayScore = match.awayScore + 1;
  if (match.status === 'scheduled') patch.status = 'live';
  batch.update(doc(db, 'matches', match.id), patch);
  await batch.commit();
  if (match.status === 'scheduled') ping('match', `matches/${match.id}`, 'kickoff');
  if (u.type === 'goal') ping('match', `matches/${match.id}/updates/${updateRef.id}`, 'goal');
}

export async function deleteMatchUpdate(db: Firestore, matchId: string, updateId: string): Promise<void> {
  await deleteDoc(doc(db, 'matches', matchId, 'updates', updateId));
}

export async function deleteMatch(db: Firestore, matchId: string): Promise<void> {
  await deleteDoc(doc(db, 'matches', matchId));
}

export type MatchPick = 'home' | 'draw' | 'away';

export async function voteOnMatch(db: Firestore, uid: string, matchId: string, pick: MatchPick): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'matches', matchId, 'votes', uid), { pick, userId: uid, matchId, createdAt: serverTimestamp() });
  batch.update(doc(db, 'matches', matchId), {
    [pick === 'home' ? 'votesHome' : pick === 'draw' ? 'votesDraw' : 'votesAway']: increment(1),
  });
  await batch.commit();
}

/** Reporter clock controls. The clock itself runs automatically from these times. */
/** A fresh clock from kick-off: no half-time end, stoppage time or pause carried over. */
const freshClock = { secondHalfStartAt: null, firstHalfEndAt: null, pausedAt: null, addedFirst: 0, addedSecond: 0 };

export async function startMatchNow(db: Firestore, id: string): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { actualKickoffAt: serverTimestamp(), ...freshClock, status: 'live', updatedAt: serverTimestamp() });
  ping('match', `matches/${id}`, 'kickoff');
}

/** "Kick-off was at 17:05": the clock counts from that time (e.g. the game started later than planned). */
export async function setKickoffTime(db: Firestore, m: Match, at: Date): Promise<void> {
  const wasScheduled = matchClock(m).phase === 'scheduled';
  await updateDoc(doc(db, 'matches', m.id), { actualKickoffAt: Timestamp.fromDate(at), ...freshClock, status: 'live', updatedAt: serverTimestamp() });
  if (wasScheduled && at.getTime() <= Date.now()) ping('match', `matches/${m.id}`, 'kickoff');
}

export async function startSecondHalfNow(db: Firestore, m: Match): Promise<void> {
  // If the first half was still running, it ends now too.
  const { firstEnd } = clockTimes(m);
  await updateDoc(doc(db, 'matches', m.id), {
    secondHalfStartAt: serverTimestamp(),
    firstHalfEndAt: firstEnd > Date.now() ? serverTimestamp() : Timestamp.fromMillis(firstEnd),
    pausedAt: null,
    status: 'live',
    updatedAt: serverTimestamp(),
  });
}

/** "2nd half started at 17:58". */
export async function setSecondHalfTime(db: Firestore, m: Match, at: Date): Promise<void> {
  const { firstEnd } = clockTimes(m);
  await updateDoc(doc(db, 'matches', m.id), {
    secondHalfStartAt: Timestamp.fromDate(at),
    firstHalfEndAt: Timestamp.fromMillis(Math.min(firstEnd, at.getTime())),
    pausedAt: null,
    status: 'live',
    updatedAt: serverTimestamp(),
  });
}

/** The referee blows for half time now (before or after the planned 45 minutes). */
export async function endFirstHalfNow(db: Firestore, id: string): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { firstHalfEndAt: serverTimestamp(), secondHalfStartAt: null, pausedAt: null, updatedAt: serverTimestamp() });
}

/** Stoppage time for the half being played (0–30 minutes in all). */
export async function setAddedTime(db: Firestore, id: string, half: 'first' | 'second', minutes: number): Promise<void> {
  await updateDoc(doc(db, 'matches', id), {
    [half === 'first' ? 'addedFirst' : 'addedSecond']: Math.max(0, Math.min(30, Math.round(minutes))),
    updatedAt: serverTimestamp(),
  });
}

/** A longer or shorter half-time break, while it is running. */
export async function setBreakMinutes(db: Firestore, id: string, minutes: number): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { breakMinutes: Math.max(0, Math.min(60, Math.round(minutes))), updatedAt: serverTimestamp() });
}

/** Pause the clock for everyone (injury, rain, a problem on the pitch). */
export async function pauseClock(db: Firestore, id: string): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { pausedAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

/** Carry on from where the clock stopped: the part being played moves later by the time it was paused. */
export async function resumeClock(db: Firestore, m: Match): Promise<void> {
  if (!m.pausedAt) return;
  const gap = Math.max(0, Date.now() - m.pausedAt.getTime());
  const phase = matchClock(m).phase;
  const { start, firstEnd, secondStart } = clockTimes(m);
  const patch: Record<string, Timestamp | FieldValue | null> = { pausedAt: null, updatedAt: serverTimestamp() };
  if (phase === 'first') {
    patch.actualKickoffAt = Timestamp.fromMillis(start + gap);
    if (m.firstHalfEndAt) patch.firstHalfEndAt = Timestamp.fromMillis(firstEnd + gap);
    if (m.secondHalfStartAt) patch.secondHalfStartAt = Timestamp.fromMillis(secondStart + gap);
  } else if (phase === 'break') {
    patch.firstHalfEndAt = Timestamp.fromMillis(firstEnd);
    patch.secondHalfStartAt = Timestamp.fromMillis(secondStart + gap);
  } else if (phase === 'second') {
    patch.firstHalfEndAt = Timestamp.fromMillis(firstEnd);
    patch.secondHalfStartAt = Timestamp.fromMillis(secondStart + gap);
  }
  await updateDoc(doc(db, 'matches', m.id), patch);
}

export async function setMatchStatus(db: Firestore, id: string, status: MatchStatus): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { status, updatedAt: serverTimestamp() });
  if (status !== 'live') matchPing(id, status); // reopening a match is not a new kick-off
}

export async function setMatchScore(db: Firestore, id: string, homeScore: number, awayScore: number): Promise<void> {
  await updateDoc(doc(db, 'matches', id), { homeScore, awayScore, updatedAt: serverTimestamp() });
}

// ---------------- chat ----------------

/** Direct-message chat id: the two user ids, sorted, joined with "_". */
export function dmId(a: string, b: string): string {
  return [a, b].sort().join('_');
}

/**
 * A message request to an official (no friendship needed): the official reads it and accepts or declines.
 * Returns the chat id (an existing chat between the two is reused).
 */
export async function openRequestDm(db: Firestore, uid: string, officialUid: string): Promise<string> {
  const id = dmId(uid, officialUid);
  const ref = doc(db, 'chats', id);
  if (!(await getDoc(ref)).exists()) {
    await setDoc(ref, {
      type: 'dm',
      members: [uid, officialUid].sort(),
      lastMessage: null,
      request: { from: uid, status: 'pending' },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return id;
}

/** The official accepts (both can then chat) or declines a message request. */
export async function answerMessageRequest(db: Firestore, chatId: string, from: string, accept: boolean): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), { request: { from, status: accept ? 'accepted' : 'declined' } });
}

/** The Super Admin opens a private chat with anyone (no friend request needed); both can write straight away. */
export async function openAdminDm(db: Firestore, uid: string, otherUid: string): Promise<string> {
  const id = dmId(uid, otherUid);
  const ref = doc(db, 'chats', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      type: 'dm',
      members: [uid, otherUid].sort(),
      lastMessage: null,
      byAdmin: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (snap.data().byAdmin !== uid) {
    await updateDoc(ref, { byAdmin: uid });
  }
  return id;
}

/** Opens (creating if needed) the private chat between the caller and another member. */
export async function openDm(db: Firestore, uid: string, otherUid: string): Promise<string> {
  const id = dmId(uid, otherUid);
  const ref = doc(db, 'chats', id);
  if (!(await getDoc(ref)).exists()) {
    await setDoc(ref, {
      type: 'dm',
      members: [uid, otherUid].sort(),
      lastMessage: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return id;
}

export async function sendMessage(
  db: Firestore,
  uid: string,
  chatId: string,
  text: string,
  imageUrl: string | null,
  audio?: { url: string; seconds: number } | null,
  extra: {
    replyTo?: { id: string; senderId: string; text: string } | null;
    story?: { id: string; text: string; url: string | null } | null;
    post?: { id: string; authorId: string; text: string; imageUrl: string | null } | null;
    /** A built-in sticker (by id) or a picture sticker (its URL). */
    sticker?: string | null;
    stickerUrl?: string | null;
    /** A video (uploaded with /uploads/video?to=chat) and its preview picture. */
    video?: { url: string; posterUrl: string | null } | null;
    /** Forwarded from another chat (its photo, video or voice note may be someone else's upload). */
    forwarded?: boolean;
  } = {},
): Promise<void> {
  const ref = doc(collection(db, 'chats', chatId, 'messages'));
  const batch = writeBatch(db);
  batch.set(ref, {
    senderId: uid,
    text,
    imageUrl,
    status: 'sent',
    createdAt: serverTimestamp(),
    ...(audio ? { audioUrl: audio.url, audioSeconds: Math.round(audio.seconds) } : {}),
    ...(extra.replyTo ? { replyTo: { ...extra.replyTo, text: extra.replyTo.text.slice(0, 120) } } : {}),
    ...(extra.story ? { story: { ...extra.story, text: extra.story.text.slice(0, 120) } } : {}),
    ...(extra.post ? { post: { ...extra.post, text: extra.post.text.slice(0, 120) } } : {}),
    ...(extra.sticker ? { sticker: extra.sticker } : {}),
    ...(extra.stickerUrl ? { stickerUrl: extra.stickerUrl } : {}),
    ...(extra.video ? { videoUrl: extra.video.url, videoPosterUrl: extra.video.posterUrl } : {}),
    ...(extra.forwarded ? { forwarded: true } : {}),
  });
  const preview = text
    ? text.slice(0, 120)
    : extra.video
      ? '🎥 Video'
      : audio
      ? '🎤 Voice note'
      : extra.post
        ? '📝 Shared a post'
        : extra.sticker || extra.stickerUrl
          ? '😀 Sticker'
          : '📷 Photo';
  batch.update(doc(db, 'chats', chatId), {
    lastMessage: { id: ref.id, senderId: uid, text: preview, at: serverTimestamp() },
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rate_limits', uid), { lastMessageAt: serverTimestamp() }, { merge: true });
  await batch.commit();
  // Town chats too: the server sends at most one an hour per chat (and @tags straight away).
  ping('message', `chats/${chatId}/messages/${ref.id}`);
}

/** How long after sending a message its text can still be edited (also in the database rules). */
export const EDIT_WINDOW_MS = 15 * 60_000;

/** Edits the text of my own message (within 15 minutes); the chat preview follows when it is the last message. */
export async function editMessage(db: Firestore, chatId: string, messageId: string, text: string, isLast: boolean): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chatId, 'messages', messageId), { text, editedAt: serverTimestamp() });
  if (isLast) batch.update(doc(db, 'chats', chatId), new FieldPath('lastMessage', 'text'), text.slice(0, 120));
  await batch.commit();
}

export async function deleteMessage(db: Firestore, chatId: string, messageId: string, hadAudio = false, hadVideo = false): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
    status: 'deleted',
    text: '',
    imageUrl: null,
    ...(hadAudio ? { audioUrl: null } : {}),
    ...(hadVideo ? { videoUrl: null, videoPosterUrl: null } : {}),
  });
}

export async function markChatRead(db: Firestore, uid: string, chatId: string): Promise<void> {
  await setDoc(doc(db, 'users', uid, 'chatState', chatId), { lastReadAt: serverTimestamp() }, { merge: true });
  // Private and group chats also tell the other members you have seen the messages.
  if (!chatId.startsWith('room_')) await setDoc(doc(db, 'chats', chatId, 'presence', uid), { readAt: serverTimestamp() }, { merge: true });
}

/** "Delete chat" (like WhatsApp): hides the chat and its messages so far for me only; new messages bring it back. */
export async function clearChat(db: Firestore, uid: string, chatId: string): Promise<void> {
  await setDoc(doc(db, 'users', uid, 'chatState', chatId), { lastReadAt: serverTimestamp(), clearedAt: serverTimestamp() }, { merge: true });
}

export const MESSAGE_REACTIONS = ['❤️', '😂', '👍', '🔥', '😮', '😢', '🙏🏾'] as const;

/** React to a chat message with one emoji, or take your reaction back (null). */
export async function reactToMessage(db: Firestore, uid: string, chatId: string, messageId: string, emoji: string | null): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), new FieldPath('reactions', uid), emoji ?? deleteField());
}

/** "typing…" for the others in a private or group chat (null when you stop or send). */
export async function setTyping(db: Firestore, uid: string, chatId: string, typing: boolean): Promise<void> {
  if (chatId.startsWith('room_')) return;
  await setDoc(doc(db, 'chats', chatId, 'presence', uid), { typingAt: typing ? serverTimestamp() : null }, { merge: true });
}

/** Today's date (UTC) as "YYYY-MM-DD". */
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

/** Pilot testers: records that the app was opened today (once a day; a second phone the same day is a no-op). */
/**
 * Notes today for a pilot tester, and whether it was in the Android app or a browser (Google Play only counts the app).
 * If today is already noted from a browser, opening the app later the same day upgrades it to "app".
 */
export async function recordTesterDay(db: Firestore, uid: string, day = utcDay(), via: 'app' | 'web' = 'web'): Promise<void> {
  const ref = doc(db, 'users', uid, 'days', day);
  try {
    await setDoc(ref, { at: serverTimestamp(), via });
  } catch (e) {
    if (via !== 'app' || !isPermissionDenied(e)) throw e;
    await updateDoc(ref, { via: 'app' });
  }
}

/** Refreshes "Active now" (or clears it when the member hides their activity). */
export async function setActive(db: Firestore, uid: string, show: boolean): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { lastActiveAt: show ? serverTimestamp() : null });
}

// ---------------- friends ----------------
// friendships/{dmId}: someone sends a request, the other person accepts. Friends can chat
// privately and see each other's stories.

/**
 * Sends a friend request — or, if the other person already sent one, accepts it.
 * Returns what happened so the screen can say so.
 */
export async function sendFriendRequest(db: Firestore, uid: string, otherUid: string): Promise<'sent' | 'accepted' | 'already'> {
  const id = dmId(uid, otherUid);
  const existing = await getDoc(doc(db, 'friendships', id));
  if (existing.exists()) {
    const d = existing.data() as { status: string; requesterId: string };
    if (d.status === 'pending' && d.requesterId === otherUid) {
      await acceptFriendRequest(db, uid, otherUid);
      return 'accepted';
    }
    return 'already';
  }
  const b = writeBatch(db);
  b.set(doc(db, 'friendships', id), {
    members: [uid, otherUid].sort(),
    requesterId: uid,
    status: 'pending',
    createdAt: serverTimestamp(),
    acceptedAt: null,
  });
  b.set(doc(db, 'users', otherUid, 'notifications', `friend_${uid}`), {
    type: 'friend_request',
    actorId: uid,
    postId: null,
    commentId: null,
    read: false,
    createdAt: serverTimestamp(),
  });
  b.set(doc(db, 'rate_limits', uid), { lastFriendAt: serverTimestamp() }, { merge: true });
  await b.commit();
  ping('notification', `users/${otherUid}/notifications/friend_${uid}`);
  return 'sent';
}

export async function acceptFriendRequest(db: Firestore, uid: string, otherUid: string): Promise<void> {
  const b = writeBatch(db);
  b.update(doc(db, 'friendships', dmId(uid, otherUid)), { status: 'accepted', acceptedAt: serverTimestamp() });
  b.set(doc(db, 'users', otherUid, 'notifications', `friendok_${uid}`), {
    type: 'friend_accepted',
    actorId: uid,
    postId: null,
    commentId: null,
    read: false,
    createdAt: serverTimestamp(),
  });
  await b.commit();
  ping('notification', `users/${otherUid}/notifications/friendok_${uid}`);
}

/** Cancel a sent request, decline a received one, or unfriend. */
export async function removeFriendship(db: Firestore, uid: string, otherUid: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', dmId(uid, otherUid)));
}

// ---------------- profile extras ----------------

export async function updateBio(db: Firestore, uid: string, bio: string, vibe: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { bio: bio.trim().slice(0, 160), vibe: vibe.trim().slice(0, 16), updatedAt: serverTimestamp() });
}

// ---------------- stories ----------------

export type StoryBg = 'green' | 'gold' | 'night' | 'sunset' | 'ocean';

export async function createStory(
  db: Firestore,
  uid: string,
  townId: string,
  story: { type: 'image' | 'video' | 'text'; url: string | null; posterUrl: string | null; text: string; bg: StoryBg },
  friendIds: string[],
  /** Admins: show to everyone ('all') or to everyone from one town, instead of friends. */
  broadcast: string | null = null,
): Promise<string> {
  const b = writeBatch(db);
  const now = Timestamp.now();
  const ref = doc(collection(db, 'stories'));
  b.set(ref, {
    authorId: uid,
    townId,
    ...story,
    status: 'active',
    createdAt: serverTimestamp(),
    // The server checks this is about 24 hours from now.
    expiresAt: Timestamp.fromMillis(now.toMillis() + 24 * 3600_000),
    // Only you and your friends can see it.
    audience: broadcast ? [uid, `public:${broadcast}`] : [uid, ...friendIds.filter((f) => f !== uid)].slice(0, 2000),
  });
  b.set(doc(db, 'rate_limits', uid), { lastStoryAt: serverTimestamp() }, { merge: true });
  await b.commit();
  if (broadcast) ping('story', `stories/${ref.id}`);
  return ref.id;
}

/** Lets the author see who viewed their story. */
export async function recordStoryView(db: Firestore, uid: string, storyId: string): Promise<void> {
  const ref = doc(db, 'stories', storyId, 'views', uid);
  try {
    if ((await getDoc(ref)).exists()) return;
  } catch {
    // Not viewed yet (reading a missing view is allowed, so errors mean offline): try to write.
  }
  await setDoc(ref, { viewedAt: serverTimestamp() });
}

export const STORY_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏🏾', '🙏🏾'] as const;

/** React to someone's story with one emoji (the author sees it among the viewers, and gets a notification). */
export async function reactToStory(db: Firestore, uid: string, storyId: string, emoji: string): Promise<void> {
  await recordStoryView(db, uid, storyId).catch(() => {});
  await updateDoc(doc(db, 'stories', storyId, 'views', uid), { reaction: emoji, reactedAt: serverTimestamp() });
  ping('storyreaction', `stories/${storyId}/views/${uid}`);
}

export async function deleteStory(db: Firestore, id: string): Promise<void> {
  await updateDoc(doc(db, 'stories', id), { status: 'deleted' });
}

// ---------------- directory: businesses & opportunities ----------------

export type EntryKind = 'business' | 'job' | 'scholarship' | 'training';
export interface EntryInput {
  kind: EntryKind;
  townId: string;
  title: string;
  description: string;
  category: string;
  contactPhone: string | null;
  link: string | null;
  deadline: Date | null;
}

export async function saveEntry(db: Firestore, uid: string, e: EntryInput, imageUrl: string | null, id?: string, staff = false): Promise<string> {
  if (id) {
    const { kind: _kind, ...rest } = e;
    void _kind;
    // A member's edit goes back to the moderators for approval.
    await updateDoc(doc(db, 'directory', id), { ...rest, imageUrl, ...(staff ? {} : { status: 'pending' }), updatedAt: serverTimestamp() });
    if (!staff) ping('approval', `directory/${id}`);
    return id;
  }
  const ref = doc(collection(db, 'directory'));
  const b = writeBatch(db);
  b.set(ref, { ...e, ownerId: uid, imageUrl, status: staff ? 'active' : 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  b.set(doc(db, 'rate_limits', uid), { lastListingAt: serverTimestamp() }, { merge: true });
  await b.commit();
  if (!staff) ping('approval', `directory/${ref.id}`);
  return ref.id;
}

export async function setEntryStatus(db: Firestore, id: string, status: 'active' | 'closed' | 'deleted'): Promise<void> {
  await updateDoc(doc(db, 'directory', id), { status, updatedAt: serverTimestamp() });
}

// ---------------- Siwu word of the day ----------------

export interface WordInput {
  word: string;
  meaning: string;
  example: string;
  audioUrl: string | null;
}

export async function addWord(db: Firestore, uid: string, w: WordInput): Promise<void> {
  await setDoc(doc(collection(db, 'words')), {
    word: w.word.trim().slice(0, 60),
    meaning: w.meaning.trim().slice(0, 300),
    example: w.example.trim().slice(0, 300),
    audioUrl: w.audioUrl,
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

export async function deleteWord(db: Firestore, id: string): Promise<void> {
  await deleteDoc(doc(db, 'words', id));
}

// ---------------- predictions league ----------------

export async function savePrediction(
  db: Firestore,
  uid: string,
  matchId: string,
  townId: string,
  homeScore: number,
  awayScore: number,
  existing: boolean,
): Promise<void> {
  const ref = doc(db, 'matches', matchId, 'predictions', uid);
  if (existing) await updateDoc(ref, { homeScore, awayScore, updatedAt: serverTimestamp() });
  else await setDoc(ref, { homeScore, awayScore, townId, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

// ---------------- bookmarks ----------------

export async function setBookmark(db: Firestore, uid: string, postId: string, saved: boolean): Promise<void> {
  const ref = doc(db, 'users', uid, 'bookmarks', postId);
  if (saved) await setDoc(ref, { createdAt: serverTimestamp() });
  else await deleteDoc(ref);
}

// ---------------- event photo albums ----------------

export async function addEventPhoto(db: Firestore, uid: string, eventId: string, url: string, thumbUrl: string | null): Promise<void> {
  const b = writeBatch(db);
  b.set(doc(collection(db, 'events', eventId, 'photos')), { authorId: uid, url, thumbUrl, status: 'published', createdAt: serverTimestamp() });
  b.set(doc(db, 'rate_limits', uid), { lastPhotoAt: serverTimestamp() }, { merge: true });
  await b.commit();
}

/** The author deletes their photo; a moderator removes it. */
export async function takeDownEventPhoto(db: Firestore, eventId: string, photoId: string, as: 'deleted' | 'removed'): Promise<void> {
  await updateDoc(doc(db, 'events', eventId, 'photos', photoId), { status: as });
}

// ---------------- birthdays and "I'm home" ----------------

/** Shares (or stops sharing) your birthday: day and month only, e.g. "11-24". */
export async function setBirthday(db: Firestore, uid: string, key: string | null): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { birthdayKey: key, updatedAt: serverTimestamp() });
}

/** "I'm home": visiting a town until a date (or null to clear). */
export async function setHomeVisit(db: Firestore, uid: string, visit: { townId: string; until: Date } | null): Promise<void> {
  await updateDoc(doc(db, 'users', uid), {
    homeVisitTown: visit?.townId ?? null,
    homeVisitUntil: visit ? Timestamp.fromDate(visit.until) : null,
    updatedAt: serverTimestamp(),
  });
  if (visit) ping('homevisit', `users/${uid}`);
}
