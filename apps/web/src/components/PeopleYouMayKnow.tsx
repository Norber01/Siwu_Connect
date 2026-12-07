import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { townShortName } from '@siwu/shared';
import { useMe } from '../auth/AuthProvider';
import { api } from '../lib/api';
import { useFriendships } from '../lib/friends';
import { useProfileById } from '../lib/hooks';
import { FriendActions } from './FriendButton';
import { Avatar } from './ui';
import { VerifiedBadge } from './VerifiedBadge';

interface Suggestion {
  uid: string;
  mutual: number;
  sameTown: boolean;
}

const HIDDEN_KEY = 'siwu.suggestions.hidden';

function readHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Suggestions are worked out at most every 12 hours per phone (each time costs database reads). */
const CACHE_HOURS = 12;

async function loadSuggestions(uid: string): Promise<{ people: Suggestion[] }> {
  const key = `siwu.suggestions.${uid}`;
  try {
    const c = JSON.parse(localStorage.getItem(key) ?? 'null') as { at: number; people: Suggestion[] } | null;
    if (c && Array.isArray(c.people) && Date.now() - c.at < CACHE_HOURS * 3600_000) return { people: c.people };
  } catch {
    /* nothing saved */
  }
  const r = await api<{ people: Suggestion[] }>('/friends/suggestions', { method: 'GET' });
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), people: r.people }));
  } catch {
    /* private mode */
  }
  return r;
}

/**
 * "People you may know": friends of your friends (most mutual friends first), then people from your hometown.
 * Tap × to stop seeing someone here (remembered on this phone).
 */
export function PeopleYouMayKnow({ max = 12 }: { max?: number }) {
  const { profile, blocked } = useMe();
  const f = useFriendships();
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const q = useQuery({
    queryKey: ['friendSuggestions', profile.uid],
    queryFn: () => loadSuggestions(profile.uid),
    staleTime: Infinity,
    gcTime: Infinity,
    enabled: profile.status === 'active',
    retry: 1,
  });
  const hide = (uid: string) => {
    const next = [...new Set([...hidden, uid])].slice(-300);
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* private mode: forget on reload */
    }
  };
  // People I already sent a request to stay on the card (it shows "Requested"); friends and blocks drop off.
  const people = (q.data?.people ?? [])
    .filter((p) => !hidden.includes(p.uid) && !blocked.has(p.uid) && f.get(p.uid)?.status !== 'accepted' && !f.get(p.uid)?.incoming)
    .slice(0, max);
  if (f.loading || !people.length) return null;
  return (
    <section aria-label="People you may know" className="rounded-2xl border border-sand-200 bg-white p-3 shadow-sm">
      <h2 className="mb-2 text-sm font-bold text-gray-900">👋 People you may know</h2>
      <ul className="-mx-3 flex gap-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none]" data-no-swipe>
        {people.map((p) => (
          <li key={p.uid}>
            <SuggestionCard s={p} onHide={() => hide(p.uid)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SuggestionCard({ s, onHide }: { s: Suggestion; onHide: () => void }) {
  const { data: p } = useProfileById(s.uid);
  if (!p) return null;
  const why = s.mutual > 0 ? `${s.mutual} mutual ${s.mutual === 1 ? 'friend' : 'friends'}` : `From ${townShortName(p.hometownId)}`;
  return (
    <div className="relative flex w-40 shrink-0 flex-col items-center rounded-2xl bg-sand-50 p-3 text-center ring-1 ring-sand-200">
      <button
        type="button"
        onClick={onHide}
        className="absolute right-1 top-1 rounded-full px-2 py-0.5 text-gray-500 hover:bg-sand-200"
        aria-label={`Hide ${p.displayName} from suggestions`}
      >
        ×
      </button>
      <Link to={`/u/${p.username}`} className="block min-w-0 max-w-full">
        <Avatar url={p.photoUrl} name={p.displayName} size={60} />
        <span className="mt-1 block truncate text-sm font-bold text-gray-900">
          {p.displayName} {p.verified && <VerifiedBadge className="h-3.5 w-3.5" />}
        </span>
        <span className="block truncate text-[11px] text-gray-600">{why}</span>
      </Link>
      <div className="mt-2 flex flex-col items-stretch gap-1 [&>*]:w-full [&>*]:whitespace-nowrap">
        <FriendActions uid={p.uid} name={p.displayName} />
      </div>
    </div>
  );
}
