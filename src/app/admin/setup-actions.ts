"use server";

// Staff setup tools: people, organization details, campuses, staff accounts,
// demo organizations and panel setup. Everything that used to need SQL.
// Each action checks the caller's staff role first, then uses the service role
// (these tables are service-only or need cross-tenant writes) and writes the audit log.

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { enqueueProgramRefresh } from "@/lib/publish/enqueue";
import {
  cleanEmail,
  createSignInLink,
  ensureAccount,
  findUserId,
  isMissingColumn,
  isOrgRole,
  isStaffRole,
  writeStaffAudit,
} from "@/lib/admin/accounts";
import { loadModelForRegistration, loadSource } from "@/lib/admin/catalog";

const DB_UPDATE_NEEDED =
  "This needs the latest database update (staff_setup.sql). Paste it in Supabase > SQL Editor, then try again.";

function back(path: string, kind: "error" | "notice", message: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(message)}`);
}

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function validTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// People in an organization
// ---------------------------------------------------------------------------

export async function inviteMember(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const role = str(formData, "role");
  if (!isOrgRole(role)) back(page, "error", "Pick a role.");
  let email: string;
  try {
    email = cleanEmail(formData.get("email"));
  } catch (e) {
    back(page, "error", (e as Error).message);
  }

  const admin = createAdminClient();
  const existing = await findUserId(email, admin);
  if (existing) {
    const { data: member } = await admin.from("memberships").select("id").eq("org_id", orgId).eq("user_id", existing).maybeSingle();
    if (member) back(page, "error", `${email} is already on this team. Change their role below instead.`);
  }

  // One open invitation per email per organization: refresh it if it exists.
  const expires = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const { data: open } = await admin.from("invitations").select("id").eq("org_id", orgId).eq("email", email).is("accepted_at", null).maybeSingle();
  const { error } = open
    ? await admin.from("invitations").update({ role, invited_by: userId, expires_at: expires }).eq("id", open.id)
    : await admin.from("invitations").insert({ org_id: orgId, email, role, invited_by: userId, expires_at: expires });
  if (error) back(page, "error", error.message);

  const account = await ensureAccount(email);
  await writeStaffAudit({ orgId, actorId: userId, action: "member.invite", entityType: "invitations", details: { email, role, email_outcome: account.email } }, admin);
  revalidatePath(page);
  back(page, "notice", account.email === "sent" ? `Invitation emailed to ${email}.` : `${email} is invited. ${account.note}`);
}

export async function resendInvitation(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const admin = createAdminClient();
  const { data: invite } = await admin.from("invitations").select("id, email").eq("id", str(formData, "id")).eq("org_id", orgId).maybeSingle();
  if (!invite) back(page, "error", "That invitation is gone.");
  await admin.from("invitations").update({ expires_at: new Date(Date.now() + 14 * 86_400_000).toISOString() }).eq("id", invite.id);
  const account = await ensureAccount(invite.email);
  await writeStaffAudit({ orgId, actorId: userId, action: "member.invite_resend", entityType: "invitations", entityId: invite.id, details: { email: invite.email } }, admin);
  revalidatePath(page);
  back(page, "notice", account.email === "sent" ? `Invitation emailed again to ${invite.email}.` : `Invitation renewed for 14 days. ${account.note}`);
}

export async function revokeInvitation(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const admin = createAdminClient();
  const { data: invite } = await admin.from("invitations").delete().eq("id", str(formData, "id")).eq("org_id", orgId).is("accepted_at", null).select("email").maybeSingle();
  if (invite) await writeStaffAudit({ orgId, actorId: userId, action: "member.invite_revoke", entityType: "invitations", details: { email: invite.email } }, admin);
  revalidatePath(page);
}

async function ownerCount(admin: ReturnType<typeof createAdminClient>, orgId: string) {
  const { count } = await admin.from("memberships").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("role", "owner");
  return count ?? 0;
}

export async function changeMemberRole(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const role = str(formData, "role");
  if (!isOrgRole(role)) back(page, "error", "Pick a role.");
  const admin = createAdminClient();
  const { data: member } = await admin.from("memberships").select("id, role, user_id").eq("id", str(formData, "id")).eq("org_id", orgId).maybeSingle();
  if (!member) back(page, "error", "That person isn't on this team any more.");
  if (member.role === "owner" && role !== "owner" && (await ownerCount(admin, orgId)) <= 1) {
    back(page, "error", "Every organization needs at least one owner. Make someone else owner first.");
  }
  const { error } = await admin.from("memberships").update({ role }).eq("id", member.id);
  if (error) back(page, "error", error.message);
  await writeStaffAudit({ orgId, actorId: userId, action: "member.role", entityType: "memberships", entityId: member.id, details: { from: member.role, to: role } }, admin);
  revalidatePath(page);
}

export async function removeMember(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const admin = createAdminClient();
  const { data: member } = await admin.from("memberships").select("id, role, user_id").eq("id", str(formData, "id")).eq("org_id", orgId).maybeSingle();
  if (!member) back(page, "error", "That person isn't on this team any more.");
  if (member.role === "owner" && (await ownerCount(admin, orgId)) <= 1) {
    back(page, "error", "This is the only owner. Make someone else owner before removing them.");
  }
  const { error } = await admin.from("memberships").delete().eq("id", member.id);
  if (error) back(page, "error", error.message);
  await writeStaffAudit({ orgId, actorId: userId, action: "member.remove", entityType: "memberships", entityId: member.id, details: { user_id: member.user_id, role: member.role } }, admin);
  revalidatePath(page);
}

export interface LinkState {
  link?: string;
  error?: string;
}

/**
 * One-time sign-in link for someone staff invited. A link signs in as that
 * person, so support can only make them for church people with an invitation or
 * membership; links for staff accounts need a platform owner.
 */
export async function makeSignInLink(_: LinkState, formData: FormData): Promise<LinkState> {
  const { staffRole, userId } = await requireStaff("platform_owner", "support");
  let email: string;
  try {
    email = cleanEmail(formData.get("email"));
  } catch (e) {
    return { error: (e as Error).message };
  }
  const admin = createAdminClient();
  const existing = await findUserId(email, admin);
  if (staffRole !== "platform_owner") {
    if (existing) {
      const { data: staff } = await admin.from("platform_staff").select("user_id").eq("user_id", existing).maybeSingle();
      if (staff) return { error: "Only a platform owner can make sign-in links for Vistrel staff." };
    }
    const [{ count: invites }, { count: members }] = await Promise.all([
      admin.from("invitations").select("id", { count: "exact", head: true }).eq("email", email),
      existing
        ? admin.from("memberships").select("id", { count: "exact", head: true }).eq("user_id", existing)
        : Promise.resolve({ count: 0 }),
    ]);
    if (!invites && !members) return { error: "Invite this person to an organization first." };
  }
  try {
    const link = await createSignInLink(email);
    await writeStaffAudit({ orgId: str(formData, "org_id") || null, actorId: userId, action: "account.sign_in_link", entityType: "auth.users", entityId: existing, details: { email } }, admin);
    return { link };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------
// Organization details and campuses
// ---------------------------------------------------------------------------

export async function updateOrganization(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const id = str(formData, "id");
  const page = `/admin/organizations/${id}`;
  const name = str(formData, "name");
  const slug = slugify(str(formData, "slug") || name);
  const timeZone = str(formData, "time_zone");
  const kind = str(formData, "kind");
  const plan = str(formData, "plan") || "pilot";
  if (!name) back(page, "error", "Give it a name.");
  if (!slug) back(page, "error", "Give it a web address (letters, numbers and dashes).");
  if (!validTimeZone(timeZone)) back(page, "error", `"${timeZone}" isn't a time zone. Use one like America/Chicago.`);
  if (!["church", "school", "business", "other"].includes(kind)) back(page, "error", "Pick a kind.");

  const admin = createAdminClient();
  const { data: before } = await admin.from("organizations").select("name, slug, kind, time_zone, plan").eq("id", id).maybeSingle();
  if (!before) back("/admin/organizations", "error", "That organization is gone.");
  const { error } = await admin.from("organizations").update({ name, slug, kind, time_zone: timeZone, plan }).eq("id", id);
  if (error) back(page, "error", error.code === "23505" ? `The web address "${slug}" is taken.` : error.message);
  await writeStaffAudit({ orgId: id, actorId: userId, action: "organization.update", entityType: "organizations", entityId: id, details: { before, after: { name, slug, kind, time_zone: timeZone, plan } } }, admin);
  revalidatePath(page);
  back(page, "notice", "Saved.");
}

