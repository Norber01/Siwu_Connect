import { useQuery } from '@tanstack/react-query';
import { collection, getDocs } from 'firebase/firestore';
import { db } from './firebase';

export interface TownInfo {
  photoUrl: string | null;
  about: string;
}

/** The five town pages' picture and description (set by the Super Admin). Read by everyone. */
export function useTownInfo() {
  return useQuery({
    queryKey: ['towns-info'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const snap = await getDocs(collection(db, 'towns'));
      const out: Record<string, TownInfo> = {};
      snap.forEach((d) => {
        const x = d.data();
        out[d.id] = { photoUrl: (x.photoUrl as string | null | undefined) ?? null, about: (x.about as string | undefined) ?? '' };
      });
      return out;
    },
  });
}
