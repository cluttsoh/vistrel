// Who may do what, and where, inside one organization. Pure functions so the
// pages and the tests agree with the database rules (supabase/migrations/
// 20261217010000_approvals_and_campus_library.sql), which are the real guard.

export type OrgRole = "owner" | "admin" | "editor" | "contributor";

/** One membership: a role church-wide (campusId null) or at one campus. */
export interface Access {
  role: OrgRole;
  campusId: string | null;
}

export interface Campus {
  id: string;
  name: string;
}

export const ROLE_RANK: OrgRole[] = ["owner", "admin", "editor", "contributor"];
const PUBLISHERS: OrgRole[] = ["owner", "admin", "editor"];

export function bestRole(roles: OrgRole[]): OrgRole | null {
  return ROLE_RANK.find((r) => roles.includes(r)) ?? null;
}

/**
 * The caller's best role for content owned by a campus. Null campus = the
 * shared library, which needs a church-wide role.
 */
export function roleAt(access: Access[], campusId: string | null): OrgRole | null {
  return bestRole(access.filter((a) => a.campusId === null || a.campusId === campusId).map((a) => a.role));
}

/** Owners, admins and editors publish directly there, and approve others' work. */
export function canPublishAt(access: Access[], campusId: string | null, assist = false): boolean {
  if (assist) return true;
  const r = roleAt(access, campusId);
  return r !== null && PUBLISHERS.includes(r);
}

/** Owners and admins manage screens, groups, screen times and people there. */
export function canManageAt(access: Access[], campusId: string | null, assist = false): boolean {
  if (assist) return true;
  const r = roleAt(access, campusId);
  return r === "owner" || r === "admin";
}

/** Roles this person may give at a campus (owners: all; admins: editor and contributor). */
export function assignableAt(access: Access[], campusId: string | null, assist = false): OrgRole[] {
  if (assist || roleAt(access, campusId) === "owner") return [...ROLE_RANK];
  return roleAt(access, campusId) === "admin" ? ["editor", "contributor"] : [];
}

/** Can an item owned by itemCampus be used from targetCampus? */
export function usableAt(itemCampus: string | null, shared: boolean, targetCampus: string | null): boolean {
  return itemCampus === null || shared || itemCampus === targetCampus;
}

/** Where new work lands by default: church-wide members start in the shared library. */
export function homeCampus(access: Access[]): string | null {
  if (access.length === 0 || access.some((a) => a.campusId === null)) return null;
  return access[0].campusId;
}

/**
 * The places the caller may add content to (null = shared library), in the
 * order to offer them. publish = only where they publish directly.
 */
export function placesFor(access: Access[], campuses: Campus[], opts: { publish?: boolean; assist?: boolean } = {}): (string | null)[] {
  const ok = (c: string | null) =>
    opts.publish ? canPublishAt(access, c, opts.assist) : opts.assist || roleAt(access, c) !== null;
  return [null, ...campuses.map((c) => c.id)].filter(ok);
}

export function campusName(campuses: Campus[], id: string | null, shared = "Shared library"): string {
  if (id === null) return shared;
  return campuses.find((c) => c.id === id)?.name ?? "Another campus";
}