export async function addCampus(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const name = str(formData, "name");
  const timeZone = str(formData, "time_zone");
  if (!name) back(page, "error", "Give the campus a name.");
  if (timeZone && !validTimeZone(timeZone)) back(page, "error", `"${timeZone}" isn't a time zone.`);
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("campuses")
    .insert({ org_id: orgId, name, address: str(formData, "address") || null, time_zone: timeZone || null })
    .select("id")
    .single();
  if (error) back(page, "error", error.code === "23505" ? `There's already a campus called "${name}".` : error.message);
  await writeStaffAudit({ orgId, actorId: userId, action: "campus.create", entityType: "campuses", entityId: data.id, details: { name } }, admin);
  revalidatePath(page);
}

export async function renameCampus(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const orgId = str(formData, "org_id");
  const page = `/admin/organizations/${orgId}`;
  const name = str(formData, "name");
  if (!name) back(page, "error", "Give the campus a name.");
  const admin = createAdminClient();
  const { error } = await admin.from("campuses").update({ name }).eq("id", str(formData, "id")).eq("org_id", orgId);
  if (error) back(page, "error", error.code === "23505" ? `There's already a campus called "${name}".` : error.message);
  await writeStaffAudit({ orgId, actorId: userId, action: "campus.rename", entityType: "campuses", entityId: str(formData, "id"), details: { name } }, admin);
  revalidatePath(page);
}

