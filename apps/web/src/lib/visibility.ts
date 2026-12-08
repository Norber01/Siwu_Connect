import { canModerate } from '@siwu/shared';
import { useMe } from '../auth/AuthProvider';
import type { Post } from './types';

/**
 * Who sees a post: "All Akpafu" posts are for everyone; "This town only" posts are for members of that town (and the
 * author, and admins/moderators who look after that town). Members from other towns see only that town's public posts.
 */
export function canSeePost(p: Pick<Post, 'visibility' | 'townId' | 'authorId'>, me: { uid: string; hometownId: string }, role: Parameters<typeof canModerate>[0]): boolean {
  return p.visibility === 'akpafu' || p.townId === me.hometownId || p.authorId === me.uid || canModerate(role, p.townId);
}

/** The check above for the signed-in member. */
export function useCanSeePost(): (p: Pick<Post, 'visibility' | 'townId' | 'authorId'>) => boolean {
  const { user, profile, role } = useMe();
  return (p) => canSeePost(p, { uid: user.uid, hometownId: profile.hometownId }, role);
}
