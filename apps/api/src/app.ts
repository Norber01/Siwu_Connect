import { type Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import {
  type AdminRole,
  EXTRA_LIMITS,
  LIMITS,
  TOWNS,
  announcementSchema,
  announcementUpdateSchema,
  canAnnounce,
  canModerate,
  canSuspend,
  grantRoleSchema,
  isSuperAdmin,
  moderationNoteSchema,
  pinSchema,
  resolveReportSchema,
  SINGLE_ALL_TOWN_ROLES,
  ROLE_LABELS,
  pushNotifySchema,
  pushPrefsSchema,
  officialSchema,
  hometownChangeSchema,
  pushSubscribeSchema,
} from '@siwu/shared';
import {
  type Job,
  type PushMessage,
  type SubDoc,
  type Target,
  allowedEndpoint,
  deliver,
  handleNotify,
  internalKey,
  loadPrefs,
  pushAnnouncement,
  pushNotification,
  refreshDevices,
  runJob,
  sendTo,
  subPath,
  topicsFor,
  vapidKeys,
} from './push';
import { type Caller, type SignInInfo, deleteAuthUser, lookupSignIn, passwordReset, verifyIdToken } from './auth';
import { runSetup, setupStatus } from './setup';
import { runBackup } from './backup';
import type { Env } from './env';
import { type Data, type Doc, FieldValue, Firestore, type Write } from './firestore';

type Vars = { uid: string; fs: Firestore; caller: Caller };
type Ctx = { Bindings: Env; Variables: Vars };

interface PostDoc {
  authorId: string;
  townId: string;
  status: string;
  pinned: boolean;
  commentCount: number;
}
interface CommentDoc {
  authorId: string;
  townId: string;
  status: string;
}
interface UserDoc {
  username: string;
  hometownId: string;
  status: string;
  photoUrl: string | null;
}
interface ReportDoc {
  targetType: 'post' | 'comment' | 'user' | 'event' | 'listing';
  targetId: string;
  targetPath: string;
  townId: string;
  status: string;
}

/** Runs work after the reply is sent (on Cloudflare), or before it (in tests). Failures are only logged. */
async function later(c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }, work: Promise<unknown>): Promise<void> {
  const p = work.catch((e) => console.warn('Background work failed', e));
  try {
    c.executionCtx.waitUntil(p);
  } catch {
    await p;
  }
}

const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 415, message: string): never => {
  throw new HTTPException(status, { message });
};

async function body<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<z.output<S>> {
  let json: unknown = {};
  try {
    const text = await req.text();
    json = text ? JSON.parse(text) : {};
  } catch {
    fail(400, 'Invalid JSON body');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) fail(400, parsed.error.issues.map((i) => i.message).join('; '));
  return parsed.data;
}

async function roleOf(fs: Firestore, uid: string): Promise<AdminRole | null> {
  const doc = await fs.get<AdminRole>(`admin_roles/${uid}`);
  return doc ? { role: doc.data.role, townIds: doc.data.townIds ?? [] } : null;
}

function audit(fs: Firestore, actorId: string, action: string, targetPath: string, townId: string, details: Data = {}): Write {
  return {
    kind: 'create',
    path: `audit_logs/${fs.newId()}`,
    data: { actorId, action, targetPath, townId, details: details as Data[string], at: FieldValue.serverTimestamp() },
  };
}

function moderation(uid: string, action: string, note: string): Data {
  return { moderation: { by: uid, action, note, at: new Date() }, updatedAt: FieldValue.serverTimestamp() };
}

interface ContentDoc {
  authorId?: string;
  sellerId?: string;
  senderId?: string;
  ownerId?: string;
  townId: string;
  status: string;
}

/** Which statuses count as "visible" for each kind of content, and what a restore returns to. */
function contentKind(path: string): { kind: 'post' | 'comment' | 'event' | 'listing' | 'message' | 'story' | 'directory'; visible: string[]; restoreTo: string } {
  const p = path.split('/');
  if (p.length === 2 && p[0] === 'posts') return { kind: 'post', visible: ['published'], restoreTo: 'published' };
  if (p.length === 4 && p[0] === 'posts' && p[2] === 'comments') return { kind: 'comment', visible: ['published'], restoreTo: 'published' };
  if (p.length === 2 && p[0] === 'events') return { kind: 'event', visible: ['published', 'cancelled'], restoreTo: 'published' };
  if (p.length === 2 && p[0] === 'listings') return { kind: 'listing', visible: ['available', 'sold'], restoreTo: 'available' };
  if (p.length === 2 && p[0] === 'stories') return { kind: 'story', visible: ['active'], restoreTo: 'active' };
  if (p.length === 2 && p[0] === 'directory') return { kind: 'directory', visible: ['active', 'closed'], restoreTo: 'active' };
  if (p.length === 4 && p[0] === 'chats' && p[1]!.startsWith('room_') && p[2] === 'messages')
    return { kind: 'message', visible: ['sent'], restoreTo: 'sent' };
  return fail(400, 'Unsupported target');
}

/** Builds the writes to remove or restore a post, comment, event or listing. */
async function contentStatusWrites(
  fs: Firestore,
  uid: string,
  targetPath: string,
  action: 'remove' | 'restore',
  note: string,
): Promise<{ writes: Write[]; townId: string; authorId: string }> {
  const { kind, visible, restoreTo } = contentKind(targetPath);
  const target = await fs.get<ContentDoc>(targetPath);
  if (!target) fail(404, 'Content not found');
  const status = target!.data.status;
  if (action === 'remove' && !visible.includes(status)) fail(409, `Content is ${status}, it cannot be removed`);
  if (action === 'restore' && status !== 'removed') fail(409, `Content is ${status}, not removed`);
  const newStatus = action === 'remove' ? 'removed' : restoreTo;
  const writes: Write[] = [{ kind: 'update', path: targetPath, data: { status: newStatus, ...moderation(uid, action, note) } }];
  if (kind === 'comment') {
    const postPath = targetPath.split('/comments/')[0]!;
    const post = await fs.get<PostDoc>(postPath);
    if (post?.data.status === 'published') {
      writes.push({ kind: 'update', path: postPath, data: { commentCount: FieldValue.increment(action === 'remove' ? -1 : 1) } });
    }
  }
  // Room messages carry no town: it comes from the room id (room_all → 'all').
  const townId = kind === 'message' ? targetPath.split('/')[1]!.slice(5) : target!.data.townId;
  return { writes, townId, authorId: (target!.data.authorId ?? target!.data.sellerId ?? target!.data.senderId ?? target!.data.ownerId)! };
}

