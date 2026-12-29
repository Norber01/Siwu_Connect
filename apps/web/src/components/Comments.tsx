import { useBackToClose } from '../lib/back';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LIMITS, canModerate, commentTextSchema } from '@siwu/shared';
import { useMe } from '../auth/AuthProvider';
import { api } from '../lib/api';
import { db } from '../lib/firebase';
import { useProfileById } from '../lib/hooks';
import { addComment, deleteComment, extractMentions, setCommentLike } from '../lib/ops';
import { fetchComments, resolveMentions, searchPeople } from '../lib/queries';
import type { Comment, Post, Profile } from '../lib/types';
import { friendlyError, isPermissionDenied, timeAgo } from '../lib/util';
import { Icon } from './Icon';
import { Menu, type MenuItem } from './Menu';
import { RichText } from './PostCard';
import { ReportDialog } from './ReportDialog';
import { useToast } from './Toast';
import { Alert, Avatar, Button, ErrorState, Modal, PageSpinner } from './ui';
import { VerifiedBadge } from './VerifiedBadge';

const COMMENT_PAGE = 50;

export function Comments({ post, canComment, sheet = false }: { post: Post; canComment: boolean; sheet?: boolean }) {
  const { user, blocked } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [max, setMax] = useState(COMMENT_PAGE);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Replying to a comment (the reply goes under its top-level comment).
  // `at` is the exact comment tapped: on the post page the reply box opens right under it (tester feedback).
  const [replying, setReplying] = useState<{ to: string; uid: string; name: string; at: string; quote: string } | null>(null);
  const [replyText, setReplyText] = useState('');
  // "@" typed: the letters after it, to pick someone to tag.
  const [tagQuery, setTagQuery] = useState<string | null>(null);
  const topId = sheet ? 'sheet-comment' : 'new-comment';
  // In the sheet the one box at the bottom does both; on the post page replies get their own box under the comment.
  const inline = !sheet && !!replying;
  // The box being typed in (for "@" tagging).
  const [tagFor, setTagFor] = useState(topId);
  const inReplyBox = tagFor === 'reply-comment';
  const value = inReplyBox ? replyText : text;
  const setValue = inReplyBox ? setReplyText : setText;
  const onType = (el: HTMLTextAreaElement) => {
    setTagFor(el.id);
    (el.id === 'reply-comment' ? setReplyText : setText)(el.value);
    const m = /(?:^|\s)@([\p{L}\p{N}_]{0,30})$/u.exec(el.value.slice(0, el.selectionStart ?? el.value.length));
    setTagQuery(m ? m[1]! : null);
  };
  const pickTag = (p: Profile) => {
    const el = document.getElementById(tagFor) as HTMLTextAreaElement | null;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@[\p{L}\p{N}_]{0,30}$/u, `@${p.username} `);
    setValue(before + value.slice(caret));
    setTagQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };
  const q = useQuery({ queryKey: ['comments', post.id, max], queryFn: () => fetchComments(post.id, max) });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['comments', post.id] });
    void qc.invalidateQueries({ queryKey: ['post', post.id] });
    void qc.invalidateQueries({ queryKey: ['postPage', post.id] });
    void qc.invalidateQueries({ queryKey: ['feed'] });
  };

  const submit = async (e: React.FormEvent, asReply: boolean) => {
    e.preventDefault();
    const reply = asReply ? replying : null;
    const parsed = commentTextSchema.safeParse(reply && !sheet ? replyText : text);
    if (!parsed.success) {
      setError(parsed.error.issues[0]!.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const mentions = await resolveMentions(extractMentions(parsed.data));
      await addComment(db, user.uid, post, parsed.data, reply ? { to: reply.to, uid: reply.uid } : null, mentions);
      if (reply && !sheet) setReplyText('');
      else setText('');
      setTagQuery(null);
      if (reply) setReplying(null);
      refresh();
    } catch (err) {
      setError(
        isPermissionDenied(err)
          ? "Your comment couldn't be posted. Wait a few seconds and try again — or the author may have restricted comments from you."
          : friendlyError(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const comments = (q.data ?? []).filter((c) => !blocked.has(c.authorId));
  // Top-level comments, each followed by its replies (a reply whose comment is gone shows on its own).
  const ids = new Set(comments.map((c) => c.id));
  const tops = comments.filter((c) => !c.replyTo || !ids.has(c.replyTo));
  const repliesTo = (id: string) => comments.filter((c) => c.replyTo === id);
  const startReply = (c: Comment, name: string) => {
    setReplying({ to: c.replyTo && ids.has(c.replyTo) ? c.replyTo : c.id, uid: c.authorId, name, at: c.id, quote: c.text });
    setTagQuery(null);
    setTimeout(() => document.getElementById(sheet ? 'sheet-comment' : 'reply-comment')?.focus({ preventScroll: !sheet }), 0);
  };
  const quoted = answeredComment(comments);
  // Post page: keep the reply box in view — just above the keyboard while typing, and above the floating
  // bottom bar when the keyboard is closed (tester: it was hidden behind one or the other).
  const replyAt = !sheet && replying ? replying.at : null;
  useEffect(() => {
    if (!replyAt) return;
    const keep = () => {
      const box = document.querySelector<HTMLElement>('[data-reply-box]');
      if (!box) return;
      const typing = document.activeElement?.id === 'reply-comment';
      const r = box.getBoundingClientRect();
      const bottom = window.innerHeight - (typing ? 12 : 112);
      if (r.bottom > bottom) window.scrollBy({ top: r.bottom - bottom });
      else if (r.top < 96) window.scrollBy({ top: r.top - 96 });
    };
    const timers = [60, 350, 700].map((ms) => window.setTimeout(keep, ms));
    const vv = window.visualViewport;
    // The bottom bar hides while typing and comes back after: check again once it has moved.
    const soon = () => timers.push(window.setTimeout(keep, 350));
    vv?.addEventListener('resize', keep);
    window.addEventListener('resize', keep);
    document.addEventListener('focusin', soon);
    document.addEventListener('focusout', soon);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      vv?.removeEventListener('resize', keep);
      window.removeEventListener('resize', keep);
      document.removeEventListener('focusin', soon);
      document.removeEventListener('focusout', soon);
    };
  }, [replyAt]);

  const composer = (asReply: boolean) => {
    const id = asReply && !sheet ? 'reply-comment' : topId;
    const val = asReply && !sheet ? replyText : text;
    const r = asReply ? replying : null;
    return (
      <form
        onSubmit={(e) => void submit(e, asReply)}
        aria-label={r ? `Reply to ${r.name}` : undefined}
        className={`${sheet ? 'border-t border-sand-200 bg-white p-2 pb-[calc(8px+env(safe-area-inset-bottom))]' : 'rounded-2xl border border-sand-200 bg-white p-2 shadow-sm'} ${r && !sheet ? 'ring-2 ring-brand-200' : ''}`}
      >
        {r && (
          <div className="mb-1.5 flex items-start justify-between gap-2 px-2 text-xs text-gray-600">
            <span className="min-w-0">
              Replying to <strong className="text-gray-900">{r.name}</strong>
              <span className="mt-0.5 block truncate border-l-2 border-brand-300 pl-2 italic text-gray-500">{r.quote}</span>
            </span>
            <button type="button" onClick={() => setReplying(null)} className="rounded-full px-2 py-1 font-semibold hover:bg-sand-100" aria-label="Cancel reply">
              ✕
            </button>
          </div>
        )}
        {tagQuery !== null && id === tagFor && <CommentTagPicker query={tagQuery} me={user.uid} onPick={pickTag} />}
        <div className="flex items-end gap-2">
          <label htmlFor={id} className="sr-only">
            {r ? `Reply to ${r.name}` : 'Add a comment'}
          </label>
          <textarea
            id={id}
            rows={1}
            maxLength={LIMITS.commentMaxChars}
            value={val}
            onChange={(e) => onType(e.target)}
            placeholder={r ? `Reply to ${r.name}…` : 'Add a comment… (@ to tag someone)'}
            className="max-h-40 min-h-[44px] flex-1 resize-none rounded-full bg-sand-100 px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-brand-200"
          />
          <Button type="submit" busy={busy} disabled={!val.trim()}>
            {r ? 'Reply' : sheet ? 'Send' : 'Comment'}
          </Button>
        </div>
      </form>
    );
  };
  // Post page: the top box is for new comments only. Sheet: one box at the bottom for both.
  const form = canComment && composer(sheet && !!replying);
  const replyHere = (c: Comment) =>
    canComment && !sheet && replying?.at === c.id ? (
      <div className="ml-10 mt-2" data-reply-box>
        {composer(true)}
        {error && <Alert>{error}</Alert>}
      </div>
    ) : null;

  const list = q.isPending ? (
    <PageSpinner />
  ) : q.isError ? (
    <ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} />
  ) : comments.length === 0 ? (
    <p className="py-8 text-center text-sm text-gray-600">No comments yet. Start the conversation 💬</p>
  ) : (
    <ul className="space-y-3">
      {tops.map((c) => (
        <li key={c.id} className="space-y-2">
          <CommentItem comment={c} post={post} onChanged={refresh} toast={toast} onReply={canComment ? startReply : undefined} />
          {replyHere(c)}
          {repliesTo(c.id).length > 0 && (
            <ul aria-label="Replies" className="ml-10 space-y-2">
              {repliesTo(c.id).map((r) => (
                <li key={r.id}>
                  <CommentItem comment={r} post={post} onChanged={refresh} toast={toast} onReply={canComment ? startReply : undefined} reply quoted={quoted.get(r.id)} />
                  {replyHere(r)}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
  const more = q.data && q.data.length >= max && (
    <div className="flex justify-center">
      <Button variant="secondary" small onClick={() => setMax((m) => m + COMMENT_PAGE)}>
        Show more comments
      </Button>
    </div>
  );

  if (sheet)
    return (
      <>
        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">
          {list}
          {more}
        </div>
        {error && (
          <div className="px-3">
            <Alert>{error}</Alert>
          </div>
        )}
        {form || (
          <p className="border-t border-sand-200 p-3 text-center text-sm text-gray-600">You cannot comment while suspended.</p>
        )}
      </>
    );

  return (
    <section id="comments" aria-label="Comments" className="space-y-3">
      <h2 className="text-base font-bold text-gray-900">Comments</h2>
      {form}
      {error && !inline && <Alert>{error}</Alert>}
      {list}
      {more}
      {/* Room to lift the reply box above the keyboard or the bottom bar, even under the last comment. */}
      {replyAt && <div aria-hidden className="h-40" />}
    </section>
  );
}

function CommentItem({
  comment,
  post,
  onChanged,
  toast,
  onReply,
  reply = false,
  quoted,
}: {
  comment: Comment;
  post: Post;
  onChanged: () => void;
  toast: (m: string, k?: 'success' | 'error') => void;
  onReply?: (c: Comment, name: string) => void;
  reply?: boolean;
  /** The comment this reply answers, shown as a small quote. */
  quoted?: Comment;
}) {
  const { user, profile, role } = useMe();
  const { data: author } = useProfileById(comment.authorId);
  const { data: answered } = useProfileById(quoted?.authorId ?? (reply && comment.replyToUid ? comment.replyToUid : ''));
  // Likes update on the screen at once; the server copy catches up.
  const [liked, setLiked] = useState(comment.likedBy.includes(user.uid));
  const [likes, setLikes] = useState(comment.likedBy.length);
  useEffect(() => {
    setLiked(comment.likedBy.includes(user.uid));
    setLikes(comment.likedBy.length);
  }, [comment.likedBy, user.uid]);
  const toggleLike = async () => {
    const next = !liked;
    setLiked(next);
    setLikes((n) => n + (next ? 1 : -1));
    try {
      await setCommentLike(db, user.uid, post.id, comment.id, next);
    } catch (e) {
      setLiked(!next);
      setLikes((n) => n + (next ? -1 : 1));
      toast(friendlyError(e), 'error');
    }
  };
  const [reporting, setReporting] = useState(false);
  const [confirm, setConfirm] = useState<null | 'delete' | 'remove'>(null);
  const [busy, setBusy] = useState(false);
  const mine = comment.authorId === user.uid;

  const items: MenuItem[] = [];
  if (mine) items.push({ label: 'Delete comment', icon: 'trash', danger: true, onSelect: () => setConfirm('delete') });
  if (!mine && profile.status === 'active') items.push({ label: 'Report comment', icon: 'flag', onSelect: () => setReporting(true) });
  if (!mine && canModerate(role, comment.townId))
    items.push({ label: 'Remove comment (moderator)', icon: 'shield', danger: true, onSelect: () => setConfirm('remove') });

  const run = async () => {
    setBusy(true);
    try {
      if (confirm === 'delete') await deleteComment(db, post.id, comment.id, post.status === 'published');
      else await api(`/admin/posts/${post.id}/comments/${comment.id}/remove`, { json: { note: '' } });
      toast(confirm === 'delete' ? 'Comment deleted.' : 'Comment removed.');
      setConfirm(null);
      onChanged();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article aria-label={reply ? 'Reply' : 'Comment'} className="flex gap-2">
      <CommentAvatar uid={comment.authorId} />
      <div className="min-w-0 flex-1">
        <div id={`comment-${comment.id}`} className="rounded-2xl bg-white px-3 py-2 shadow-sm ring-1 ring-sand-200 transition-shadow">
          <div className="flex items-start justify-between gap-2">
            <CommentAuthor uid={comment.authorId} />
            <Menu items={items} label="Comment actions" />
          </div>
          {reply && quoted ? (
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById(`comment-${quoted.id}`);
                el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                el?.classList.add('ring-2', 'ring-brand-300');
                setTimeout(() => el?.classList.remove('ring-2', 'ring-brand-300'), 1500);
              }}
              aria-label={`Replying to: ${quoted.text.slice(0, 80)}`}
              className="mb-1 mt-0.5 block w-full rounded-lg border-l-2 border-brand-400 bg-sand-100 px-2 py-1 text-left text-xs"
            >
              <span className="font-semibold text-brand-700">↩ {answered?.displayName ?? '…'}</span>
              <span className="block truncate text-gray-600">{quoted.text}</span>
            </button>
          ) : (
            reply &&
            answered &&
            answered.uid !== comment.authorId && (
              <Link to={`/u/${answered.username}`} className="text-xs font-semibold text-brand-700">
                ↩ @{answered.username}
              </Link>
            )
          )}
          <RichText text={comment.text} />
        </div>
        <div className="mt-1 flex items-center gap-4 pl-3 text-xs text-gray-600">
          <span>{timeAgo(comment.createdAt)}</span>
          <button
            type="button"
            onClick={() => void toggleLike()}
            disabled={profile.status !== 'active'}
            aria-pressed={liked}
            aria-label={liked ? 'Unlike comment' : 'Like comment'}
            className={`inline-flex items-center gap-1 font-semibold ${liked ? 'text-pink-600' : 'hover:text-pink-600'}`}
          >
            <Icon name="heart" filled={liked} className="h-3.5 w-3.5" />
            {likes > 0 ? likes : 'Like'}
          </button>
          {onReply && (
            <button type="button" onClick={() => onReply(comment, author?.displayName ?? 'comment')} className="font-semibold hover:text-brand-700">
              Reply
            </button>
          )}
        </div>
      </div>
      <ReportDialog
        open={reporting}
        onClose={() => setReporting(false)}
        target={{
          targetType: 'comment',
          targetId: comment.id,
          targetPath: `posts/${post.id}/comments/${comment.id}`,
          townId: comment.townId,
        }}
      />
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'delete' ? 'Delete comment?' : 'Remove comment?'}>
        <p className="text-sm text-gray-700">
          {confirm === 'delete' ? 'This cannot be undone.' : 'The comment will be hidden from everyone. This is recorded in the audit log.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button variant="danger" busy={busy} onClick={run}>
            {confirm === 'delete' ? 'Delete' : 'Remove'}
          </Button>
        </div>
      </Modal>
    </article>
  );
}

/** "@" in a comment: people to tag (type at least two letters of a name). */
function CommentTagPicker({ query: q, me, onPick }: { query: string; me: string; onPick: (p: Profile) => void }) {
  const search = useQuery({ queryKey: ['tagSearch', q], queryFn: () => searchPeople(q), enabled: q.length >= 2, staleTime: 60_000 });
  const list = (search.data ?? []).filter((p) => p.uid !== me && p.status === 'active');
  return (
    <div role="listbox" aria-label="Tag someone" className="mb-2 max-h-56 overflow-y-auto rounded-2xl bg-white shadow-lg ring-1 ring-sand-200">
      {list.length === 0 ? (
        <p className="px-4 py-3 text-sm text-gray-600">{q.length < 2 ? 'Type a name to tag someone.' : search.isFetching ? 'Searching…' : 'No one found.'}</p>
      ) : (
        list.slice(0, 8).map((p) => (
          <button
            key={p.uid}
            type="button"
            role="option"
            aria-selected="false"
            // Keeps the keyboard open: the tap doesn't take focus from the comment box.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(p)}
            className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-sand-100"
          >
            <Avatar url={p.photoUrl} name={p.displayName} size={34} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-gray-900">{p.displayName}</span>
              <span className="block truncate text-xs text-gray-600">@{p.username}</span>
            </span>
          </button>
        ))
      )}
    </div>
  );
}

function CommentAvatar({ uid }: { uid: string }) {
  const { data } = useProfileById(uid);
  const pic = <Avatar url={data?.photoUrl} name={data?.displayName ?? '?'} size={36} />;
  // Tapping the picture opens the person's profile (like tapping their name).
  return data ? (
    <Link to={`/u/${data.username}`} className="shrink-0 self-start pt-1" aria-label={`${data.displayName}'s profile`}>
      {pic}
    </Link>
  ) : (
    <span className="shrink-0 pt-1">{pic}</span>
  );
}

function CommentAuthor({ uid }: { uid: string }) {
  const { data } = useProfileById(uid);
  if (!data) return <span className="text-sm font-bold text-gray-500">{data === null ? 'Deleted account' : '…'}</span>;
  return (
    <Link to={`/u/${data.username}`} className="truncate text-sm font-bold text-gray-900 hover:underline">
      {data.displayName} {(data.verified || data.official) && <VerifiedBadge gold={!!data.official} className="h-3.5 w-3.5" />}
    </Link>
  );
}


/** TikTok-style: comments slide up over the feed; the post stays where it was. */
export function CommentsSheet({ post, onClose }: { post: Post; onClose: () => void }) {
  const { profile } = useMe();
  useBackToClose(true, onClose);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(true));
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      cancelAnimationFrame(t);
      document.removeEventListener('keydown', key);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  const n = post.commentCount;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Comments">
      <button className={`absolute inset-0 bg-black/40 transition-opacity ${shown ? 'opacity-100' : 'opacity-0'}`} aria-label="Close comments" onClick={onClose} />
      <div
        className={`absolute inset-x-0 bottom-0 mx-auto flex h-[75vh] max-w-[600px] flex-col rounded-t-3xl bg-white shadow-2xl transition-transform duration-300 ${shown ? 'translate-y-0' : 'translate-y-full'}`}
      >
        <div className="relative flex items-center justify-center border-b border-sand-200 py-3">
          <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-sand-200" />
          <h2 className="mt-1 text-sm font-bold text-gray-900">
            {n} {n === 1 ? 'comment' : 'comments'}
          </h2>
          <button onClick={onClose} className="absolute right-2 top-1.5 rounded-full p-2 text-gray-600 hover:bg-sand-100" aria-label="Close">
            ×
          </button>
        </div>
        <Comments post={post} canComment={profile.status === 'active'} sheet />
      </div>
    </div>
  );
}

/**
 * For each reply, the comment it answers: the latest comment in its thread by the person it answers, written
 * before it (the thread's first comment if none). Worked out from the comments already loaded: no extra reads.
 */
function answeredComment(comments: Comment[]): Map<string, Comment> {
  const byId = new Map(comments.map((c) => [c.id, c]));
  const out = new Map<string, Comment>();
  for (const r of comments) {
    const top = r.replyTo ? byId.get(r.replyTo) : undefined;
    if (!top) continue;
    const at = r.createdAt?.getTime() ?? Infinity;
    const earlier = comments.filter(
      (c) => (c.id === top.id || c.replyTo === top.id) && c.id !== r.id && c.authorId === r.replyToUid && (c.createdAt?.getTime() ?? 0) < at,
    );
    earlier.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    out.set(r.id, earlier[0] ?? top);
  }
  return out;
}
