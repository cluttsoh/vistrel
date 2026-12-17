import "server-only";

import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { assignableAt, bestRole, canManageAt, canPublishAt, homeCampus, placesFor, type Access, type Campus, type OrgRole } from "@/lib/access";

export type OrgKind = "church" | "school" | "business" | "other";
export type { OrgRole } from "@/lib/access";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  kind: OrgKind;
  status: "active" | "suspended" | "disconnected";
  time_zone: string;
}

/**
 * Wording that changes with the kind of organization. Churches are first,
 * but nothing in the UI should hard-code "church".
 */
export function vocabulary(kind: OrgKind) {
  const base = {
    church: { org: "church", Org: "Church", site: "campus", Site: "Campus", people: "staff and volunteers" },
    school: { org: "school", Org: "School", site: "building", Site: "Building", people: "staff" },
    business: { org: "business", Org: "Business", site: "location", Site: "Location", people: "team" },
    other: { org: "organization", Org: "Organization", site: "location", Site: "Location", people: "team" },
  } as const;
  return base[kind];
}

/**
 * Loads an organization by slug for the current user. RLS decides whether the
 * user can see it (member, or staff with read access). Also reports how the
 * user is looking at it: as a member, or as staff viewing / assisting.
 */
export async function loadOrg(slug: string) {
  const { supabase, userId } = await requireUser();

  const findOrg = () =>
    supabase.from("organizations").select("id, name, slug, kind, status, time_zone").eq("slug", slug).maybeSingle<Organization>();
  let { data: org } = await findOrg();
  if (!org) {
    // Someone invited while already signed in (or following a deep link from
    // an invite email) hasn't been through the picker that accepts invitations.
    const { data: joined } = await supabase.rpc("accept_pending_invitations");
    if (Array.isArray(joined) && joined.length > 0) ({ data: org } = await findOrg());
  }
  if (!org) notFound();

  const [{ data: memberships }, { data: session }, { data: campusRows }] = await Promise.all([
    supabase.from("memberships").select("role, campus_id").eq("org_id", org.id).eq("user_id", userId),
    supabase
      .from("support_sessions")
      .select("id, mode, reason, expires_at")
      .eq("org_id", org.id)
      .eq("staff_user_id", userId)
      .is("ended_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("campuses").select("id, name").eq("org_id", org.id).order("name"),
  ]);

  const access: Access[] = (memberships ?? []).map((m) => ({ role: m.role as OrgRole, campusId: (m.campus_id as string | null) ?? null }));
  const campuses: Campus[] = (campusRows ?? []).map((c) => ({ id: c.id as string, name: c.name as string }));
  const role = bestRole(access.map((a) => a.role));

  const supportMode = (session?.mode as "view" | "assist" | undefined) ?? (role ? null : "view");
  const assist = supportMode === "assist";
  const canManage = role === "owner" || role === "admin" || assist;
  // Playlists and schedules: editors and up (somewhere). Uploads: every member.
  // Campus limits are checked per item with canPublishAt / the database.
  const canEdit = canManage || role === "editor";
  const canUpload = canEdit || role === "contributor";
  /** Publishes directly (and approves others' work) at this campus; null = shared library. */
  const canPublish = (campusId: string | null) => canPublishAt(access, campusId, assist);
  /** Manages screens, groups, screen times and people at this campus; null = church-wide. */
  const canManageScreen = (campusId: string | null) => canManageAt(access, campusId, assist);
  /** Roles this person may give someone at that campus. */
  const assignable = (campusId: string | null) => assignableAt(access, campusId, assist);
  /** Contributors: they suggest changes, which an editor approves. */
  const needsApproval = !canEdit && canUpload;

  return {
    supabase,
    userId,
    org,
    role,
    supportMode,
    canManage,
    canEdit,
    canUpload,
    canPublish,
    canManageScreen,
    assignable,
    needsApproval,
    access,
    campuses,
    homeCampusId: homeCampus(access),
    /** Where the caller can add content (null = shared library). */
    uploadPlaces: placesFor(access, campuses, { assist }),
    publishPlaces: placesFor(access, campuses, { publish: true, assist }),
    /** Where the caller manages screens and people (null = church-wide). */
    managePlaces: [null, ...campuses.map((c) => c.id)].filter((c) => canManageAt(access, c, assist)),
    words: vocabulary(org.kind),
  };
}
