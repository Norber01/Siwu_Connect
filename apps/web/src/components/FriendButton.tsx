import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMe } from '../auth/AuthProvider';
import { db } from '../lib/firebase';
import { useFriendships } from '../lib/friends';
import { api } from '../lib/api';
import { openAdminDm, openDm, openRequestDm, removeFriendship } from '../lib/ops';
import { useProfileById } from '../lib/hooks';
import { friendlyError, isPermissionDenied } from '../lib/util';
import { useToast } from './Toast';
import { Button, Modal } from './ui';

/**
 * Add friend → Requested → Friends. Friends can chat privately and see each other's stories.
 * Shows "Message" once you are friends.
 */
export function FriendActions({ uid, name, small = true }: { uid: string; name: string; small?: boolean }) {
  const { user, profile, role } = useMe();
  const f = useFriendships();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const superAdmin = role?.role === 'super_admin';
  const rel = f.get(uid);
  const first = name.split(' ')[0];
  const { data: target } = useProfileById(uid);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      toast(
        isPermissionDenied(e)
          ? `Could not do that right now. If ${first} blocked you or you blocked them, requests are not possible; otherwise wait a moment and try again.`
          : friendlyError(e),
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  if (uid === user.uid || f.loading) return null;
  const active = profile.status === 'active';

  // The Super Admin can message anyone straight away (no friend request), as well as the usual friend buttons.
  if (superAdmin && (!rel || (target?.official && rel.status !== 'accepted'))) {
    return (
      <>
        <Button small={small} icon="message" busy={busy} disabled={!active} onClick={() => act(async () => navigate(`/chat/${await openAdminDm(db, user.uid, uid)}`))}>
          Message
        </Button>
        {!target?.official && !rel && (
          <Button
            small={small}
            variant="secondary"
            icon="plus"
            disabled={busy || !active}
            onClick={() => act(() => api(`/friends/${uid}`, { json: {} }), `Friend request sent to ${first}.`)}
          >
            Add friend
          </Button>
        )}
      </>
    );
  }

  // Officials don't take friend requests: anyone can send them a message, which they accept or decline.
  if (target?.official && rel?.status !== 'accepted')
    return (
      <Button
        small={small}
        icon="message"
        busy={busy}
        disabled={!active}
        onClick={() => act(async () => navigate(`/chat/${await openRequestDm(db, user.uid, uid)}`))}
      >
        Message
      </Button>
    );

  if (!rel)
    return (
      <Button
        small={small}
        icon="plus"
        busy={busy}
        disabled={!active}
        onClick={() =>
          act(async () => {
            const { result: r } = await api<{ result: string }>(`/friends/${uid}`, { json: {} });
            toast(
              r === 'accepted'
                ? `${first} had already asked — you are now friends 🎉`
                : r === 'friends'
                  ? `You and ${first} are already friends.`
                  : r === 'already'
                    ? 'You already sent a request.'
                    : `Friend request sent to ${first}.`,
            );
          })
        }
      >
        Add friend
      </Button>
    );
  if (rel.status === 'pending' && rel.incoming)
    return (
      <>
        <Button small={small} icon="check" busy={busy} disabled={!active} onClick={() => act(() => api(`/friends/${uid}`, { json: {} }), `You and ${first} are now friends 🎉`)}>
          Accept request
        </Button>
        <Button small={small} variant="secondary" disabled={busy} onClick={() => act(() => removeFriendship(db, user.uid, uid), 'Request declined.')}>
          Decline
        </Button>
      </>
    );
  if (rel.status === 'pending')
    return (
      <Button small={small} variant="secondary" busy={busy} onClick={() => act(() => removeFriendship(db, user.uid, uid), 'Request cancelled.')}>
        Requested · Cancel
      </Button>
    );
  return (
    <>
      <Button
        small={small}
        icon="message"
        disabled={busy || !active}
        onClick={() => act(async () => navigate(`/chat/${await openDm(db, user.uid, uid)}`))}
      >
        Message
      </Button>
      <Button small={small} variant="secondary" icon="check" onClick={() => setConfirm(true)}>
        Friends
      </Button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Unfriend ${first}?`}>
        <p className="text-sm text-gray-700">You will no longer be able to message each other or see each other's stories.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            busy={busy}
            onClick={() =>
              act(async () => {
                await removeFriendship(db, user.uid, uid);
                setConfirm(false);
              }, `You unfriended ${first}.`)
            }
          >
            Unfriend
          </Button>
        </div>
      </Modal>
    </>
  );
}

/**
 * A small "+ Add" pill for post headers: posts reach everyone, so anyone can add the poster from there.
 * Only shown to someone who is not yet friends (and has no request either way) with a non-official poster.
 */
export function AddFriendPill({ uid }: { uid: string }) {
  const { user, profile } = useMe();
  const f = useFriendships();
  const toast = useToast();
  const { data: target } = useProfileById(uid);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const rel = f.get(uid);

  if (uid === user.uid || f.loading || !target || target.official || profile.status !== 'active') return null;
  if (rel && !sent) return null;
  const first = target.displayName.split(' ')[0];

  if (sent)
    return (
      <span className="shrink-0 rounded-full bg-gray-100 px-2.5 py-1 text-[11.5px] font-bold text-gray-500">
        {rel?.status === 'accepted' ? 'Friends' : 'Requested'}
      </span>
    );

  return (
    <button
      type="button"
      aria-label={`Add ${target.displayName} as a friend`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { result: r } = await api<{ result: string }>(`/friends/${uid}`, { json: {} });
          setSent(true);
          toast(
            r === 'accepted'
              ? `${first} had already asked — you are now friends 🎉`
              : r === 'friends'
                ? `You and ${first} are already friends.`
                : r === 'already'
                  ? 'You already sent a request.'
                  : `Friend request sent to ${first}.`,
          );
        } catch (e) {
          toast(
            isPermissionDenied(e)
              ? `Could not do that right now. If ${first} blocked you or you blocked them, requests are not possible.`
              : friendlyError(e),
            'error',
          );
        } finally {
          setBusy(false);
        }
      }}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-brand-600 px-2.5 py-1 text-[11.5px] font-bold text-brand-700 hover:bg-brand-50 active:scale-95 disabled:opacity-60"
    >
      <span aria-hidden="true" className="text-[13px] leading-none">+</span> Add
    </button>
  );
}