// ---------------------------------------------------------------------------
// Demo organization: a ready-made church with simulated screens, for sales demos.
// ---------------------------------------------------------------------------

export async function createDemoOrganization(formData: FormData) {
  const { supabase, userId, email } = await requireStaff("platform_owner", "support");
  const name = str(formData, "name") || "Demo Church";
  const screens = Math.min(6, Math.max(1, Number(formData.get("screens")) || 2));
  let width = Number(formData.get("width_px")) || 1080;
  let height = Number(formData.get("height_px")) || 1920;
  let modelName = "Simulated poster";
  // A catalog model gives the screens that model's real size. Demo screens stay
  // out of the catalog's inventory (no model_id), since they aren't hardware.
  const modelId = str(formData, "model_id");
  if (modelId) {
    const picked = await loadModelForRegistration(modelId);
    if (picked?.source?.width_px && picked.source.height_px) {
      width = picked.source.width_px;
      height = picked.source.height_px;
      modelName = `${picked.model.name} (simulated)`;
    }
  }
  const tag = randomBytes(3).toString("hex").toUpperCase();
  const slug = `${slugify(name)}-${tag.toLowerCase()}`;

  const { data: orgId, error } = await supabase.rpc("admin_create_organization", {
    org_name: name,
    org_slug: slug,
    owner_email: email,
    org_kind: "church",
    org_time_zone: str(formData, "time_zone") || "America/New_York",
    org_plan: "demo",
  });
  if (error) back("/admin/organizations", "error", error.message);

  // You are the owner straight away (no email round trip).
  const admin = createAdminClient();
  await admin.from("memberships").insert({ org_id: orgId, user_id: userId, role: "owner" });
  await admin.from("invitations").update({ accepted_at: new Date().toISOString() }).eq("org_id", orgId).eq("email", email.toLowerCase());

  const serials = Array.from({ length: screens }, (_, i) => `DEMO-${tag}-${i + 1}`);
  const { data: panels, error: panelError } = await supabase.rpc("admin_register_panels", {
    serials,
    target_org: orgId,
    panel_model: modelName,
    panel_width: width,
    panel_height: height,
  });
  if (panelError) back(`/admin/organizations/${orgId}`, "error", panelError.message);
  for (const [i, p] of ((panels ?? []) as { id: string }[]).entries()) {
    await admin.from("panels").update({ friendly_name: i === 0 ? "Lobby" : `Screen ${i + 1}` }).eq("id", p.id);
  }
  await writeStaffAudit({ orgId, actorId: userId, action: "organization.demo", entityType: "organizations", entityId: orgId, details: { screens } }, admin);
  redirect(`/admin/organizations/${orgId}?notice=${encodeURIComponent("Demo church ready. You're its owner, and its screens are simulated.")}`);
}