export function createApp() {
  const app = new Hono<Ctx>();

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: 'Something went wrong. Please try again.' }, 500);
  });

  // Always the secure connection (https), and browsers must not guess file types.
  app.use('*', async (c, next) => {
    await next();
    if (new URL(c.req.url).protocol === 'https:') c.res.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
    if (!c.res.headers.has('x-content-type-options')) c.res.headers.set('x-content-type-options', 'nosniff');
  });

  app.use('*', async (c, next) => {
    const origins = c.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
    return cors({
      origin: (o) => (origins.includes(o) ? o : null),
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['authorization', 'content-type'],
      maxAge: 86400,
    })(c, next);
  });

  app.get('/health', (c) => c.json({ ok: true, time: Date.now() })); // the time lets a phone check its own clock

  /**
   * Sign-in renewal fallback. Every hour the app renews the member's sign-in with Google (securetoken.googleapis.com).
   * On some phones and networks that one request fails while everything else works, and the app then can't load. The
   * app then sends the same renewal here, and this passes it to Google unchanged and returns Google's answer. Nothing
   * is stored or logged. Only for the website's own Firebase key.
   */
  app.post('/auth/token', async (c) => {
    const key = c.req.query('key') ?? '';
    const own = c.env.FIREBASE_WEB_API_KEY;
    if (!own || key !== own) fail(404, 'Not found');
    const body = await c.req.text();
    const form = new URLSearchParams(body);
    if (form.get('grant_type') !== 'refresh_token' || !form.get('refresh_token') || body.length > 4096) fail(400, 'Bad request');
    const origin = c.req.header('origin') ?? '';
    const origins = c.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
    const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(own!)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        // The key may only be used from the website: say where the request comes from.
        ...(origins.includes(origin) ? { referer: `${origin}/` } : {}),
      },
      body: form.toString(),
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  });

  // Public: serve profile photos from R2.
  app.get('/avatars/:uid/:file', async (c) => {
    const { uid, file } = c.req.param();
    if (!/^[A-Za-z0-9_-]+\.(webp|jpg)$/.test(file) || !/^[A-Za-z0-9]+$/.test(uid)) fail(404, 'Not found');
    const obj = await c.env.AVATARS.get(`avatars/${uid}/${file}`);
    if (!obj) fail(404, 'Not found');
    return new Response(obj!.body, {
      headers: {
        'content-type': obj!.httpMetadata?.contentType ?? 'image/webp',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  /** Videos and voice notes are served with HTTP Range support, which phones need for playback and seeking. */
  const streamMedia = (kind: 'videos' | 'chatvideos' | 'audio') => async (c: Context<Ctx>) => {
    const { uid, file } = c.req.param() as { uid: string; file: string };
    const ok = kind !== 'audio' ? /^[A-Za-z0-9_-]+\.(mp4|mov|webm)$/ : /^[A-Za-z0-9_-]+\.(webm|m4a|ogg)$/;
    if (!ok.test(file) || !/^[A-Za-z0-9]+$/.test(uid)) fail(404, 'Not found');
    const key = `${kind}/${uid}/${file}`;
    const rangeHeader = c.req.header('range');
    const m = rangeHeader?.match(/^bytes=(\d+)-(\d*)$/);
    const offset = m ? Number(m[1]) : 0;
    const end = m && m[2] ? Number(m[2]) : null;
    const obj = await c.env.AVATARS.get(key, m ? { range: { offset, length: end !== null ? end - offset + 1 : undefined } } : undefined);
    if (!obj) fail(404, 'Not found');
    const headers: Record<string, string> = {
      'content-type': obj!.httpMetadata?.contentType ?? 'video/mp4',
      'cache-control': 'public, max-age=31536000, immutable',
      'accept-ranges': 'bytes',
      'x-content-type-options': 'nosniff',
    };
    if (m && obj!.size !== undefined && obj!.range) {
      const len = obj!.range.length ?? obj!.size - offset;
      headers['content-range'] = `bytes ${offset}-${offset + len - 1}/${obj!.size}`;
      headers['content-length'] = String(len);
      return new Response(obj!.body, { status: 206, headers });
    }
    if (obj!.size !== undefined) headers['content-length'] = String(obj!.size);
    return new Response(obj!.body, { headers });
  };
  app.get('/videos/:uid/:file', streamMedia('videos'));
  app.get('/chatvideos/:uid/:file', streamMedia('chatvideos'));
  app.get('/audio/:uid/:file', streamMedia('audio'));

  app.get('/images/:uid/:file', async (c) => {
    const { uid, file } = c.req.param();
    if (!/^[A-Za-z0-9_-]+\.(webp|jpg)$/.test(file) || !/^[A-Za-z0-9]+$/.test(uid)) fail(404, 'Not found');
    const obj = await c.env.AVATARS.get(`images/${uid}/${file}`);
    if (!obj) fail(404, 'Not found');
    return new Response(obj!.body, {
      headers: {
        'content-type': obj!.httpMetadata?.contentType ?? 'image/webp',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  // Internal: big notification deliveries split into small calls of this same Worker (see push.ts).
  app.post('/internal/push/:op', async (c) => {
    if (new URL(c.req.url).hostname !== 'push.internal' || !c.env.VAPID_PRIVATE_KEY || c.req.header('x-push-key') !== (await internalKey(c.env))) {
      fail(404, 'Not found');
    }
    const fs = new Firestore(c.env);
    const b = (await c.req.json()) as { subs: Pick<Doc<SubDoc>, 'path' | 'data'>[]; msg: PushMessage; target: Target; exclude?: string | string[]; afterPath?: string } & Job;
    const op = c.req.param('op');
    if (op === 'send') return c.json({ sent: await sendTo(c.env, fs, b.subs, b.msg) });
    if (op === 'fanout') return c.json({ sent: await deliver(c.env, fs, b.target, b.msg, { exclude: b.exclude, afterPath: b.afterPath }) });
    if (op === 'job') return c.json({ sent: await runJob(c.env, fs, b) });
    return fail(404, 'Not found');
  });

  // Everything below requires a verified Firebase user.
  app.use('*', async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) fail(401, 'Sign in required');
    try {
      const caller = await verifyIdToken(token, c.env);
      c.set('uid', caller.uid);
      c.set('caller', caller);
    } catch {
      fail(401, 'Your session has expired. Please sign in again.');
    }
    c.set('fs', new Firestore(c.env));
    await next();
  });

  // ---------- one-time setup (from the founder's phone) ----------
  app.get('/setup/status', async (c) => c.json(await setupStatus(c.env, c.get('caller'))));

  app.post('/setup/run', async (c) => {
    const status = await setupStatus(c.env, c.get('caller'));
    if (status.superAdminExists) {
      if (!status.callerIsSuperAdmin) fail(403, 'Setup has already been completed.');
    } else {
      if (!status.founderEmailConfigured) fail(403, 'The founder email has not been configured for this site.');
      if (!status.isFounder) fail(403, 'Only the founder account (with a verified email) can run the setup.');
    }
    const part = c.req.query('part');
    const from = Math.max(0, Math.floor(Number(c.req.query('from') ?? 0)) || 0);
    return c.json(await runSetup(c.env, c.get('caller'), part === 'core' || part === 'indexes' ? part : 'all', from));
  });

  // ---------- photo uploads ----------
  async function readImage(c: { req: { header: (n: string) => string | undefined; arrayBuffer: () => Promise<ArrayBuffer> } }, maxBytes: number) {
    const type = c.req.header('content-type') ?? '';
    if (type !== 'image/webp' && type !== 'image/jpeg') fail(415, 'Upload a WebP or JPEG image');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength === 0) fail(400, 'Empty upload');
    if (bytes.byteLength > maxBytes) fail(413, 'Image is too large');
    const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45;
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (type === 'image/webp' ? !isWebp : !isJpeg) fail(415, 'File content does not match its type');
    return { bytes, type, ext: type === 'image/webp' ? 'webp' : 'jpg' };
  }

  /**
   * Short videos for posts: MP4, MOV or WebM, up to 50 MB; 30 videos per member. With ?to=chat, a video sent in a chat:
   * kept in its own folder with its own, higher count, so chatting doesn't use up the videos for posts.
   */
  app.post('/uploads/video', async (c) => {
    const uid = c.get('uid');
    const fs = c.get('fs');
    const user = await fs.get<UserDoc>(`users/${uid}`);
    if (!user) fail(403, 'Finish setting up your profile first');
    if (user!.data.status !== 'active') fail(403, 'Your account is suspended');
    const type = c.req.header('content-type') ?? '';
    const ext = ({ 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' } as Record<string, string>)[type];
    if (!ext) fail(415, 'Upload an MP4, MOV or WebM video');
    const declared = Number(c.req.header('content-length') ?? 0);
    if (declared > EXTRA_LIMITS.videoMaxBytes) fail(413, 'This video is too large (maximum 50 MB). Try a shorter clip.');
    const chat = c.req.query('to') === 'chat';
    const folder = chat ? 'chatvideos' : 'videos';
    if (chat) {
      const existing = await c.env.AVATARS.list({ prefix: `chatvideos/${uid}/`, limit: EXTRA_LIMITS.chatVideosPerMember + 1 });
      if (existing.objects.length >= EXTRA_LIMITS.chatVideosPerMember) fail(409, 'You have sent the most videos allowed in chats.');
    } else {
      // Each video may also have a light copy, so up to two files per video.
      const existing = await c.env.AVATARS.list({ prefix: `videos/${uid}/`, limit: 2 * EXTRA_LIMITS.videosPerMember + 1 });
      if (existing.objects.length >= 2 * EXTRA_LIMITS.videosPerMember)
        fail(409, `You can have at most ${EXTRA_LIMITS.videosPerMember} videos. Delete an old post with a video first.`);
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength === 0) fail(400, 'Empty upload');
    if (bytes.byteLength > EXTRA_LIMITS.videoMaxBytes) fail(413, 'This video is too large (maximum 50 MB). Try a shorter clip.');
    const isMp4 = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70; // "ftyp"
    const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    if (ext === 'webm' ? !isWebm : !isMp4) fail(415, 'File content does not match its type');
    const key = `${folder}/${uid}/${fs.newId()}.${ext}`;
    await c.env.AVATARS.put(key, bytes, { httpMetadata: { contentType: type } });
    return c.json({ url: `${c.env.PUBLIC_API_URL.replace(/\/$/, '')}/${key}` });
  });

  /** Voice notes for chat: WebM/Opus (Android, computers), MP4/AAC (iPhone) or Ogg; up to 3 MB (about 2 minutes). */
  app.post('/uploads/audio', async (c) => {
    const uid = c.get('uid');
    const fs = c.get('fs');
    const user = await fs.get<UserDoc>(`users/${uid}`);
    if (!user) fail(403, 'Finish setting up your profile first');
    if (user!.data.status !== 'active') fail(403, 'Your account is suspended');
    const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim();
    const ext = ({ 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' } as Record<string, string>)[type];
    if (!ext) fail(415, 'Unsupported voice note format');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength === 0) fail(400, 'Empty upload');
    if (bytes.byteLength > EXTRA_LIMITS.audioMaxBytes) fail(413, 'This voice note is too long (about 2 minutes maximum).');
    const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    const isMp4 = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    const isOgg = bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
    if (!({ webm: isWebm, m4a: isMp4, ogg: isOgg } as Record<string, boolean>)[ext!]) fail(415, 'File content does not match its type');
    const existing = await c.env.AVATARS.list({ prefix: `audio/${uid}/`, limit: EXTRA_LIMITS.audioPerMember + 1 });
    if (existing.objects.length >= EXTRA_LIMITS.audioPerMember) fail(409, 'You have sent the maximum number of voice notes.');
    const key = `audio/${uid}/${fs.newId()}.${ext}`;
    await c.env.AVATARS.put(key, bytes, { httpMetadata: { contentType: type } });
    return c.json({ url: `${c.env.PUBLIC_API_URL.replace(/\/$/, '')}/${key}` });
  });

  app.post('/uploads/avatar', async (c) => {
    const uid = c.get('uid');
    const fs = c.get('fs');
    const user = await fs.get<UserDoc>(`users/${uid}`);
    if (user && user.data.status !== 'active') fail(403, 'Your account is suspended');
    // ?full=<id>: the large copy of a profile photo just uploaded (opened when someone taps the photo).
    const full = c.req.query('full');
    if (full !== undefined) {
      if (!/^[A-Za-z0-9]+$/.test(full)) fail(400, 'Bad photo id');
      const small = (await c.env.AVATARS.list({ prefix: `avatars/${uid}/${full}.`, limit: 1 })).objects[0];
      if (!small) fail(404, 'Upload the profile photo first');
      const { bytes, type, ext } = await readImage(c, EXTRA_LIMITS.imageMaxBytes);
      const key = `avatars/${uid}/${full}-full.${ext}`;
      await c.env.AVATARS.put(key, bytes, { httpMetadata: { contentType: type } });
      return c.json({ url: `${c.env.PUBLIC_API_URL.replace(/\/$/, '')}/${key}` });
    }
    const { bytes, type, ext } = await readImage(c, LIMITS.avatarMaxBytes);
    const key = `avatars/${uid}/${fs.newId()}.${ext}`;
    await c.env.AVATARS.put(key, bytes, { httpMetadata: { contentType: type } });

    // Keep only the new photo and the one currently on the profile (each with its large copy).
    const base = (k: string) => k.replace(/^avatars\/[^/]+\//, '').replace(/(-full)?\.(webp|jpg)$/, '');
    const keep = new Set([base(key), base(user?.data.photoUrl?.split('/avatars/')[1] ?? '')]);
    const existing = await c.env.AVATARS.list({ prefix: `avatars/${uid}/`, limit: 100 });
    const stale = existing.objects.map((o) => o.key).filter((k) => !keep.has(base(k)));
    if (stale.length) await c.env.AVATARS.delete(stale);

    return c.json({ url: `${c.env.PUBLIC_API_URL.replace(/\/$/, '')}/${key}` });
  });

  /** Photos for events and marketplace listings. Members only; max 200 photos per member. */
  app.post('/uploads/image', async (c) => {
    const uid = c.get('uid');
    const fs = c.get('fs');
    const user = await fs.get<UserDoc>(`users/${uid}`);
    if (!user) fail(403, 'Finish setting up your profile first');
    if (user!.data.status !== 'active') fail(403, 'Your account is suspended');
    // Each photo may come with a small preview, so up to two files per photo.
    const existing = await c.env.AVATARS.list({ prefix: `images/${uid}/`, limit: 401 });
    if (existing.objects.length >= 400) fail(409, 'You have reached the photo limit. Delete old listings or events first.');
    const { bytes, type, ext } = await readImage(c, EXTRA_LIMITS.imageMaxBytes);
    const key = `images/${uid}/${fs.newId()}.${ext}`;
    await c.env.AVATARS.put(key, bytes, { httpMetadata: { contentType: type } });
    return c.json({ url: `${c.env.PUBLIC_API_URL.replace(/\/$/, '')}/${key}` });
  });

  // ---------- account deletion ----------
  /**
   * Deletes the caller's account and personal data. Runs in small steps (the app calls it repeatedly until
   * `done`), so a very active account never exceeds Cloudflare's per-request limit on outgoing calls.
   * Likes, RSVPs and votes stay only as anonymous counts.
   */
  app.post('/me/delete-account', async (c) => {
    const uid = c.get('uid');
    const fs = c.get('fs');
    const role = await roleOf(fs, uid);
    if (isSuperAdmin(role)) {
      const supers = await fs.query({ collection: 'admin_roles', where: [['role', 'EQUAL', 'super_admin']], limit: 2 });
      if (supers.length < 2) fail(409, 'The last Super Admin account cannot be deleted');
    }
    const now = FieldValue.serverTimestamp();
    /** Each step handles one batch and says whether that kind of data may still have more left. */
    const steps: Array<() => Promise<boolean>> = [
      // Posts: text, photos and videos removed (the post shows as deleted).
      async () => {
        const docs = await fs.query<PostDoc>({ collection: 'posts', where: [['authorId', 'EQUAL', uid], ['status', 'IN', ['published', 'removed']]], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'update' as const, path: d.path, data: { status: 'deleted', text: '', imageUrl: null, media: [], searchTokens: [], updatedAt: now } })));
        return docs.length === 200;
      },
      async () => {
        const docs = await fs.query({ collection: 'events', where: [['authorId', 'EQUAL', uid], ['status', 'IN', ['published', 'cancelled', 'removed']]], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'update' as const, path: d.path, data: { status: 'deleted', description: '', imageUrl: null, updatedAt: now } })));
        return docs.length === 200;
      },
      async () => {
        const docs = await fs.query({ collection: 'listings', where: [['sellerId', 'EQUAL', uid], ['status', 'IN', ['available', 'sold', 'removed', 'pending', 'rejected']]], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'update' as const, path: d.path, data: { status: 'deleted', description: '', imageUrl: null, contactPhone: null, updatedAt: now } })));
        return docs.length === 200;
      },
      async () => {
        const docs = await fs.query({ collection: 'directory', where: [['ownerId', 'EQUAL', uid]], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'delete' as const, path: d.path })));
        return docs.length === 200;
      },
      async () => {
        const docs = await fs.query({ collection: 'stories', where: [['authorId', 'EQUAL', uid], ['status', 'EQUAL', 'active']], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'update' as const, path: d.path, data: { status: 'deleted' } })));
        return docs.length === 200;
      },
      async () => {
        const docs = await fs.query({ collection: 'friendships', where: [['members', 'ARRAY_CONTAINS', uid]], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'delete' as const, path: d.path })));
        return docs.length === 200;
      },
      // Comments (a few at a time, keeping each post's comment count right).
      async () => {
        const docs = await fs.query<CommentDoc>({ collection: 'comments', allDescendants: true, where: [['authorId', 'EQUAL', uid], ['status', 'IN', ['published', 'removed']]], limit: 20 });
        const writes: Write[] = [];
        for (const cm of docs) {
          writes.push({ kind: 'update', path: cm.path, data: { status: 'deleted', text: '' } });
          if (cm.data.status === 'published') {
            const postPath = cm.path.split('/comments/')[0]!;
            const post = await fs.get<PostDoc>(postPath);
            if (post?.data.status === 'published') writes.push({ kind: 'update', path: postPath, data: { commentCount: FieldValue.increment(-1) } });
          }
        }
        if (writes.length) await fs.commit(writes);
        return docs.length === 20;
      },
      // Chat messages: text, photos, videos and voice notes wiped ("Message deleted" for the others).
      async () => {
        const docs = await fs.query({ collection: 'messages', allDescendants: true, where: [['senderId', 'EQUAL', uid], ['status', 'EQUAL', 'sent']], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'update' as const, path: d.path, data: { status: 'deleted', text: '', imageUrl: null, audioUrl: null, videoUrl: null, videoPosterUrl: null } })));
        return docs.length === 200;
      },
      // Event album photos.
      async () => {
        const docs = await fs.query({ collection: 'photos', allDescendants: true, where: [['authorId', 'EQUAL', uid], ['status', 'EQUAL', 'published']], limit: 200 });
        if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'update' as const, path: d.path, data: { status: 'deleted' } })));
        return docs.length === 200;
      },
      // Leave group chats; remove typing/seen records in all chats.
      async () => {
        const chats = await fs.query<{ type: string; members: string[]; admins?: string[] }>({ collection: 'chats', where: [['members', 'ARRAY_CONTAINS', uid]], limit: 100 });
        const writes: Write[] = [];
        for (const ch of chats) {
          writes.push({ kind: 'delete', path: `${ch.path}/presence/${uid}` });
          if (ch.data.type === 'group') {
            const members = ch.data.members.filter((m) => m !== uid);
            let admins = (ch.data.admins ?? []).filter((m) => m !== uid);
            if (!admins.length && members.length) admins = [members[0]!];
            writes.push({ kind: 'update', path: ch.path, data: { members, admins } });
          }
        }
        if (writes.length) await fs.commit(writes);
        return false;
      },
      // Private lists under the profile: notifications, saved posts, blocks, read markers; notification devices.
      async () => {
        let more = false;
        const devices = await fs.query({ collection: 'push_subs', where: [['uid', 'EQUAL', uid]], limit: 50 });
        await fs.commit([...devices.map((d) => ({ kind: 'delete' as const, path: d.path })), { kind: 'delete', path: `push_prefs/${uid}` }]);
        for (const sub of ['notifications', 'bookmarks', 'blocks', 'chatState', 'stickers', 'days']) {
          const docs = await fs.query({ collection: sub, parent: `users/${uid}`, limit: 200 });
          if (docs.length) await fs.commit(docs.map((d) => ({ kind: 'delete' as const, path: d.path })));
          if (docs.length === 200) more = true;
        }
        return more;
      },
      // Uploaded files.
      async () => {
        let more = false;
        for (const prefix of [`avatars/${uid}/`, `images/${uid}/`, `videos/${uid}/`, `chatvideos/${uid}/`, `audio/${uid}/`]) {
          const objects = await c.env.AVATARS.list({ prefix, limit: 500 });
          if (objects.objects.length) await c.env.AVATARS.delete(objects.objects.map((o) => o.key));
          if (objects.objects.length === 500) more = true;
        }
        return more;
      },
      // Finally the profile itself and the sign-in account.
      async () => {
        const user = await fs.get<UserDoc>(`users/${uid}`);
        const writes: Write[] = [
          { kind: 'delete', path: `users/${uid}` },
          { kind: 'delete', path: `users_private/${uid}` },
          { kind: 'delete', path: `rate_limits/${uid}` },
          { kind: 'delete', path: `admin_roles/${uid}` },
          audit(fs, uid, 'account.delete', `users/${uid}`, user?.data.hometownId ?? ''),
        ];
        if (user) writes.push({ kind: 'delete', path: `usernames/${user.data.username}` });
        await fs.commit(writes);
        await deleteAuthUser(c.env, uid);
        return false;
      },
    ];
    // Roughly how many outgoing calls each step makes (comments look up their posts; the chats step can touch
    // up to 100 chats in one write). A request stops before passing ~35, under Cloudflare's 50 per request.
    const cost = [2, 2, 2, 2, 2, 2, 22, 2, 2, 2, 10, 8, 9];
    let step = Math.max(0, Math.min(steps.length - 1, Math.floor(Number(c.req.query('step') ?? 0)) || 0));
    let used = 4; // token, role lookup and the request itself
    while (used + cost[step]! <= 35) {
      used += cost[step]!;
      const more = await steps[step]!();
      if (!more) step++;
      if (step >= steps.length) return c.json({ ok: true, done: true });
    }
    return c.json({ ok: true, done: false, next: step });
  });

  // ---------- sports reporters (public list: who covers which town) ----------
  app.get('/sports/reporters', async (c) => {
    const rows = await c.get('fs').query<{ role: string; townIds?: string[] }>({
      collection: 'admin_roles',
      where: [['role', 'EQUAL', 'reporter']],
      limit: 100,
    });
    return c.json({ reporters: rows.map((r) => ({ uid: r.id, townIds: r.data.townIds ?? [] })) });
  });

  // ---------- group chats made by members (only with their friends) ----------
  const GROUP_MAX = 50;
  const groupName = (v: unknown) => {
    const name = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
    if (name.length < 2 || name.length > 40) fail(400, 'Give the group a name (2 to 40 characters).');
    return name;
  };
  async function friendsOf(fs: Firestore, me: string, uids: string[]) {
    const docs = await Promise.all(uids.map((u) => fs.get<{ status: string }>(`friendships/${[me, u].sort().join('_')}`)));
    const notFriends = uids.filter((_, i) => docs[i]?.data.status !== 'accepted');
    if (notFriends.length) fail(403, 'You can only add your friends to a group.');
  }
  async function activeMember(fs: Firestore, uid: string) {
    const u = await fs.get<UserDoc>(`users/${uid}`);
    if (!u) fail(403, 'Finish setting up your profile first.');
    if (u!.data.status !== 'active') fail(403, 'Your account is suspended.');
  }
  type GroupDoc = { type: string; name: string; members: string[]; admins: string[] };
  /** The Super Admin may also change the name, photo and info of any group they are in. */
  async function superAdminUid(fs: Firestore, uid: string) {
    return (await roleOf(fs, uid))?.role === 'super_admin';
  }

  async function myGroup(fs: Firestore, id: string, me: string) {
    if (!/^grp_[A-Za-z0-9]+$/.test(id)) fail(404, 'Group not found');
    const g = await fs.get<GroupDoc>(`chats/${id}`);
    if (!g || g.data.type !== 'group' || !g.data.members.includes(me)) fail(404, 'Group not found');
    return g!;
  }

  app.post('/chats/groups', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    const input = (await c.req.json().catch(() => ({}))) as { name?: unknown; members?: unknown };
    const name = groupName(input.name);
    const others = [...new Set(Array.isArray(input.members) ? input.members.filter((m): m is string => typeof m === 'string' && m !== me) : [])];
    if (others.length < 1) fail(400, 'Add at least one friend.');
    if (others.length + 1 > GROUP_MAX) fail(400, `A group can have at most ${GROUP_MAX} people.`);
    await activeMember(fs, me);
    await friendsOf(fs, me, others);
    const id = `grp_${fs.newId()}`;
    await fs.commit([
      {
        kind: 'create',
        path: `chats/${id}`,
        data: {
          type: 'group',
          name,
          members: [me, ...others],
          admins: [me],
          createdBy: me,
          lastMessage: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
      },
    ]);
    return c.json({ id });
  });

  app.post('/chats/:id/members', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    const g = await myGroup(fs, c.req.param('id'), me);
    const input = (await c.req.json().catch(() => ({}))) as { add?: unknown };
    const add = [...new Set(Array.isArray(input.add) ? input.add.filter((m): m is string => typeof m === 'string') : [])].filter(
      (u) => !g.data.members.includes(u),
    );
    if (!add.length) fail(400, 'Choose friends to add.');
    if (g.data.members.length + add.length > GROUP_MAX) fail(400, `A group can have at most ${GROUP_MAX} people.`);
    await activeMember(fs, me);
    await friendsOf(fs, me, add);
    await fs.commit([{ kind: 'update', path: g.path, data: { members: [...g.data.members, ...add], updatedAt: FieldValue.serverTimestamp() } }]);
    return c.json({ ok: true, added: add.length });
  });

  app.post('/chats/:id/rename', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    const g = await myGroup(fs, c.req.param('id'), me);
    if (!g.data.admins.includes(me) && !(await superAdminUid(fs, me))) fail(403, 'Only the group admin can rename it.');
    const { name } = (await c.req.json().catch(() => ({}))) as { name?: unknown };
    await fs.commit([{ kind: 'update', path: g.path, data: { name: groupName(name), updatedAt: FieldValue.serverTimestamp() } }]);
    return c.json({ ok: true });
  });

  // Group photo and "About": set by a group admin. The photo is one the admin uploaded (POST /uploads/image).
  app.post('/chats/:id/info', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    const g = await myGroup(fs, c.req.param('id'), me);
    if (!g.data.admins.includes(me) && !(await superAdminUid(fs, me))) fail(403, 'Only the group admin can change the group info.');
    const input = (await c.req.json().catch(() => ({}))) as { about?: unknown; photoUrl?: unknown };
    const data: Record<string, unknown> = {};
    if (input.about !== undefined) {
      const about = typeof input.about === 'string' ? input.about.replace(/\r/g, '').trim() : '';
      if (about.length > 300) fail(400, 'Keep the group info under 300 characters.');
      data.about = about;
    }
    if (input.photoUrl !== undefined) {
      const url = input.photoUrl;
      // Only a photo this admin uploaded to our own server (see /uploads/image).
      const base = c.env.PUBLIC_API_URL.replace(/\/$/, '');
      const mine = typeof url === 'string' && url.startsWith(`${base}/images/${me}/`) && /^[A-Za-z0-9_-]+\.(webp|jpg)$/.test(url.slice(base.length + 9 + me.length));
      if (url !== null && !mine) fail(400, 'Upload the group photo first.');
      data.photoUrl = url;
    }
    if (!Object.keys(data).length) fail(400, 'Nothing to change.');
    await activeMember(fs, me);
    await fs.commit([{ kind: 'update', path: g.path, data: { ...data, updatedAt: FieldValue.serverTimestamp() } }]);
    return c.json({ ok: true });
  });

  app.post('/chats/:id/leave', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    const g = await myGroup(fs, c.req.param('id'), me);
    const members = g.data.members.filter((u) => u !== me);
    let admins = g.data.admins.filter((u) => u !== me);
    if (!admins.length && members.length) admins = [members[0]!]; // the group keeps an admin
    await fs.commit([{ kind: 'update', path: g.path, data: { members, admins } }]);
    return c.json({ ok: true });
  });

  // ---------- phone notifications ----------
  app.get('/push/prefs', async (c) => {
    const fs = c.get('fs');
    const uid = c.get('uid');
    const [prefs, role] = await Promise.all([loadPrefs(fs, uid), roleOf(fs, uid)]);
    return c.json({ enabled: !!vapidKeys(c.env), publicKey: c.env.VAPID_PUBLIC_KEY ?? null, prefs, staff: !!role && role.role !== 'reporter' });
  });

  app.post('/push/prefs', async (c) => {
    const prefs = await body(c.req.raw, pushPrefsSchema);
    const fs = c.get('fs');
    const uid = c.get('uid');
    await fs.commit([{ kind: 'set', path: `push_prefs/${uid}`, data: { prefs, updatedAt: FieldValue.serverTimestamp() } }]);
    await refreshDevices(fs, uid, prefs);
    return c.json({ ok: true });
  });

  /** Turns notifications on for this device (or refreshes it; a device signed in to a new account moves over). */
  app.post('/push/subscribe', async (c) => {
    const input = await body(c.req.raw, pushSubscribeSchema);
    if (!vapidKeys(c.env)) fail(409, 'Notifications are not set up on the server yet.');
    if (!allowedEndpoint(c.env, input.endpoint)) fail(400, 'This browser’s notification service is not supported.');
    const fs = c.get('fs');
    const uid = c.get('uid');
    const topics = await topicsFor(fs, uid);
    await fs.commit([
      {
        kind: 'set',
        path: await subPath(input.endpoint),
        data: { uid, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, topics, updatedAt: FieldValue.serverTimestamp() },
      },
    ]);
    return c.json({ ok: true });
  });

  app.post('/push/unsubscribe', async (c) => {
    const input = await body(c.req.raw, pushSubscribeSchema.pick({ endpoint: true }));
    const fs = c.get('fs');
    const path = await subPath(input.endpoint);
    const sub = await fs.get<SubDoc>(path);
    if (sub && sub.data.uid === c.get('uid')) await fs.commit([{ kind: 'delete', path }]);
    return c.json({ ok: true });
  });

  /** "Send me a test notification": goes to all the member's devices. */
  app.post('/push/test', async (c) => {
    const sent = await deliver(c.env, c.get('fs'), { uids: [c.get('uid')], topic: 'account' }, {
      title: 'Notifications are working ✅',
      body: 'This is how Siwu Connect will let you know about messages, friends, matches and news.',
      url: '/settings',
      tag: 'test',
    });
    return c.json({ sent });
  });

  /** The app saved something that may notify others (a message, a comment, a goal…). Checked in push.ts. */
  app.post('/push/notify', async (c) => {
    const input = await body(c.req.raw, pushNotifySchema);
    const fs = c.get('fs');
    const uid = c.get('uid');
    await later(c, handleNotify(c.env, fs, uid, input));
    return c.json({ ok: true });
  });

  // ---------- friends: "People you may know" ----------
  // Friends of my friends (most mutual friends first), then members from my hometown, newest first.
  // Leaves out me, anyone I already have a friendship or request with, blocks either way, officials and suspended members.
  // Kept small on purpose: about 12 outgoing calls (Cloudflare's free plan allows 50 per request) and at most
  // ~450 document reads (6 friends × 60 friendships, plus the people checked). The app asks at most every 12 hours.
  app.get('/friends/suggestions', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    type F = { members: string[]; status: string };
    const [mine, myRows, myBlocks] = await Promise.all([
      fs.get<UserDoc>(`users/${me}`),
      fs.query<F>({ collection: 'friendships', where: [['members', 'ARRAY_CONTAINS', me]], limit: 300 }),
      fs.query({ collection: 'blocks', parent: `users/${me}`, limit: 300 }),
    ]);
    if (!mine) return c.json({ people: [] });
    const other = (r: { data: F }, uid: string) => r.data.members.find((m) => m !== uid);
    const skip = new Set<string>([me, ...myRows.map((r) => other(r, me)!), ...myBlocks.map((b) => b.id)]);
    const friends = myRows.filter((r) => r.data.status === 'accepted').map((r) => other(r, me)!);
    // A different handful of friends each time, so suggestions change as the list is reopened.
    const sample = friends.sort(() => Math.random() - 0.5).slice(0, 6);
    const mutual = new Map<string, number>();
    const theirRows = await Promise.all(
      sample.map((f) => fs.query<F>({ collection: 'friendships', where: [['members', 'ARRAY_CONTAINS', f]], limit: 60 }).catch(() => [])),
    );
    theirRows.forEach((rows, i) => {
      for (const r of rows) {
        if (r.data.status !== 'accepted') continue;
        const o = other(r, sample[i]!);
        if (o && !skip.has(o)) mutual.set(o, (mutual.get(o) ?? 0) + 1);
      }
    });
    const townRows = await fs
      .query<UserDoc>({
        collection: 'users',
        where: [
          ['hometownId', 'EQUAL', mine.data.hometownId],
          ['status', 'EQUAL', 'active'],
        ],
        orderBy: [['createdAt', 'DESCENDING']],
        limit: 20,
      })
      .catch(() => []);
    const ranked = [...mutual.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([uid, n]) => ({ uid, mutual: n }));
    for (const t of townRows) if (!skip.has(t.id) && !mutual.has(t.id)) ranked.push({ uid: t.id, mutual: 0 });
    const top = ranked.slice(0, 30);
    // Check everyone in one call: still active, not an official, and has not blocked me.
    const docs = await fs.getMany<UserDoc & { official?: boolean }>([
      ...top.map((p) => `users/${p.uid}`),
      ...top.map((p) => `users/${p.uid}/blocks/${me}`),
    ]);
    const people = top
      .map((p, i) => {
        const u = docs[i];
        if (!u || u.data.status !== 'active' || u.data.official || docs[top.length + i]) return null;
        return { uid: p.uid, mutual: p.mutual, sameTown: u.data.hometownId === mine.data.hometownId };
      })
      .filter((x) => !!x)
      .slice(0, 20);
    return c.json({ people });
  });

  // ---------- friends: send or accept a request (checked here, with clear reasons) ----------
  app.post('/friends/:uid', async (c) => {
    const fs = c.get('fs');
    const me = c.get('uid');
    const other = c.req.param('uid');
    if (!/^[A-Za-z0-9]+$/.test(other) || other === me) fail(400, 'You cannot add yourself as a friend.');
    const [mine, theirs] = await Promise.all([fs.get<UserDoc>(`users/${me}`), fs.get<UserDoc>(`users/${other}`)]);
    if (!mine) fail(403, 'Finish setting up your profile first.');
    if (mine!.data.status !== 'active') fail(403, 'Your account is suspended.');
    if (!theirs) fail(404, 'This member no longer exists.');
    const [iBlocked, theyBlocked] = await Promise.all([fs.get(`users/${me}/blocks/${other}`), fs.get(`users/${other}/blocks/${me}`)]);
    if (iBlocked) fail(403, 'You blocked this member. Unblock them in Settings first.');
    if (theyBlocked) fail(403, 'You cannot send a request to this member.');
    if ((theirs!.data as UserDoc & { official?: boolean }).official) {
      fail(403, 'Officials don’t take friend requests. Tap Message on their profile to send them a message instead.');
    }
    const members = [me, other].sort();
    const path = `friendships/${members.join('_')}`;
    const existing = await fs.get<{ status: string; requesterId: string }>(path);
    if (existing) {
      if (existing.data.status === 'pending' && existing.data.requesterId === other) {
        await fs.commit([
          { kind: 'update', path, data: { status: 'accepted', acceptedAt: FieldValue.serverTimestamp() } },
          {
            kind: 'set',
            path: `users/${other}/notifications/friendok_${me}`,
            data: { type: 'friend_accepted', actorId: me, postId: null, commentId: null, read: false, createdAt: FieldValue.serverTimestamp() },
          },
        ]);
        await later(c, pushNotification(c.env, fs, other, { type: 'friend_accepted', actorId: me }));
        return c.json({ result: 'accepted' });
      }
      return c.json({ result: existing.data.status === 'accepted' ? 'friends' : 'already' });
    }
    await fs.commit([
      {
        kind: 'create',
        path,
        data: { members, requesterId: me, status: 'pending', createdAt: FieldValue.serverTimestamp(), acceptedAt: null },
      },
      {
        kind: 'set',
        path: `users/${other}/notifications/friend_${me}`,
        data: { type: 'friend_request', actorId: me, postId: null, commentId: null, read: false, createdAt: FieldValue.serverTimestamp() },
      },
    ]);
    await later(c, pushNotification(c.env, fs, other, { type: 'friend_request', actorId: me }));
    return c.json({ result: 'sent' });
  });

  // ---------- admin: everything below needs an admin role ----------
  const admin = new Hono<Ctx & { Variables: Vars & { role: AdminRole } }>();
  admin.use('*', async (c, next) => {
    const role = await roleOf(c.get('fs'), c.get('uid'));
    if (!role) fail(403, 'Admin access required');
    c.set('role', role!);
    await next();
  });

  // Remove / restore a post.
  for (const route of ['remove', 'restore'] as const) {
    for (const collection of ['events', 'listings', 'stories', 'directory'] as const) {
      admin.post(`/${collection}/:id/${route}`, async (c) => {
        const { note } = await body(c.req.raw, moderationNoteSchema);
        const fs = c.get('fs');
        const path = `${collection}/${c.req.param('id')}`;
        const { writes, townId } = await contentStatusWrites(fs, c.get('uid'), path, route, note);
        if (!canModerate(c.get('role'), townId)) fail(403, 'You cannot moderate this town');
        const noun = ({ events: 'event', listings: 'listing', stories: 'story', directory: 'directory' } as const)[collection];
        writes.push(audit(fs, c.get('uid'), `${noun}.${route}`, path, townId, { note }));
        await fs.commit(writes);
        return c.json({ ok: true });
      });
    }

    admin.post(`/chats/:chatId/messages/:mid/${route}`, async (c) => {
      const { note } = await body(c.req.raw, moderationNoteSchema);
      const fs = c.get('fs');
      const chatId = c.req.param('chatId');
      if (!/^room_[a-z]+$/.test(chatId)) fail(403, 'Private messages cannot be moderated');
      const path = `chats/${chatId}/messages/${c.req.param('mid')}`;
      const { writes, townId } = await contentStatusWrites(fs, c.get('uid'), path, route, note);
      if (!canModerate(c.get('role'), townId)) fail(403, 'You cannot moderate this chat room');
      writes.push(audit(fs, c.get('uid'), `message.${route}`, path, townId, { note }));
      await fs.commit(writes);
      return c.json({ ok: true });
    });

    admin.post(`/posts/:postId/${route}`, async (c) => {
      const { note } = await body(c.req.raw, moderationNoteSchema);
      const fs = c.get('fs');
      const path = `posts/${c.req.param('postId')}`;
      const { writes, townId } = await contentStatusWrites(fs, c.get('uid'), path, route, note);
      if (!canModerate(c.get('role'), townId)) fail(403, 'You cannot moderate this town');
      writes.push(audit(fs, c.get('uid'), `post.${route}`, path, townId, { note }));
      await fs.commit(writes);
      return c.json({ ok: true });
    });

    admin.post(`/posts/:postId/comments/:commentId/${route}`, async (c) => {
      const { note } = await body(c.req.raw, moderationNoteSchema);
      const fs = c.get('fs');
      const path = `posts/${c.req.param('postId')}/comments/${c.req.param('commentId')}`;
      const { writes, townId } = await contentStatusWrites(fs, c.get('uid'), path, route, note);
      if (!canModerate(c.get('role'), townId)) fail(403, 'You cannot moderate this town');
      writes.push(audit(fs, c.get('uid'), `comment.${route}`, path, townId, { note }));
      await fs.commit(writes);
      return c.json({ ok: true });
    });
  }

  // ---------- backups (Super Admin) ----------
  admin.get('/backups', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can see backups');
    const list = await c.env.AVATARS.list({ prefix: 'backups/', limit: 1000 });
    const items = list.objects
      .map((o) => ({ file: o.key.slice('backups/'.length), size: o.size ?? null, uploaded: o.uploaded ? new Date(o.uploaded).toISOString() : null }))
      .sort((a, b) => b.file.localeCompare(a.file));
    return c.json({ items });
  });
  admin.post('/backups', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can make backups');
    const result = await runBackup(c.env);
    await c.get('fs').commit([audit(c.get('fs'), c.get('uid'), 'backup.create', result.key, 'all', { documents: result.documents })]);
    return c.json(result);
  });
  admin.get('/backups/:file', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can download backups');
    const file = c.req.param('file');
    if (!/^[0-9TZ-]+\.json\.gz$/.test(file)) fail(404, 'Not found');
    const obj = await c.env.AVATARS.get(`backups/${file}`);
    if (!obj) fail(404, 'Not found');
    return new Response(obj!.body, {
      headers: { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="siwu-connect-${file}"`, 'cache-control': 'no-store' },
    });
  });

  // ---------- approvals: members' marketplace listings and directory entries ----------
  /** Items waiting for approval in the towns this admin looks after (oldest first). */
  admin.get('/approvals', async (c) => {
    const fs = c.get('fs');
    const role = c.get('role');
    const out: Record<string, unknown>[] = [];
    for (const [collection, owner] of [['listings', 'sellerId'], ['directory', 'ownerId']] as const) {
      const rows = await fs.query<Record<string, unknown> & { townId: string }>({
        collection,
        where: [['status', 'EQUAL', 'pending']],
        limit: 200, // no ordering here: that would need an extra database index; sorted below
      });
      for (const r of rows) {
        if (!canModerate(role, r.data.townId)) continue;
        const d = r.data;
        const created = d.createdAt instanceof Date ? d.createdAt.toISOString() : null;
        out.push({
          collection,
          id: r.id,
          ownerId: d[owner],
          townId: d.townId,
          title: d.title,
          description: d.description,
          price: d.price ?? null,
          kind: d.kind ?? null,
          category: d.category ?? null,
          imageUrl: d.imageUrl ?? null,
          createdAt: created,
        });
      }
    }
    out.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
    return c.json({ items: out });
  });

  for (const [collection, live, owner, label] of [
    ['listings', 'available', 'sellerId', 'marketplace listing'],
    ['directory', 'active', 'ownerId', 'listing'],
  ] as const) {
    for (const decision of ['approve', 'reject'] as const) {
      admin.post(`/${collection}/:id/${decision}`, async (c) => {
        const { note } = await body(c.req.raw, moderationNoteSchema);
        const fs = c.get('fs');
        const uid = c.get('uid');
        const path = `${collection}/${c.req.param('id')}`;
        const item = await fs.get<{ status: string; townId: string; title: string } & Record<string, unknown>>(path);
        if (!item) fail(404, 'Not found');
        if (!canModerate(c.get('role'), item!.data.townId)) fail(403, 'You cannot moderate this town');
        if (item!.data.status !== 'pending') fail(409, `This is ${item!.data.status}, not waiting for approval`);
        const ownerId = item!.data[owner] as string;
        const approved = decision === 'approve';
        await fs.commit([
          { kind: 'update', path, data: { status: approved ? live : 'rejected', ...moderation(uid, decision, note) } },
          {
            kind: 'create',
            path: `users/${ownerId}/notifications/${fs.newId()}`,
            data: {
              type: approved ? 'approved' : 'rejected',
              actorId: uid,
              postId: null,
              commentId: null,
              targetPath: path,
              title: item!.data.title,
              note,
              read: false,
              createdAt: FieldValue.serverTimestamp(),
            },
          },
          audit(fs, uid, `${collection === 'listings' ? 'listing' : 'directory'}.${decision}`, path, item!.data.townId, { note, label }),
        ]);
        await later(c, pushNotification(c.env, fs, ownerId, { type: approved ? 'approved' : 'rejected', actorId: uid, targetPath: path, title: item!.data.title, note }));
        return c.json({ ok: true });
      });
    }
  }

  admin.post('/posts/:postId/pin', async (c) => {
    const { pinned } = await body(c.req.raw, pinSchema);
    const fs = c.get('fs');
    const path = `posts/${c.req.param('postId')}`;
    const post = await fs.get<PostDoc>(path);
    if (!post) fail(404, 'Post not found');
    if (!canAnnounce(c.get('role'), post!.data.townId)) fail(403, 'You cannot pin posts in this town');
    if (pinned && post!.data.status !== 'published') fail(409, 'Only published posts can be pinned');
    await fs.commit([
      { kind: 'update', path, data: { pinned } },
      audit(fs, c.get('uid'), pinned ? 'post.pin' : 'post.unpin', path, post!.data.townId),
    ]);
    return c.json({ ok: true });
  });

  // ---------- reports ----------
  admin.post('/reports/:reportId/resolve', async (c) => {
    const input = await body(c.req.raw, resolveReportSchema);
    const fs = c.get('fs');
    const uid = c.get('uid');
    const role = c.get('role');
    const reportPath = `reports/${c.req.param('reportId')}`;
    const report = await fs.get<ReportDoc>(reportPath);
    if (!report) fail(404, 'Report not found');
    if (report!.data.status !== 'open') fail(409, 'This report has already been resolved');
    const r = report!.data;

    const writes: Write[] = [];
    let townId = r.townId;
    let authorId: string | null = null;

    if (r.targetType === 'user') {
      const target = await fs.get<UserDoc>(r.targetPath);
      townId = target?.data.hometownId ?? r.townId;
      authorId = target ? r.targetId : null;
      if (input.action === 'remove_content') fail(400, 'Use "suspend" for reports about a user');
    } else {
      const target = await fs.get<ContentDoc>(r.targetPath);
      if (target) {
        townId = contentKind(r.targetPath).kind === 'message' ? r.targetPath.split('/')[1]!.slice(5) : target.data.townId;
        authorId = (target.data.authorId ?? target.data.sellerId ?? target.data.senderId ?? target.data.ownerId) ?? null;
        if (input.action !== 'dismiss' && contentKind(r.targetPath).visible.includes(target.data.status)) {
          const removal = await contentStatusWrites(fs, uid, r.targetPath, 'remove', input.note);
          writes.push(...removal.writes);
        }
      }
    }
    // Permission is checked against the target's real town, not the reporter's claim.
    if (!canModerate(role, townId)) fail(403, 'You cannot moderate this town');

    if (input.action === 'remove_content_and_suspend' && authorId) {
      const author = await fs.get<UserDoc>(`users/${authorId}`);
      if (author) {
        if (!canSuspend(role, author.data.hometownId)) fail(403, 'You cannot suspend this user');
        if (await roleOf(fs, authorId)) fail(409, 'Admins cannot be suspended. Remove their role first.');
        if (author.data.status === 'active') {
          writes.push({ kind: 'update', path: `users/${authorId}`, data: { status: 'suspended', ...moderation(uid, 'suspend', input.note) } });
          writes.push(audit(fs, uid, 'user.suspend', `users/${authorId}`, author.data.hometownId, { note: input.note }));
        }
      }
    }

    // Resolve every open report about the same target together.
    const related = await fs.query<ReportDoc>({
      collection: 'reports',
      where: [['targetPath', 'EQUAL', r.targetPath], ['status', 'EQUAL', 'open']],
      limit: 200,
    });
    const status = input.action === 'dismiss' ? 'dismissed' : 'actioned';
    for (const rep of related) {
      writes.push({
        kind: 'update',
        path: rep.path,
        data: { status, resolvedBy: uid, resolvedAt: FieldValue.serverTimestamp(), resolution: { action: input.action, note: input.note } },
      });
    }
    writes.push(audit(fs, uid, `report.${input.action}`, reportPath, townId, { note: input.note, targetPath: r.targetPath }));
    await fs.commit(writes);
    return c.json({ ok: true, resolved: related.length });
  });

  // ---------- users ----------
  for (const [route, from, to] of [
    ['suspend', 'active', 'suspended'],
    ['restore', 'suspended', 'active'],
  ] as const) {
    admin.post(`/users/:uid/${route}`, async (c) => {
      const { note } = await body(c.req.raw, moderationNoteSchema);
      const fs = c.get('fs');
      const targetUid = c.req.param('uid');
      if (targetUid === c.get('uid')) fail(400, 'You cannot change your own account status');
      const path = `users/${targetUid}`;
      const user = await fs.get<UserDoc>(path);
      if (!user) fail(404, 'User not found');
      if (!canSuspend(c.get('role'), user!.data.hometownId)) fail(403, 'You cannot manage this user');
      if (route === 'suspend' && (await roleOf(fs, targetUid))) fail(409, 'Admins cannot be suspended. Remove their role first.');
      if (user!.data.status !== from) fail(409, `User is already ${user!.data.status}`);
      await fs.commit([
        { kind: 'update', path, data: { status: to, ...moderation(c.get('uid'), route, note) } },
        audit(fs, c.get('uid'), `user.${route}`, path, user!.data.hometownId, { note }),
      ]);
      return c.json({ ok: true });
    });
  }

  // Officials (chiefs, assembly members and other leaders): gold badge and title. Super Admins only.
  admin.post('/users/:uid/official', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can make someone an official');
    const { title } = await body(c.req.raw, officialSchema);
    const fs = c.get('fs');
    const path = `users/${c.req.param('uid')}`;
    const user = await fs.get<UserDoc>(path);
    if (!user) fail(404, 'User not found');
    await fs.commit([
      { kind: 'update', path, data: { official: true, officialTitle: title, officialSince: FieldValue.serverTimestamp() } },
      audit(fs, c.get('uid'), 'user.official', path, user!.data.hometownId, { title }),
    ]);
    return c.json({ ok: true });
  });
  admin.post('/users/:uid/unofficial', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can change officials');
    const fs = c.get('fs');
    const path = `users/${c.req.param('uid')}`;
    const user = await fs.get<UserDoc>(path);
    if (!user) fail(404, 'User not found');
    await fs.commit([
      { kind: 'update', path, data: { official: false, officialTitle: null } },
      audit(fs, c.get('uid'), 'user.unofficial', path, user!.data.hometownId, {}),
    ]);
    return c.json({ ok: true });
  });

  // Members can't change their hometown themselves (it decides town chats and posting); a Super Admin can.
  admin.post('/users/:uid/hometown', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can change a hometown');
    const { townId } = await body(c.req.raw, hometownChangeSchema);
    const fs = c.get('fs');
    const target = c.req.param('uid');
    const path = `users/${target}`;
    const user = await fs.get<UserDoc>(path);
    if (!user) fail(404, 'User not found');
    await fs.commit([
      { kind: 'update', path, data: { hometownId: townId, updatedAt: FieldValue.serverTimestamp() } },
      audit(fs, c.get('uid'), 'user.hometown', path, townId, { from: user!.data.hometownId, to: townId }),
    ]);
    await later(c, refreshDevices(fs, target)); // town news and matches follow the new hometown
    return c.json({ ok: true });
  });

  // Verified badge: Super Admins (any member) and Town Admins (members from their towns).
  for (const route of ['verify', 'unverify'] as const) {
    admin.post(`/users/:uid/${route}`, async (c) => {
      const { note } = await body(c.req.raw, moderationNoteSchema);
      const fs = c.get('fs');
      const uid = c.get('uid');
      const path = `users/${c.req.param('uid')}`;
      const user = await fs.get<UserDoc & { verified?: boolean }>(path);
      if (!user) fail(404, 'User not found');
      if (!canSuspend(c.get('role'), user!.data.hometownId)) fail(403, 'You cannot verify members of this town');
      const verify = route === 'verify';
      if (!!user!.data.verified === verify) fail(409, verify ? 'Already verified' : 'Not verified');
      const writes: Write[] = [
        {
          kind: 'update',
          path,
          data: { verified: verify, verifiedBy: verify ? uid : null, verifiedAt: verify ? FieldValue.serverTimestamp() : null },
        },
        audit(fs, uid, `user.${route}`, path, user!.data.hometownId, { note }),
      ];
      if (verify)
        writes.push({
          kind: 'create',
          path: `${path}/notifications/${fs.newId()}`,
          data: { type: 'verified', actorId: uid, postId: null, commentId: null, read: false, createdAt: FieldValue.serverTimestamp() },
        });
      await fs.commit(writes);
      if (verify) await later(c, pushNotification(c.env, fs, c.req.param('uid'), { type: 'verified', actorId: uid }));
      return c.json({ ok: true });
    });
  }

  // Pilot testers: Super Admins (anyone) and Town Admins (members from their towns) choose them.
  for (const route of ['tester', 'untester'] as const) {
    admin.post(`/users/:uid/${route}`, async (c) => {
      const fs = c.get('fs');
      const uid = c.get('uid');
      const path = `users/${c.req.param('uid')}`;
      const user = await fs.get<UserDoc & { tester?: boolean }>(path);
      if (!user) fail(404, 'User not found');
      if (!canSuspend(c.get('role'), user!.data.hometownId)) fail(403, 'You cannot manage testers from this town');
      const on = route === 'tester';
      if (!!user!.data.tester === on) fail(409, on ? 'Already a pilot tester' : 'Not a pilot tester');
      const writes: Write[] = [
        { kind: 'update', path, data: { tester: on } },
        audit(fs, uid, `user.${route}`, path, user!.data.hometownId, {}),
      ];
      if (on)
        writes.push({
          kind: 'create',
          path: `${path}/notifications/${fs.newId()}`,
          data: { type: 'tester', actorId: uid, postId: null, commentId: null, read: false, createdAt: FieldValue.serverTimestamp() },
        });
      await fs.commit(writes);
      if (on) await later(c, pushNotification(c.env, fs, c.req.param('uid'), { type: 'tester', actorId: uid }));
      return c.json({ ok: true });
    });
  }

  // ---------- towns: picture and description (Super Admin) ----------
  admin.post('/towns/:townId', async (c) => {
    if (c.get('role').role !== 'super_admin') fail(403, 'Only the Super Admin can change a town page.');
    const fs = c.get('fs');
    const uid = c.get('uid');
    const townId = c.req.param('townId');
    if (!TOWNS.some((t) => t.id === townId)) fail(404, 'Town not found');
    const input = (await c.req.json().catch(() => ({}))) as { about?: unknown; photoUrl?: unknown };
    const data: Record<string, unknown> = {};
    if (input.about !== undefined) {
      const about = typeof input.about === 'string' ? input.about.replace(/\r/g, '').trim() : '';
      if (about.length > 500) fail(400, 'Keep the town description under 500 characters.');
      data.about = about;
    }
    if (input.photoUrl !== undefined) {
      const url = input.photoUrl;
      const base = c.env.PUBLIC_API_URL.replace(/\/$/, '');
      const mine = typeof url === 'string' && url.startsWith(`${base}/images/${uid}/`) && /^[A-Za-z0-9_-]+\.(webp|jpg)$/.test(url.slice(base.length + 9 + uid.length));
      if (url !== null && !mine) fail(400, 'Upload the town picture first.');
      data.photoUrl = url;
    }
    if (!Object.keys(data).length) fail(400, 'Nothing to change.');
    await fs.commit([
      { kind: 'update', path: `towns/${townId}`, data: { ...data, updatedAt: FieldValue.serverTimestamp() } },
      audit(fs, uid, 'town.edit', `towns/${townId}`, townId, { fields: Object.keys(data).join(',') }),
    ]);
    return c.json({ ok: true });
  });

  // ---------- sign-in help (Super Admin) ----------
  // For members who forgot their password or which email they used. The admin sees the email and how the member
  // signs in, and can send a reset email or get a one-time reset link (to send on WhatsApp). The member chooses the
  // new password; the admin never sees or sets it. Admin accounts are not reset this way. Every use is audited.
  const superOnly = (c: { get(k: 'role'): AdminRole }) => {
    if (c.get('role').role !== 'super_admin') fail(403, 'Only the Super Admin can help members sign in.');
  };
  const withProfile = async (fs: Firestore, info: SignInInfo) => {
    const u = await fs.get<{ displayName?: string; username?: string; hometownId?: string; status?: string }>(`users/${info.uid}`);
    return {
      ...info,
      profile: u ? { displayName: u.data.displayName ?? '', username: u.data.username ?? '', hometownId: u.data.hometownId ?? '', status: u.data.status ?? '' } : null,
    };
  };
  admin.get('/signin', async (c) => {
    superOnly(c);
    const fs = c.get('fs');
    const email = (c.req.query('email') ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) fail(400, 'Type the full email address.');
    const info = await lookupSignIn(c.env, { email });
    if (!info) return c.json({ found: false });
    await fs.commit([audit(fs, c.get('uid'), 'member.signin.lookup', `users/${info.uid}`, '', { by: 'email' })]);
    return c.json({ found: true, member: await withProfile(fs, info) });
  });
  admin.get('/signin/:uid', async (c) => {
    superOnly(c);
    const fs = c.get('fs');
    const uid = c.req.param('uid');
    const info = await lookupSignIn(c.env, { uid });
    if (!info) fail(404, 'This member has no sign-in account (it may have been deleted).');
    await fs.commit([audit(fs, c.get('uid'), 'member.signin.lookup', `users/${uid}`, '')]);
    return c.json({ found: true, member: await withProfile(fs, info!) });
  });
  admin.post('/signin/:uid/reset', async (c) => {
    superOnly(c);
    const fs = c.get('fs');
    const me = c.get('uid');
    const uid = c.req.param('uid');
    const input = (await c.req.json().catch(() => ({}))) as { mode?: unknown };
    const link = input.mode === 'link';
    if (!link && input.mode !== 'email') fail(400, 'Choose email or link.');
    const info = await lookupSignIn(c.env, { uid });
    if (!info) fail(404, 'This member has no sign-in account (it may have been deleted).');
    if (!info!.email) fail(409, 'This account has no email address, so its password cannot be reset.');
    if (!info!.providers.includes('password'))
      fail(409, 'This member signs in with Google, not a password. Tell them to tap "Continue with Google" and pick the same Google account.');
    if (uid !== me && (await fs.get(`admin_roles/${uid}`))) fail(403, 'Admin accounts reset their own password with "Forgot password?" on the sign-in page.');
    const url = await passwordReset(c.env, info!.email!, link);
    if (link && !url) fail(409, 'Could not create the link. Try "Send reset email" instead.');
    await fs.commit([audit(fs, me, link ? 'member.signin.resetLink' : 'member.signin.resetEmail', `users/${uid}`, '')]);
    return c.json({ ok: true, ...(link ? { link: url } : {}) });
  });

  // ---------- announcements ----------
  admin.post('/announcements', async (c) => {
    const input = await body(c.req.raw, announcementSchema);
    if (!canAnnounce(c.get('role'), input.townId)) fail(403, 'You cannot publish announcements here');
    const fs = c.get('fs');
    const path = `announcements/${fs.newId()}`;
    await fs.commit([
      {
        kind: 'create',
        path,
        data: {
          townId: input.townId,
          title: input.title,
          body: input.body,
          pinned: input.pinned,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          status: 'published',
          authorId: c.get('uid'),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
      },
      audit(fs, c.get('uid'), 'announcement.create', path, input.townId, { title: input.title }),
    ]);
    await later(c, pushAnnouncement(c.env, fs, { id: path.split('/')[1]!, townId: input.townId, title: input.title, body: input.body }, c.get('uid')));
    return c.json({ ok: true, id: path.split('/')[1] });
  });

  admin.patch('/announcements/:id', async (c) => {
    const input = await body(c.req.raw, announcementUpdateSchema);
    const fs = c.get('fs');
    const path = `announcements/${c.req.param('id')}`;
    const existing = await fs.get<{ townId: string }>(path);
    if (!existing) fail(404, 'Announcement not found');
    const role = c.get('role');
    if (!canAnnounce(role, existing!.data.townId)) fail(403, 'You cannot edit this announcement');
    if (input.townId && !canAnnounce(role, input.townId)) fail(403, 'You cannot move it to that town');
    const data: Data = { updatedAt: FieldValue.serverTimestamp() };
    if (input.townId !== undefined) data.townId = input.townId;
    if (input.title !== undefined) data.title = input.title;
    if (input.body !== undefined) data.body = input.body;
    if (input.pinned !== undefined) data.pinned = input.pinned;
    if (input.status !== undefined) data.status = input.status;
    if (input.expiresAt !== undefined) data.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    await fs.commit([
      { kind: 'update', path, data },
      audit(fs, c.get('uid'), 'announcement.update', path, input.townId ?? existing!.data.townId, {
        fields: Object.keys(data).filter((k) => k !== 'updatedAt'),
      }),
    ]);
    return c.json({ ok: true });
  });

  // ---------- roles (Super Admin only) ----------
  admin.post('/roles', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can manage roles');
    const input = await body(c.req.raw, grantRoleSchema);
    const fs = c.get('fs');
    const name = await fs.get<{ uid: string }>(`usernames/${input.username}`);
    if (!name) fail(404, `No user with username @${input.username}`);
    const targetUid = name!.data.uid;
    const current = await roleOf(fs, targetUid);
    if (isSuperAdmin(current) && input.role !== 'super_admin') await assertNotLastSuper(fs);
    // Moderator and Assistant moderator cover all towns, and there is only one of each.
    if ((SINGLE_ALL_TOWN_ROLES as readonly string[]).includes(input.role)) {
      const holders = await fs.query<{ username?: string }>({ collection: 'admin_roles', where: [['role', 'EQUAL', input.role]], limit: 2 });
      const other = holders.find((h) => h.id !== targetUid);
      if (other)
        fail(409, `There is already a ${ROLE_LABELS[input.role]}${other.data.username ? ` (@${other.data.username})` : ''}. Remove their role first.`);
    }
    const townIds = input.role === 'super_admin' || (SINGLE_ALL_TOWN_ROLES as readonly string[]).includes(input.role) ? [] : input.townIds;
    const path = `admin_roles/${targetUid}`;
    await fs.commit([
      { kind: 'set', path, data: { role: input.role, townIds, username: input.username, grantedBy: c.get('uid'), grantedAt: FieldValue.serverTimestamp() } },
      audit(fs, c.get('uid'), 'role.grant', path, townIds.join(',') || 'all', { role: input.role, townIds, username: input.username }),
    ]);
    await later(c, refreshDevices(fs, targetUid)); // staff get report/approval notifications
    return c.json({ ok: true, uid: targetUid });
  });

  admin.delete('/roles/:uid', async (c) => {
    if (!isSuperAdmin(c.get('role'))) fail(403, 'Only a Super Admin can manage roles');
    const fs = c.get('fs');
    const targetUid = c.req.param('uid');
    const current = await roleOf(fs, targetUid);
    if (!current) fail(404, 'This user has no role');
    if (isSuperAdmin(current)) await assertNotLastSuper(fs);
    const path = `admin_roles/${targetUid}`;
    await fs.commit([
      { kind: 'delete', path },
      audit(fs, c.get('uid'), 'role.revoke', path, current!.townIds.join(',') || 'all', { role: current!.role }),
    ]);
    await later(c, refreshDevices(fs, targetUid));
    return c.json({ ok: true });
  });

  app.route('/admin', admin);
  return app;
}

async function assertNotLastSuper(fs: Firestore) {
  const supers = await fs.query({ collection: 'admin_roles', where: [['role', 'EQUAL', 'super_admin']], limit: 2 });
  if (supers.length < 2) fail(409, 'There must always be at least one Super Admin');
}
