"use server";

// Church-side team management. Row-level security decides who may do what:
// owners manage everyone, admins manage editors and contributors.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cleanEmail, ensureAccount, isOrgRole } from "@/lib/admin/accounts";
import { loadOrg } from "@/lib/tenant";

function back(slug: string, kind: "error" | "notice", message: string): never {
  redirect(`/o/${slug}/settings?${kind}=${encodeURIComponent(message)}`);
}

export async function inviteTeammate(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId, canManage, campuses, managePlaces } = await loadOrg(slug);
  if (!canManage) back(slug, "error", "Only owners and admins can invite people.");
  const rawCampus = String(formData.get("campus_id") ?? "");
  const campusId = campuses.some((c) => c.id === rawCampus) ? rawCampus : null;
  if (!managePlaces.includes(campusId)) back(slug, "error", "You can invite people only to your own campus.");
  const role = String(formData.get("role"));
  if (!isOrgRole(role)) back(slug, "error", "Pick a role.");
  let email: string;
  try {
    email = cleanEmail(formData.get("email"));
  } catch (e) {
    back(slug, "error", (e as Error).message);
  }

  const { data: open } = await supabase.from("invitations").select("id").eq("org_id", org.id).eq("email", email).is("accepted_at", null).maybeSingle();
  const expires = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const { error } = open
    ? await supabase.from("invitations").update({ role, campus_id: campusId, expires_at: expires }).eq("id", open.id)
    : await supabase.from("invitations").insert({ org_id: org.id, email, role, campus_id: campusId, invited_by: userId });
  if (error) {
    back(
      slug,
      "error",
      error.code === "42501"
        ? "Admins can invite editors and contributors to their own campus. Ask an owner to add owners and admins."
        : error.message,
    );
  }

  // RLS accepted the invitation, so the caller may invite: now make sure the account exists.
  const account = await ensureAccount(email);
  revalidatePath(`/o/${slug}/settings`);
  back(
    slug,
    "notice",
    account.email === "sent"
      ? `Invitation emailed to ${email}.`
      : account.email === "existing"
        ? `${email} already has a Vistrel Cloud account. They'll see ${org.name} next time they sign in.`
        : `${email} is invited, but the email didn't go out. Ask them to sign in at this site with their email, or contact Vistrel support for a sign-in link.`,
  );
}

export async function cancelInvitation(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org } = await loadOrg(slug);
  await supabase.from("invitations").delete().eq("id", String(formData.get("id"))).eq("org_id", org.id).is("accepted_at", null);
  revalidatePath(`/o/${slug}/settings`);
}

async function wouldLeaveNoOwner(supabase: Awaited<ReturnType<typeof loadOrg>>["supabase"], orgId: string, membershipId: string) {
  const { data: owners } = await supabase.from("memberships").select("id").eq("org_id", orgId).eq("role", "owner");
  return (owners ?? []).length <= 1 && (owners ?? []).some((o) => o.id === membershipId);
}

export async function setTeammateRole(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, campuses } = await loadOrg(slug);
  const id = String(formData.get("id"));
  const role = String(formData.get("role"));
  const rawCampus = formData.get("campus_id");
  // Only sent when the church has campuses; "" = every campus.
  const campusPatch = rawCampus === null ? {} : { campus_id: campuses.some((c) => c.id === rawCampus) ? String(rawCampus) : null };
  if (!isOrgRole(role)) back(slug, "error", "Pick a role.");
  if (role !== "owner" && (await wouldLeaveNoOwner(supabase, org.id, id))) {
    back(slug, "error", `${org.name} needs at least one owner. Make someone else owner first.`);
  }
  const { data, error } = await supabase.from("memberships").update({ role, ...campusPatch }).eq("id", id).eq("org_id", org.id).select("id");
  if (error?.code === "23505") back(slug, "error", "That person already has a role there.");
  if (error || !data?.length) back(slug, "error", "You can't change that person's role.");
  revalidatePath(`/o/${slug}/settings`);
}

export async function removeTeammate(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const id = String(formData.get("id"));
  if (await wouldLeaveNoOwner(supabase, org.id, id)) back(slug, "error", "You're the only owner, so you can't be removed.");
  const { data, error } = await supabase.from("memberships").delete().eq("id", id).eq("org_id", org.id).select("user_id");
  if (error || !data?.length) back(slug, "error", "You can't remove that person.");
  if (data[0].user_id === userId) redirect("/o");
  revalidatePath(`/o/${slug}/settings`);
}

/** Your own "email me when a screen goes offline" choice for this organization. */
export async function setAlertEmail(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId, role } = await loadOrg(slug);
  if (!role) back(slug, "error", "Only members of this organization get alert emails.");
  const on = formData.get("email_offline") === "on";
  const { error } = await supabase
    .from("alert_preferences")
    .upsert({ org_id: org.id, user_id: userId, email_offline: on, updated_at: new Date().toISOString() });
  if (error) back(slug, "error", "Alert settings turn on once the pending database update is applied.");
  revalidatePath(`/o/${slug}/settings`);
  back(slug, "notice", on ? "You'll get an email when a screen goes offline." : "You won't get offline emails.");
}
