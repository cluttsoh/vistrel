import "server-only";

import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";

export type OrgKind = "church" | "school" | "business" | "other";
export type OrgRole = "owner" | "admin" | "editor" | "contributor";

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

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, slug, kind, status, time_zone")
    .eq("slug", slug)
    .maybeSingle<Organization>();
  if (!org) notFound();

  const [{ data: memberships }, { data: session }] = await Promise.all([
    supabase.from("memberships").select("role").eq("org_id", org.id).eq("user_id", userId),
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
  ]);

  const rank: OrgRole[] = ["owner", "admin", "editor", "contributor"];
  const roles = (memberships ?? []).map((m) => m.role as OrgRole);
  const role = rank.find((r) => roles.includes(r)) ?? null;

  const supportMode = (session?.mode as "view" | "assist" | undefined) ?? (role ? null : "view");
  const canManage = role === "owner" || role === "admin" || supportMode === "assist";
  // Playlists and schedules: editors and up. Uploads: every member.
  const canEdit = canManage || role === "editor";
  const canUpload = canEdit || role === "contributor";

  return { supabase, userId, org, role, supportMode, canManage, canEdit, canUpload, words: vocabulary(org.kind) };
}
