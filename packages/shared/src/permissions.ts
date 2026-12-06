import type { Role } from './constants';
import { TOWN_IDS } from './towns';

/**
 * Role hierarchy (founder-confirmed 2026-11-23):
 *  - Super Admin: everything a Town Admin or Moderator can do, in every town,
 *    plus roles, platform settings, town configuration and the audit log.
 *  - Town Admin: moderation, announcements and pins in assigned towns. Nothing to do with members
 *    (no suspending, verifying or pilot testers; founder decision 2026-12-06).
 *  - Moderator and Assistant moderator (one each, founder decision 2026-11-25): review reports, remove/restore
 *    content and approve listings in every town. Same powers; the Moderator leads.
 *  - Sports reporter: create matches and post live score updates (no moderation powers).
 *
 * The same rules are mirrored in firestore.rules and enforced in the Worker.
 * The web app uses these helpers only to decide what to show.
 */
export interface AdminRole {
  role: Role;
  townIds: string[];
}

export const isSuperAdmin = (r: AdminRole | null | undefined): boolean => r?.role === 'super_admin';

/** Roles that look after every town (their townIds list is empty). */
export const coversAllTowns = (r: AdminRole | null | undefined): boolean =>
  r?.role === 'super_admin' || r?.role === 'moderator' || r?.role === 'assistant_moderator';

function inScope(r: AdminRole, townId: string): boolean {
  if (r.role === 'super_admin' || r.role === 'moderator' || r.role === 'assistant_moderator') return true;
  if (r.role === 'reporter') return false;
  return r.townIds.includes(townId);
}

/** Review reports, remove/restore posts and comments. */
export function canModerate(r: AdminRole | null | undefined, townId: string): boolean {
  if (!r) return false;
  return inScope(r, townId);
}

/** Publish/edit announcements and pin posts. `townId` may be 'all' (platform-wide). */
export function canAnnounce(r: AdminRole | null | undefined, townId: string): boolean {
  if (!r) return false;
  if (r.role === 'super_admin') return true;
  if (r.role === 'town_admin') return townId !== 'all' && r.townIds.includes(townId);
  return false;
}

/** Suspend, restore, verify or mark as a pilot tester a member whose hometown is `townId`: Super Admin only. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function canSuspend(r: AdminRole | null | undefined, townId: string): boolean {
  return r?.role === 'super_admin';
}

export const canManageRoles = isSuperAdmin;
export const canViewAuditLog = isSuperAdmin;

/** Any moderation role — used to show the Admin area link (reporters only manage sports). */
export const hasAdminAccess = (r: AdminRole | null | undefined): boolean => !!r && r.role !== 'reporter';

/** Create matches and post live updates in the Sports Centre: every role, including reporters. */
export const canReportSports = (r: AdminRole | null | undefined): boolean => !!r;

/** Reporters limited to some towns manage only matches involving those towns (no towns = all towns). */
export function canReportMatch(r: AdminRole | null | undefined, m: { home: { townId: string | null }; away: { townId: string | null } }): boolean {
  if (!r) return false;
  if (r.role !== 'reporter' || r.townIds.length === 0) return true;
  return (!!m.home.townId && r.townIds.includes(m.home.townId)) || (!!m.away.townId && r.townIds.includes(m.away.townId));
}

/**
 * The towns a member belongs to: they use these towns' chat rooms and post in them (plus everything Akpafu-wide).
 * Members: their hometown. Town admins: also the towns they look after. Super Admins: every town.
 */
export function myTowns(hometownId: string, r: AdminRole | null | undefined): string[] {
  if (r?.role === 'super_admin') return [...TOWN_IDS];
  const towns = new Set([hometownId]);
  if (r?.role === 'town_admin') for (const t of r.townIds) towns.add(t);
  return TOWN_IDS.filter((t) => towns.has(t));
}
