/**
 * Categories for businesses, jobs, scholarships and training. Admins keep the list for each kind
 * (Admin → Categories); until they change it, these starting lists are used. Members can still type
 * their own ("Other"), and admins see those as suggestions to add.
 */
import { useQuery } from '@tanstack/react-query';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { EntryKind } from './ops';

export const DEFAULT_CATEGORIES: Record<EntryKind, string[]> = {
  business: [
    'Food & drinks',
    'Shop & provisions',
    'Tailoring & fashion',
    'Hair & beauty',
    'Phone & electronics',
    'Building & construction',
    'Farming & produce',
    'Transport',
    'Events & catering',
    'Health',
    'Lessons & tutoring',
  ],
  job: ['Teaching', 'Farming', 'Driving', 'Construction', 'Sales & shop', 'Office & admin', 'Health', 'IT & computers', 'Hospitality', 'Security'],
  scholarship: ['SHS', 'University', 'Postgraduate', 'Abroad', 'Vocational'],
  training: ['Apprenticeship', 'IT & computers', 'Tailoring', 'Catering', 'Driving', 'Business skills'],
};

export const MAX_CATEGORY = 40;

export async function fetchCategories(kind: EntryKind): Promise<string[]> {
  const snap = await getDoc(doc(db, 'categories', kind));
  const names = snap.exists() ? (snap.data().names as unknown) : null;
  return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : DEFAULT_CATEGORIES[kind];
}

export function useCategories(kind: EntryKind) {
  return useQuery({ queryKey: ['categories', kind], queryFn: () => fetchCategories(kind), staleTime: 10 * 60_000 });
}

/** Admins: save the list for one kind. */
export async function saveCategories(kind: EntryKind, names: string[], uid: string): Promise<void> {
  const clean = [...new Set(names.map((n) => n.replace(/\s+/g, ' ').trim().slice(0, MAX_CATEGORY)).filter(Boolean))].slice(0, 60);
  await setDoc(doc(db, 'categories', kind), { names: clean, updatedBy: uid, updatedAt: serverTimestamp() });
}

/** Categories members typed themselves (newest listings), that are not on the list yet: suggestions for admins. */
export async function fetchSuggestedCategories(kind: EntryKind, current: string[]): Promise<string[]> {
  const snap = await getDocs(
    query(collection(db, 'directory'), where('kind', '==', kind), where('status', '==', 'active'), orderBy('createdAt', 'desc'), limit(100)),
  );
  const have = new Set(current.map((c) => c.toLowerCase()));
  const seen = new Map<string, string>();
  for (const d of snap.docs) {
    const c = String(d.data().category ?? '').trim();
    if (c && !have.has(c.toLowerCase()) && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
  }
  return [...seen.values()].slice(0, 20);
}