// ---------------------------------------------------------------------------
// Vistrel staff accounts (platform owners only)
// ---------------------------------------------------------------------------

export async function addStaff(formData: FormData) {
  const { userId } = await requireStaff("platform_owner");
  const role = str(formData, "role");
  if (!isStaffRole(role)) back("/admin/staff", "error", "Pick a role.");
  let email: string;
  try {
    email = cleanEmail(formData.get("email"));
  } catch (e) {
    back("/admin/staff", "error", (e as Error).message);
  }
  const account = await ensureAccount(email);
  if (!account.userId) back("/admin/staff", "error", "Couldn't create an account for that email.");
  const admin = createAdminClient();
  const { error } = await admin.from("platform_staff").upsert({ user_id: account.userId, role }, { onConflict: "user_id" });
  if (error) back("/admin/staff", "error", error.message);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "staff.add", entityType: "platform_staff", entityId: account.userId, details: { email, role } }, admin);
  revalidatePath("/admin/staff");
  back("/admin/staff", "notice", account.email === "sent" ? `${email} added and emailed an invitation.` : `${email} added. ${account.note}`);
}

async function platformOwnerCount(admin: ReturnType<typeof createAdminClient>) {
  const { count } = await admin.from("platform_staff").select("user_id", { count: "exact", head: true }).eq("role", "platform_owner");
  return count ?? 0;
}

export async function changeStaffRole(formData: FormData) {
  const { userId } = await requireStaff("platform_owner");
  const target = str(formData, "user_id");
  const role = str(formData, "role");
  if (!isStaffRole(role)) back("/admin/staff", "error", "Pick a role.");
  const admin = createAdminClient();
  const { data: before } = await admin.from("platform_staff").select("role").eq("user_id", target).maybeSingle();
  if (!before) back("/admin/staff", "error", "That person isn't staff any more.");
  if (before.role === "platform_owner" && role !== "platform_owner" && (await platformOwnerCount(admin)) <= 1) {
    back("/admin/staff", "error", "Vistrel needs at least one platform owner.");
  }
  await admin.from("platform_staff").update({ role }).eq("user_id", target);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "staff.role", entityType: "platform_staff", entityId: target, details: { from: before.role, to: role } }, admin);
  revalidatePath("/admin/staff");
}

export async function removeStaff(formData: FormData) {
  const { userId } = await requireStaff("platform_owner");
  const target = str(formData, "user_id");
  if (target === userId) back("/admin/staff", "error", "You can't remove yourself. Ask another platform owner.");
  const admin = createAdminClient();
  const { data: before } = await admin.from("platform_staff").select("role").eq("user_id", target).maybeSingle();
  if (!before) back("/admin/staff", "error", "That person isn't staff any more.");
  if (before.role === "platform_owner" && (await platformOwnerCount(admin)) <= 1) {
    back("/admin/staff", "error", "Vistrel needs at least one platform owner.");
  }
  // Close their support sessions; their account stays (they may also be a church member).
  await admin.from("support_sessions").update({ ended_at: new Date().toISOString() }).eq("staff_user_id", target).is("ended_at", null);
  await admin.from("platform_staff").delete().eq("user_id", target);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "staff.remove", entityType: "platform_staff", entityId: target, details: { role: before.role } }, admin);
  revalidatePath("/admin/staff");
}

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

