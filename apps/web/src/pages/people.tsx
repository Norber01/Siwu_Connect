import { IosInstallSteps } from '../components/InstallPrompt';
import { PhotoViewer } from '../components/PhotoViewer';
import { installApp, isInstalled, isIos, useCanInstall } from '../lib/install';
import { syncPush } from '../lib/push';
import { PushSettingsCard } from '../components/PushSettings';
import { useEffect, useState } from 'react';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { COUNTRIES, RESIDENCE_OPTIONS, ROLE_LABELS, TOWNS, canSuspend, hasAdminAccess, isSuperAdmin, profileSchema, townName, townShortName } from '@siwu/shared';
import { useAuth, useMe } from '../auth/AuthProvider';
import { useCanSeePost } from '../lib/visibility';
import { api } from '../lib/api';
import { db } from '../lib/firebase';
import { blockUser, setBirthday, setHomeVisit, unblockUser, updateBio, updateProfile } from '../lib/ops';
import { FriendActions } from '../components/FriendButton';
import { PeopleSuggest } from '../components/PeopleSuggest';
import { useShowActivity } from '../lib/activity';
import { ThemePicker } from '../components/theme';
import { fetchMyLikes, fetchProfile, fetchProfileByUsername, fetchSellerListings, searchPeople, searchPosts } from '../lib/queries';
import { FeedbackDialog, InviteButton } from '../components/extras';
import { formatPrice } from '../lib/util';
import type { Profile } from '../lib/types';
import { friendlyError } from '../lib/util';
import { Feed } from '../components/Feed';
import { TownPicture } from '../components/TownBanner';
import { useTownInfo } from '../lib/towns';
import { CARDS_FOR_EVERYONE, setCardsLook, setClassicLook, useCardsSwitch, useClassicSwitch } from '../lib/look';
import { useFeed } from '../lib/hooks';
import { fetchSavedPosts } from '../lib/queries';
import type { Post } from '../lib/types';
import { Icon, type IconName } from '../components/Icon';
import { useAutoplay } from '../lib/autoplay';
import { Menu, type MenuItem } from '../components/Menu';
import { PostCard } from '../components/PostCard';
import { type ProfileDraft, ProfileFields } from '../components/ProfileFields';
import { ReportDialog } from '../components/ReportDialog';
import { useToast } from '../components/Toast';
import {
  Alert,
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  PageSpinner,
  SelectField,
  TextField,
} from '../components/ui';

export function MyProfileRedirect() {
  const { profile } = useMe();
  return <Navigate to={`/u/${profile.username}`} replace />;
}

function residenceText(p: Profile): string | null {
  if (!p.residence) return null;
  if (p.residence === 'abroad') {
    const c = COUNTRIES.find((x) => x.code === p.countryCode);
    return c && c.code !== 'OTHER' ? `Lives in ${c.name}` : 'Lives outside Ghana';
  }
  return RESIDENCE_OPTIONS.find((r) => r.id === p.residence)?.label ?? null;
}

export function ProfilePage() {
  const { username = '' } = useParams();
  const { user, role, blocked } = useMe();
  const { setBlocked } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [viewPhoto, setViewPhoto] = useState(false);
  const q = useQuery({ queryKey: ['profileByUsername', username], queryFn: () => fetchProfileByUsername(username) });
  const [reporting, setReporting] = useState(false);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const [busy, setBusy] = useState(false);
  const townInfo = useTownInfo();

  if (q.isPending) return <PageSpinner />;
  if (q.isError) return <ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} />;
  const p = q.data;
  if (!p) return <EmptyState title="User not found" icon="user">No one has the username @{username}.</EmptyState>;

  const isMe = p.uid === user.uid;
  const isBlocked = blocked.has(p.uid);

  const toggleBlock = async () => {
    try {
      if (isBlocked) await unblockUser(db, user.uid, p.uid);
      else await blockUser(db, user.uid, p.uid);
      setBlocked(p.uid, !isBlocked);
      toast(isBlocked ? `You unblocked @${p.username}.` : `You blocked @${p.username}. You won't see their posts or comments.`);
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };

  const toggleTester = async () => {
    try {
      await api(`/admin/users/${p.uid}/${p.tester ? 'untester' : 'tester'}`, { json: {} });
      toast(p.tester ? 'Removed from the pilot.' : `@${p.username} is now a pilot tester 🧪`);
      await q.refetch();
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };

  const toggleVerified = async () => {
    try {
      await api(`/admin/users/${p.uid}/${p.verified ? 'unverify' : 'verify'}`, { json: { note: '' } });
      toast(p.verified ? 'Verified badge removed.' : `@${p.username} is now verified ✔`);
      await q.refetch();
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };

  const suspend = async () => {
    setBusy(true);
    try {
      await api(`/admin/users/${p.uid}/${p.status === 'active' ? 'suspend' : 'restore'}`, { json: { note: '' } });
      toast(p.status === 'active' ? 'User suspended.' : 'User restored.');
      setConfirmSuspend(false);
      await q.refetch();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const items: MenuItem[] = [];
  if (!isMe) {
    items.push({ label: isBlocked ? 'Unblock user' : 'Block user', icon: 'ban', onSelect: toggleBlock });
    items.push({ label: 'Report user', icon: 'flag', onSelect: () => setReporting(true) });
    if (canSuspend(role, p.hometownId))
      items.push({
        label: p.status === 'active' ? 'Suspend user (admin)' : 'Restore user (admin)',
        icon: 'shield',
        danger: p.status === 'active',
        onSelect: () => setConfirmSuspend(true),
      });
  }
  if (canSuspend(role, p.hometownId))
    items.push({
      label: p.verified ? 'Remove verified badge (admin)' : 'Verify account (admin)',
      icon: 'check',
      onSelect: toggleVerified,
    });

  const residence = residenceText(p);

  return (
    <div className="space-y-4">
      {/* Cover: their hometown's picture (the hills drawing until the Super Admin adds one), then a card with the photo, name and details. */}
      <div className="-mx-4 !-mt-3">
        <div className={`${townInfo.data?.[p.hometownId]?.photoUrl ? 'h-40' : 'h-28'} overflow-hidden`} data-testid="profile-cover">
          <TownPicture townId={p.hometownId} />
        </div>
      </div>
      <Card className="-mt-10 overflow-visible rounded-3xl shadow-md">
        <div className="px-4 pb-5">
          <div className="-mt-9 flex items-end justify-between">
            {p.photoUrl ? (
              <button type="button" onClick={() => setViewPhoto(true)} aria-label={`View ${p.displayName}'s photo`} className="rounded-[30%] bg-white p-1">
                <Avatar url={p.photoUrl} name={p.displayName} size={88} square ring />
              </button>
            ) : (
              <span className="rounded-[30%] bg-white p-1">
                <Avatar url={p.photoUrl} name={p.displayName} size={88} square ring />
              </span>
            )}
            {viewPhoto && p.photoUrl && <PhotoViewer url={p.photoUrl} title={p.displayName} onClose={() => setViewPhoto(false)} />}
            <Menu items={items} label="Profile actions" />
          </div>
          <h1 className="mt-2 text-xl font-extrabold text-gray-900">
            {p.displayName} {(p.verified || p.official) && <VerifiedBadge gold={!!p.official} className="h-5 w-5" />} {p.vibe && <span aria-label="vibe">{p.vibe}</span>}
          </h1>
          <p className="text-sm text-gray-600">@{p.username}</p>
          {p.official && p.officialTitle && (
            <p className="mt-1 inline-flex items-center gap-1 rounded-lg bg-gold-100 px-3 py-1 text-sm font-bold text-gold-800">
              <VerifiedBadge gold className="h-4 w-4" /> {p.officialTitle}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Link to={`/towns/${p.hometownId}`} className="rounded-lg bg-gold-100 px-2.5 py-1 text-xs font-bold text-gold-800">
              🏡 From Akpafu {townShortName(p.hometownId)}
            </Link>
            {residence && <span className="rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800">📍 {residence}</span>}
            {p.homeVisitUntil && p.homeVisitUntil.getTime() > Date.now() && p.homeVisitTown && (
              <span className="rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-bold text-white">
                🏡 In {townShortName(p.homeVisitTown)} now · until {p.homeVisitUntil.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              </span>
            )}
            {p.tester && <span className="rounded-lg bg-gold-400 px-2.5 py-1 text-xs font-bold text-[#0f2f41]">🧪 Pilot tester</span>}
            {p.birthdayKey && (
              <span className="rounded-lg bg-gold-100 px-2.5 py-1 text-xs font-bold text-gold-800">
                🎂 {MONTHS[Number(p.birthdayKey.slice(0, 2)) - 1]} {Number(p.birthdayKey.slice(3))}
              </span>
            )}
          </div>
          {p.bio && <p className="mt-2 whitespace-pre-wrap text-[15px] text-gray-800">{p.bio}</p>}
          {p.createdAt && (
            <p className="mt-2 text-xs text-gray-600">Joined {p.createdAt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>
          )}
          {p.status === 'suspended' && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This account is suspended.</p>
          )}
          {!isMe && !isBlocked && (
            <div className="mt-4 flex flex-wrap gap-2">
              <FriendActions uid={p.uid} name={p.displayName} />
            </div>
          )}
          {hasAdminAccess(role) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-sand-100 p-2">
              <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-gray-600">
                <Icon name="shield" className="h-4 w-4" /> Admin
              </span>
              {canSuspend(role, p.hometownId) ? (
                <>
                  <Button small variant={p.verified ? 'secondary' : 'primary'} onClick={toggleVerified}>
                    {p.verified ? 'Remove verified badge' : '✔ Verify account'}
                  </Button>
                  <Button small variant="secondary" onClick={toggleTester}>
                    {p.tester ? 'Remove from pilot' : '🧪 Make pilot tester'}
                  </Button>
                  {isSuperAdmin(role) && (
                    <SuperAdminTools
                      uid={p.uid}
                      official={p.official}
                      officialTitle={p.officialTitle}
                      hometownId={p.hometownId}
                      onDone={() => void q.refetch()}
                    />
                  )}
                </>
              ) : (
                <span className="text-xs text-gray-700">
                  Only a Super Admin{p.hometownId ? ` or the Town Admin for ${townName(p.hometownId)}` : ''} can verify this member. You are signed in as{' '}
                  <strong>{role ? ROLE_LABELS[role.role] : ''}</strong>
                  {role && role.role === 'town_admin' && role.townIds.length > 0 && ` for ${role.townIds.map(townName).join(', ')}`}.
                </span>
              )}
            </div>
          )}
          {isMe && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button small icon="edit" onClick={() => navigate('/settings')}>
                Edit profile
              </Button>
              <Button variant="secondary" small icon="settings" onClick={() => navigate('/settings')}>
                Settings
              </Button>
            </div>
          )}
        </div>
      </Card>

      {!isBlocked && <SellerListings uid={p.uid} />}

      {isBlocked ? (
        <EmptyState title="You blocked this user" icon="ban">
          Unblock them to see their posts.
        </EmptyState>
      ) : (
        <ProfileTabs uid={p.uid} isMe={isMe} />
      )}

      <ReportDialog
        open={reporting}
        onClose={() => setReporting(false)}
        target={{ targetType: 'user', targetId: p.uid, targetPath: `users/${p.uid}`, townId: p.hometownId }}
      />
      <Modal
        open={confirmSuspend}
        onClose={() => setConfirmSuspend(false)}
        title={p.status === 'active' ? `Suspend @${p.username}?` : `Restore @${p.username}?`}
      >
        <p className="text-sm text-gray-700">
          {p.status === 'active'
            ? 'They will still be able to read, but not post, comment, like or report. This is recorded in the audit log.'
            : 'They will be able to post and comment again. This is recorded in the audit log.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmSuspend(false)}>
            Cancel
          </Button>
          <Button variant={p.status === 'active' ? 'danger' : 'primary'} busy={busy} onClick={suspend}>
            {p.status === 'active' ? 'Suspend' : 'Restore'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

export function SearchPage() {
  const { user, blocked } = useMe();
  const canSee = useCanSeePost();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const term = params.get('q') ?? '';
  const tab = params.get('tab') === 'people' ? 'people' : 'posts';
  const town = params.get('town') ?? '';

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const posts = useQuery({
    queryKey: ['search', 'posts', term, town],
    queryFn: async () => {
      const items = await searchPosts(term, town || null);
      return { items, liked: await fetchMyLikes(user.uid, items.map((p) => p.id)) };
    },
    enabled: tab === 'posts' && term.trim().length >= 2,
  });
  const people = useQuery({
    queryKey: ['search', 'people', term],
    queryFn: () => searchPeople(term),
    enabled: tab === 'people' && term.trim().length >= 2,
  });
  const active = tab === 'posts' ? posts : people;

  return (
    <div className="space-y-4">
      <PageHeader title="Search" />
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: text.trim() });
        }}
        className="flex gap-2"
      >
        <TextField
          label="Search"
          className="flex-1 [&_label]:sr-only"
          type="search"
          placeholder={tab === 'posts' ? 'Search posts' : 'Search people by name or username'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" icon="search" aria-label="Search" />
      </form>
      {text.trim() !== term.trim() && <PeopleSuggest text={text} />}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1 rounded-xl bg-sand-200 p-1">
          {(['posts', 'people'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => update({ tab: t === 'posts' ? '' : 'people' })}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold capitalize ${tab === t ? 'bg-white text-brand-900 shadow-sm' : 'text-gray-600'}`}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === 'posts' && (
          <SelectField label="Town" className="[&_label]:sr-only" value={town} onChange={(e) => update({ town: e.target.value })}>
            <option value="">All towns</option>
            {TOWNS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </SelectField>
        )}
      </div>

      {term.trim().length < 2 ? (
        <EmptyState title="Find posts and people" icon="search">
          Type at least two characters. Search matches whole words in posts, and the start of names or usernames.
        </EmptyState>
      ) : active.isPending ? (
        <PageSpinner />
      ) : active.isError ? (
        <ErrorState message={friendlyError(active.error)} onRetry={() => active.refetch()} />
      ) : tab === 'posts' ? (
        posts.data!.items.filter((p) => !blocked.has(p.authorId) && canSee(p)).length ? (
          <div className="-mx-4 border-t border-sand-200 px-4">
            {posts.data!.items
              .filter((p) => !blocked.has(p.authorId) && canSee(p))
              .map((p) => (
                <PostCard key={p.id} post={p} liked={posts.data!.liked.get(p.id) ?? null} />
              ))}
          </div>
        ) : (
          <EmptyState title={`No posts match "${term}"`} icon="search" />
        )
      ) : people.data!.length ? (
        <ul className="space-y-2">
          {people.data!.map((p) => (
            <li key={p.uid}>
              <Link to={`/u/${p.username}`} className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-3 hover:border-brand-300">
                <Avatar url={p.photoUrl} name={p.displayName} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-gray-900">
                    {p.displayName} {(p.verified || p.official) && <VerifiedBadge gold={!!p.official} className="h-4 w-4" />}
                  </span>
                  <span className="block text-sm text-gray-600">
                    @{p.username} · {townName(p.hometownId)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={`No people match "${term}"`} icon="user" />
      )}
    </div>
  );
}

export function SettingsPage() {
  const { section: sectionId } = useParams();
  const { user, profile, blocked, role } = useMe();
  const { signOut, setBlocked } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ProfileDraft>({
    displayName: profile.displayName,
    hometownId: profile.hometownId as ProfileDraft['hometownId'],
    residence: profile.residence ?? '',
    countryCode: profile.countryCode ?? '',
    photoUrl: profile.photoUrl,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const blockedList = useQuery({
    queryKey: ['blockedProfiles', [...blocked].join(',')],
    queryFn: () => Promise.all([...blocked].map((uid) => fetchProfile(uid))),
    enabled: blocked.size > 0,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = profileSchema.safeParse({
      displayName: draft.displayName,
      hometownId: draft.hometownId,
      residence: draft.residence || null,
      countryCode: draft.countryCode || null,
    });
    if (!p.success) {
      setErrors(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await updateProfile(db, user.uid, { ...p.data, photoUrl: draft.photoUrl, username: profile.username });
      if (p.data.hometownId !== profile.hometownId) void syncPush(user.uid, true); // town news and matches follow the new hometown
      toast('Profile saved.');
    } catch (err) {
      toast(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const section = SETTINGS_SECTIONS.find((x) => x.id === sectionId);
  const blockedCard = (
    <Card className="p-5">
      <h2 className="mb-2 text-base font-bold text-gray-900">Blocked people</h2>
      {blocked.size === 0 ? (
        <p className="text-sm text-gray-600">You haven't blocked anyone.</p>
      ) : blockedList.isPending ? (
        <PageSpinner />
      ) : (
        <ul className="divide-y divide-sand-100">
          {(blockedList.data ?? []).map((p, i) => {
            const uid = [...blocked][i]!;
            return (
              <li key={uid} className="flex items-center justify-between gap-3 py-2">
                <span className="truncate text-sm">{p ? `${p.displayName} (@${p.username})` : 'Deleted account'}</span>
                <Button
                  variant="secondary"
                  small
                  onClick={async () => {
                    try {
                      await unblockUser(db, user.uid, uid);
                      setBlocked(uid, false);
                    } catch (e) {
                      toast(friendlyError(e), 'error');
                    }
                  }}
                >
                  Unblock
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );

  // Settings home: a WhatsApp-style list. Each row opens its own page.
  if (!section) {
    return (
      <div className="space-y-4">
        <PageHeader title="Settings" back />
        <Link to="/settings/profile" className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sand-200 hover:bg-sand-50">
          <Avatar url={profile.photoUrl} name={profile.displayName} size={64} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-bold text-gray-900">{profile.displayName}</span>
            <span className="block truncate text-sm text-gray-600">{profile.bio || `@${profile.username} · ${townName(profile.hometownId)}`}</span>
          </span>
          <Icon name="edit" className="h-5 w-5 shrink-0 text-gray-500" />
        </Link>
        <nav aria-label="Settings" className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-sand-200">
          <ul className="divide-y divide-sand-100">
            {SETTINGS_SECTIONS.map((x) => (
              <li key={x.id}>
                <Link to={`/settings/${x.id}`} className="flex items-center gap-4 px-4 py-3.5 hover:bg-sand-50">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-800">
                    <Icon name={x.icon} className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-gray-900">{x.title}</span>
                    <span className="block truncate text-sm text-gray-500">{x.sub}</span>
                  </span>
                  <span aria-hidden className="text-gray-400">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-wrap justify-center gap-2">
          <InviteButton />
          <InstallAppButton />
        </div>
        <p className="pb-4 text-center text-xs text-gray-500">Siwu Connect · Five towns, one community</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={section.title} back />
      {section.id === 'profile' && (
        <>
          <Card className="p-5">
            <h2 className="mb-4 text-base font-bold text-gray-900">Profile</h2>
            {profile.status === 'active' ? (
              <form onSubmit={save} className="space-y-5" noValidate>
                <p className="text-sm text-gray-600">
                  Username: <strong>@{profile.username}</strong> (cannot be changed)
                </p>
                <ProfileFields draft={draft} set={(patch) => setDraft((d) => ({ ...d, ...patch }))} errors={errors} lockHometown />
                <Button type="submit" busy={busy}>
                  Save profile
                </Button>
              </form>
            ) : (
              <Alert kind="warning">Your account is suspended, so your profile cannot be edited.</Alert>
            )}
          </Card>
          <BioCard />
          <ExtrasCard />
        </>
      )}
      {section.id === 'privacy' && (
        <>
          <ActivityCard />
          {blockedCard}
        </>
      )}
      {section.id === 'notifications' && <PushSettingsCard />}
      {section.id === 'media' && <AutoplayCard />}
      {section.id === 'appearance' && (
        <Card className="p-5">
          <h2 className="mb-2 text-base font-bold text-gray-900">Theme</h2>
          <ThemePicker />
        </Card>
      )}
      {section.id === 'appearance' && isSuperAdmin(role) && (CARDS_FOR_EVERYONE ? <ClassicLookCard /> : <CardsLookCard />)}
      {section.id === 'help' && (
        <Card className="space-y-3 p-5">
          <p className="text-sm text-gray-600">You're one of the first members. Tell us what to improve, and invite family and friends.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon="message" onClick={() => setFeedbackOpen(true)}>
              Send feedback
            </Button>
            <InviteButton />
            <Button variant="ghost" icon="towns" onClick={() => navigate('/towns')}>
              Browse towns
            </Button>
          </div>
          <p className="text-sm">
            <Link to="/rules" className="text-brand-800 underline">Community rules</Link> ·{' '}
            <Link to="/privacy" className="text-brand-800 underline">Privacy notice</Link> ·{' '}
            <Link to="/child-safety" className="text-brand-800 underline">Child safety</Link>
          </p>
        </Card>
      )}
      {section.id === 'account' && (
        <Card className="space-y-3 p-5">
          <p className="text-sm text-gray-600">Signed in as {user.email ?? 'Google account'}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={async () => { await signOut(); navigate('/welcome'); }}>
              Sign out
            </Button>
            <Button variant="ghost" className="text-red-700" onClick={() => setDeleteOpen(true)}>
              Delete my account
            </Button>
          </div>
        </Card>
      )}

      <DeleteAccountDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} username={profile.username} />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </div>
  );
}

const SETTINGS_SECTIONS: { id: string; title: string; sub: string; icon: IconName }[] = [
  { id: 'profile', title: 'Profile', sub: 'Name, photo, hometown, bio, birthday, "I\'m home"', icon: 'user' },
  { id: 'privacy', title: 'Privacy', sub: 'Active status, blocked people', icon: 'shield' },
  { id: 'notifications', title: 'Notifications', sub: 'Messages, friends, matches, news', icon: 'bell' },
  { id: 'media', title: 'Videos and data', sub: 'Autoplay videos', icon: 'play' },
  { id: 'appearance', title: 'Appearance', sub: 'Light or dark', icon: 'eye' },
  { id: 'help', title: 'Help and feedback', sub: 'Send feedback, community rules, privacy', icon: 'message' },
  { id: 'account', title: 'Account', sub: 'Email, sign out, delete account', icon: 'settings' },
];

/** "Install the app" (hidden once installed): one tap on Android/computers, steps on iPhone. */
function InstallAppButton() {
  const canInstall = useCanInstall();
  const toast = useToast();
  const [steps, setSteps] = useState(false);
  if (isInstalled()) return null;
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        icon="phone"
        onClick={() => {
          if (canInstall) void installApp();
          else if (isIos()) setSteps(true);
          else toast("Open your browser's menu (⋮) and choose Install app or Add to Home screen.");
        }}
      >
        Install the app
      </Button>
      <Modal open={steps} onClose={() => setSteps(false)} title="Install on iPhone">
        <IosInstallSteps />
      </Modal>
    </>
  );
}

/** Super Admins: make someone an official (gold badge + title), or correct their hometown. */
function SuperAdminTools({
  uid,
  official,
  officialTitle,
  hometownId,
  onDone,
}: {
  uid: string;
  official: boolean;
  officialTitle: string | null;
  hometownId: string;
  onDone: () => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState<null | 'official' | 'town'>(null);
  const [title, setTitle] = useState(officialTitle ?? '');
  const [town, setTown] = useState(hometownId);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done);
      setOpen(null);
      onDone();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {official ? (
        <Button small variant="secondary" busy={busy} onClick={() => void run(() => api(`/admin/users/${uid}/unofficial`, { json: {} }), 'No longer an official.')}>
          Remove official
        </Button>
      ) : (
        <Button small variant="secondary" onClick={() => setOpen('official')}>
          👑 Make official
        </Button>
      )}
      <Button small variant="secondary" onClick={() => setOpen('town')}>
        Change hometown
      </Button>
      <Modal open={open === 'official'} onClose={() => setOpen(null)} title="Make official">
        <p className="mb-3 text-sm text-gray-700">
          Officials get a gold badge. Nobody can send them friend requests; anyone can send them a message, which they accept or
          decline. Their posts show first in every feed for a day and notify everyone.
        </p>
        <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Chief of Akpafu Odomi, Assembly Member" maxLength={60} />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(null)}>
            Cancel
          </Button>
          <Button busy={busy} disabled={title.trim().length < 2} onClick={() => void run(() => api(`/admin/users/${uid}/official`, { json: { title } }), 'Now an official 🟡')}>
            Make official
          </Button>
        </div>
      </Modal>
      <Modal open={open === 'town'} onClose={() => setOpen(null)} title="Change hometown">
        <p className="mb-3 text-sm text-gray-700">Members can't change their hometown themselves. It decides their town chat and where they post.</p>
        <SelectField label="Hometown" value={town} onChange={(e) => setTown(e.target.value)}>
          {TOWNS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(null)}>
            Cancel
          </Button>
          <Button busy={busy} disabled={town === hometownId} onClick={() => void run(() => api(`/admin/users/${uid}/hometown`, { json: { townId: town } }), 'Hometown changed.')}>
            Save
          </Button>
        </div>
      </Modal>
    </>
  );
}

function AutoplayCard() {
  const [on, setOn] = useAutoplay();
  return (
    <Card className="p-5">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>
          <span className="block font-semibold text-gray-900">Autoplay videos</span>
          <span className="block text-sm text-gray-600">
            Videos in the feed start playing (without sound) when you scroll to them. Turn this off to save data — then tap a
            video to play it. On slow connections a lighter copy is used. This setting is for this phone only.
          </span>
        </span>
      </label>
    </Card>
  );
}

function DeleteAccountDialog({ open, onClose, username }: { open: boolean; onClose: () => void; username: string }) {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) {
      setConfirmText('');
      setError(null);
    }
  }, [open]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      // Deletion runs in small steps; keep going until the server says it's done.
      let step = 0;
      for (let i = 0; i < 100; i++) {
        const r = await api<{ done: boolean; next?: number }>(`/me/delete-account?step=${step}`);
        if (r.done) break;
        step = r.next ?? step;
      }
      await signOut().catch(() => {});
      navigate('/welcome', { replace: true });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Delete your account?">
      <div className="space-y-4 text-sm text-gray-700">
        <p>
          Your profile will be removed and the text of all your posts and comments will be erased. Your username will be
          freed. This cannot be undone.
        </p>
        <TextField label={`Type ${username} to confirm`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="none" />
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" busy={busy} disabled={confirmText.trim().toLowerCase() !== username} onClick={run}>
            Delete account
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SellerListings({ uid }: { uid: string }) {
  const { user } = useMe();
  const mine = uid === user.uid;
  const q = useQuery({ queryKey: ['sellerListings', uid], queryFn: () => fetchSellerListings(uid, mine) });
  if (!q.data?.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-base font-bold text-gray-900">For sale</h2>
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {q.data.map((l) => (
          <li key={l.id} className="w-36 shrink-0">
            <Link to={`/market/${l.id}`} className="block overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-sm">
              {l.imageUrl ? (
                <img src={l.imageUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              ) : (
                <div className="flex aspect-square items-center justify-center bg-brand-50 text-brand-300">
                  <Icon name="cart" className="h-10 w-10" />
                </div>
              )}
              <div className="p-2">
                <p className="truncate text-sm font-bold">{l.title}</p>
                <p className="text-xs font-black text-brand-700">{l.status === 'sold' ? 'SOLD' : l.status === 'pending' ? '⏳ Awaiting approval' : l.status === 'rejected' ? 'Not approved' : formatPrice(l.price, l.priceUnit)}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Birthday (shared with the community on the day) and "I'm home" visits. */
function ExtrasCard() {
  const { user, profile } = useMe();
  const toast = useToast();
  const [month, setMonth] = useState(profile.birthdayKey?.slice(0, 2) ?? '');
  const [day, setDay] = useState(profile.birthdayKey?.slice(3) ?? '');
  const visiting = profile.homeVisitUntil && profile.homeVisitUntil.getTime() > Date.now();
  const [town, setTown] = useState(profile.homeVisitTown ?? profile.hometownId);
  const [until, setUntil] = useState(() => {
    const d = profile.homeVisitUntil ?? new Date(Date.now() + 14 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const run = async (fn: () => Promise<void>, done: string) => {
    try {
      await fn();
      toast(done);
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  };
  const maxDate = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Card className="space-y-5 p-5">
      <div>
        <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-gray-900">
          <Icon name="cake" className="h-5 w-5" /> Birthday
        </h2>
        <p className="mb-2 text-sm text-gray-600">Optional. On your birthday the community sees "🎂 Birthdays today". Only the day and month are shared.</p>
        <div className="grid grid-cols-2 gap-2">
          <SelectField label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">—</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1).padStart(2, '0')}>
                {m}
              </option>
            ))}
          </SelectField>
          <SelectField label="Day" value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((d) => (
              <option key={d} value={d}>
                {Number(d)}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="mt-2 flex gap-2">
          <Button small disabled={!month || !day} onClick={() => run(() => setBirthday(db, user.uid, `${month}-${day}`), 'Birthday saved 🎂')}>
            Share my birthday
          </Button>
          {profile.birthdayKey && (
            <Button small variant="ghost" onClick={() => run(() => setBirthday(db, user.uid, null), 'Birthday hidden.')}>
              Stop sharing
            </Button>
          )}
        </div>
      </div>
      <div className="border-t border-sand-200 pt-4">
        <h2 className="mb-1 text-base font-bold text-gray-900">🏡 I'm home</h2>
        <p className="mb-2 text-sm text-gray-600">Visiting home? It shows on your profile until the date you choose, and your friends get a notification so you can meet up.</p>
        {visiting && (
          <p className="mb-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
            You're visiting {townName(profile.homeVisitTown ?? '')} until {profile.homeVisitUntil!.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <SelectField label="Town" value={town} onChange={(e) => setTown(e.target.value)}>
            {TOWNS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.shortName}
              </option>
            ))}
          </SelectField>
          <TextField label="Until" type="date" min={today} max={maxDate} value={until} onChange={(e) => setUntil(e.target.value)} />
        </div>
        <div className="mt-2 flex gap-2">
          <Button
            small
            disabled={!until}
            onClick={() =>
              run(() => setHomeVisit(db, user.uid, { townId: town, until: new Date(`${until}T23:59:00`) }), "Welcome home! 🏡 Your friends have been told.")
            }
          >
            {visiting ? 'Update' : "I'm home"}
          </Button>
          {visiting && (
            <Button small variant="ghost" onClick={() => run(() => setHomeVisit(db, user.uid, null), 'Visit cleared.')}>
              I've left
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

function ActivityCard() {
  const [show, setShow] = useShowActivity();
  return (
    <Card className="p-5">
      <h2 className="mb-1 text-base font-bold text-gray-900">Privacy</h2>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={show} onChange={(e) => setShow(e.target.checked)} />
        <span>
          <span className="block font-semibold text-gray-900">Show when I'm active</span>
          <span className="block text-sm text-gray-600">
            Friends see "Active now" and a green dot. If you turn this off, you also won't see when others are active.
          </span>
        </span>
      </label>
    </Card>
  );
}

const VIBES = ['🔥', '⚽', '🎶', '📚', '🙏🏾', '💚', '😎', '🌍', '💼', '🎨', '🍲', '✨'];

function BioCard() {
  const { user, profile } = useMe();
  const toast = useToast();
  const [bio, setBio] = useState(profile.bio);
  const [vibe, setVibe] = useState(profile.vibe);
  const [busy, setBusy] = useState(false);
  if (profile.status !== 'active') return null;
  const save = async () => {
    setBusy(true);
    try {
      await updateBio(db, user.uid, bio, vibe);
      toast('Profile updated ✨');
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-base font-bold text-gray-900">Bio & vibe</h2>
      <TextField label="Bio" maxLength={160} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="e.g. Footballer from Todzi ⚽ · living in Accra" hint={`${bio.length}/160`} />
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-gray-800">Your vibe</legend>
        <div className="flex flex-wrap gap-1.5">
          {VIBES.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVibe(vibe === v ? '' : v)}
              aria-pressed={vibe === v}
              className={`h-11 w-11 rounded-full text-xl ${vibe === v ? 'bg-brand-100 ring-2 ring-brand-600' : 'bg-sand-100'}`}
            >
              {v}
            </button>
          ))}
        </div>
      </fieldset>
      <Button onClick={save} busy={busy}>
        Save bio
      </Button>
    </Card>
  );
}

/** A post as a square tile: its first photo (or video frame), or its words on a coloured square. */
function PostTile({ post }: { post: Post }) {
  const m = post.media[0];
  const pic = m ? (m.type === 'image' ? (m.thumbUrl ?? m.url) : m.posterUrl) : null;
  return (
    <Link to={`/p/${post.id}`} className="relative block aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-brand-600 to-brand-800" aria-label="Open post">
      {pic ? (
        <img src={pic} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      ) : m?.type === 'video' ? (
        <span className="block h-full w-full bg-black" />
      ) : (
        <span className="line-clamp-5 p-2 text-[11px] font-bold leading-snug text-white">{post.text || '🔁 Repost'}</span>
      )}
      {m?.type === 'video' && (
        <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/50 p-1 text-white">
          <Icon name="play" filled className="h-3 w-3" />
        </span>
      )}
      {post.media.length > 1 && <span className="absolute right-1.5 top-1.5 rounded-md bg-black/50 px-1 text-[10px] font-bold text-white">{post.media.length}</span>}
    </Link>
  );
}

/** Posts (full), Photos (grid of posts with photos or videos) and, on your own profile, Saved. */
function ProfileTabs({ uid, isMe }: { uid: string; isMe: boolean }) {
  const [tab, setTab] = useState<'posts' | 'photos' | 'saved'>('posts');
  const tabs = [
    { id: 'posts' as const, label: 'Posts' },
    { id: 'photos' as const, label: 'Photos & videos' },
    ...(isMe ? [{ id: 'saved' as const, label: 'Saved' }] : []),
  ];
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Profile" className="flex rounded-2xl bg-sky-100 p-1 dark:bg-white/10">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 rounded-xl px-2 py-2 text-[13px] font-bold ${tab === t.id ? 'bg-white text-gray-900 shadow-sm dark:bg-white/20 dark:text-white' : 'text-brand-700 dark:text-sky-200'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'posts' && <Feed key={uid} feed={{ kind: 'author', uid }} emptyTitle="No posts yet" />}
      {tab === 'photos' && <MediaGrid uid={uid} />}
      {tab === 'saved' && <SavedGrid uid={uid} />}
    </div>
  );
}

function MediaGrid({ uid }: { uid: string }) {
  const { blocked } = useMe();
  const canSee = useCanSeePost();
  const posts = useFeed({ kind: 'author', uid });
  if (posts.isPending) return <PageSpinner />;
  if (!posts.data) return <ErrorState message={friendlyError(posts.error)} onRetry={() => posts.refetch()} />;
  const items = posts.data.pages.flatMap((pg) => pg.items).filter((x) => x.media.length && !blocked.has(x.authorId) && canSee(x));
  if (!items.length) return <EmptyState title="No photos or videos yet" icon="camera" />;
  return (
    <>
      <div className="grid grid-cols-3 gap-1.5">
        {items.map((x) => (
          <PostTile key={x.id} post={x} />
        ))}
      </div>
      {posts.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" busy={posts.isFetchingNextPage} onClick={() => posts.fetchNextPage()}>
            Load more
          </Button>
        </div>
      )}
    </>
  );
}

function SavedGrid({ uid }: { uid: string }) {
  const q = useQuery({ queryKey: ['saved', uid], queryFn: () => fetchSavedPosts(uid) });
  if (q.isPending) return <PageSpinner />;
  if (q.isError) return <ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data.length)
    return (
      <EmptyState title="Nothing saved yet" icon="bookmark">
        Tap Save under any post to keep it here.
      </EmptyState>
    );
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {q.data.map((x) => (
        <PostTile key={x.id} post={x} />
      ))}
    </div>
  );
}

/** Super Admin only: try the photo-cards look on this phone before anyone else sees it. */
function ClassicLookCard() {
  const on = useClassicSwitch();
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">Classic posts (preview)</h2>
          <p className="mt-1 text-sm text-gray-600">
            Plain full-width posts: name, caption, then the photo or video in its own shape. Only you see it, on this phone.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Classic posts (preview)"
          onClick={() => setClassicLook(!on)}
          className={`relative mt-1 h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-brand-600' : 'bg-sand-200'}`}
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
    </Card>
  );
}

function CardsLookCard() {
  const on = useCardsSwitch();
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">Photo cards (preview)</h2>
          <p className="mt-1 text-sm text-gray-600">
            Posts as big rounded photo cards, and a new bottom bar. Only you see it, on this phone. Turn it off any time.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Photo cards (preview)"
          onClick={() => setCardsLook(!on)}
          className={`relative mt-1 h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-brand-600' : 'bg-sand-200'}`}
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
    </Card>
  );
}