export async function updatePanel(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support", "installer");
  const id = str(formData, "id");
  const page = `/admin/panels/${id}`;
  const admin = createAdminClient();
  const { data: panel } = await admin.from("panels").select("id, org_id").eq("id", id).maybeSingle();
  if (!panel) back("/admin/panels", "error", "That panel is gone.");

  const width = Number(formData.get("width_px")) || null;
  const height = Number(formData.get("height_px")) || null;
  if ((width && width > 20000) || (height && height > 20000)) back(page, "error", "That size looks wrong (pixels, not millimetres).");
  const campus = str(formData, "campus_id") || null;
  const values: Record<string, unknown> = {
    friendly_name: str(formData, "friendly_name") || null,
    model: str(formData, "model") || null,
    width_px: width,
    height_px: height,
    campus_id: panel.org_id ? campus : null,
  };
  const vendor = str(formData, "vendor");
  if (vendor === "novastar" || vendor === "huidu") values.vendor = vendor;

  // Catalog model ("modelId:sourceId"). Choosing a new one fills in the Vistrel
  // name, size and player brand from that source; keeping the same one leaves
  // the name alone but still lets staff correct the size by hand.
  if (formData.has("catalog")) {
    const choice = str(formData, "catalog");
    if (!choice) {
      values.model_id = null;
      values.model_source_id = null;
    } else {
      const [modelId, sourceId] = choice.split(":");
      const picked = await loadModelForRegistration(modelId);
      if (!picked) back(page, "error", "That catalog model is gone. Pick another.");
      values.model = picked.model.name;
      values.model_id = modelId;
      values.model_source_id = sourceId || null;
      if (choice !== str(formData, "catalog_was")) {
        const source = sourceId ? await loadSource(sourceId) : null;
        if (sourceId && source?.model_id !== modelId) back(page, "error", "That source belongs to another model.");
        if (source?.width_px && source.height_px) {
          values.width_px = source.width_px;
          values.height_px = source.height_px;
        }
        if (source) values.vendor = source.controller_platform;
      }
    }
  }

  let { error } = await admin.from("panels").update(values).eq("id", id);
  if (isMissingColumn(error)) {
    delete values.vendor;
    delete values.model_id;
    delete values.model_source_id;
    ({ error } = await admin.from("panels").update(values).eq("id", id));
  }
  if (error) back(page, "error", error.message);
  await writeStaffAudit({ orgId: panel.org_id, actorId: userId, action: "panel.update", entityType: "panels", entityId: id, details: values }, admin);

  // A new size changes what the screen should be sent.
  if (panel.org_id) {
    await enqueueProgramRefresh(admin, panel.org_id, { panelIds: [id], reason: "panel settings changed", requestedBy: userId });
  }
  revalidatePath(page);
  back(page, "notice", "Saved.");
}

/** Set (or clear) the VNNOX player ID by hand, e.g. for a player added in VNNOX's own website. */
export async function bindPlayer(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support", "installer");
  const id = str(formData, "id");
  const page = `/admin/panels/${id}`;
  const playerId = str(formData, "player_id") || null;
  const admin = createAdminClient();
  const values: Record<string, unknown> = { player_id: playerId, registered_at: playerId ? new Date().toISOString() : null };
  const { data: row } = await admin.from("panel_vnnox").select("panel_id").eq("panel_id", id).maybeSingle();
  let { error } = row
    ? await admin.from("panel_vnnox").update({ ...values, registration: playerId ? "added" : "not_sent", registration_error: null }).eq("panel_id", id)
    : await admin.from("panel_vnnox").insert({ panel_id: id, ...values, registration: playerId ? "added" : "not_sent" });
  if (isMissingColumn(error)) {
    ({ error } = row
      ? await admin.from("panel_vnnox").update(values).eq("panel_id", id)
      : await admin.from("panel_vnnox").insert({ panel_id: id, ...values }));
  }
  if (error) back(page, "error", error.code === "23505" ? "That player ID is already linked to another panel." : error.message);
  const { data: panel } = await admin.from("panels").select("org_id").eq("id", id).maybeSingle();
  await writeStaffAudit({ orgId: panel?.org_id ?? null, actorId: userId, action: playerId ? "panel.bind" : "panel.unbind", entityType: "panels", entityId: id, details: { player_id: playerId } }, admin);
  revalidatePath(page);
  back(page, "notice", playerId ? "Linked to that NovaStar player." : "Unlinked.");
}

/** Queue "add to our NovaStar account" for some panels. The publish worker sends them. */
export async function queueRegistration(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support", "installer");
  const back_to = str(formData, "back") || "/admin/panels";
  const admin = createAdminClient();
  let ids = formData.getAll("panel_id").map(String).filter(Boolean);
  if (formData.get("all_waiting")) {
    const { data, error } = await admin.from("panel_vnnox").select("panel_id").in("registration", ["waiting_approval", "failed"]);
    if (isMissingColumn(error)) back(back_to, "error", DB_UPDATE_NEEDED);
    ids = (data ?? []).map((r) => r.panel_id as string);
  }
  if (ids.length === 0) back(back_to, "notice", "Nothing to send.");
  // Huidu panels don't go to NovaStar.
  const { data: novastar, error: vendorError } = await admin.from("panels").select("id").in("id", ids).eq("vendor", "novastar");
  if (isMissingColumn(vendorError)) back(back_to, "error", DB_UPDATE_NEEDED);
  const targets = (novastar ?? []).map((p) => p.id as string);
  if (targets.length === 0) back(back_to, "notice", "Huidu panels aren't supported yet, so nothing was sent to NovaStar.");
  const { error } = await admin
    .from("panel_vnnox")
    .update({ registration: "queued", registration_error: null })
    .in("panel_id", targets)
    .is("player_id", null);
  if (error) back(back_to, "error", isMissingColumn(error) ? DB_UPDATE_NEEDED : error.message);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "panel.register_queue", entityType: "panels", details: { panels: targets.length } }, admin);
  revalidatePath(back_to);
  back(back_to, "notice", `Queued ${targets.length} panel${targets.length === 1 ? "" : "s"} for NovaStar. The worker sends them within a minute.`);
}

/** Ask the worker to look player IDs up again now instead of waiting 15 minutes. */
export async function lookUpPlayersNow(formData: FormData) {
  await requireStaff("platform_owner", "support", "installer");
  const back_to = str(formData, "back") || "/admin/panels";
  const { error } = await createAdminClient().from("panel_vnnox").update({ checked_at: null }).is("player_id", null);
  if (isMissingColumn(error)) back(back_to, "error", DB_UPDATE_NEEDED);
  back(back_to, "notice", "The worker will look for new players on the NovaStar account within a minute.");
}

/** Remove a panel from the registry for good (returned, broken, entered by mistake). */
export async function retirePanel(formData: FormData) {
  const { userId } = await requireStaff("platform_owner");
  const id = str(formData, "id");
  const admin = createAdminClient();
  const { data: panel } = await admin.from("panels").select("serial_number, org_id").eq("id", id).maybeSingle();
  if (!panel) back("/admin/panels", "error", "That panel is gone.");
  if (panel.org_id) back(`/admin/panels/${id}`, "error", "Unassign it from its organization first.");
  const { error } = await admin.from("panels").delete().eq("id", id);
  if (error) back(`/admin/panels/${id}`, "error", error.message);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "panel.retire", entityType: "panels", entityId: id, details: { serial: panel.serial_number } }, admin);
  revalidatePath("/admin/panels");
  back("/admin/panels", "notice", `${panel.serial_number} removed from the registry.`);
}
