"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

export async function createOrganization(formData: FormData) {
  const { supabase } = await requireStaff("platform_owner", "support");
  const name = String(formData.get("name") ?? "").trim();
  const ownerEmail = String(formData.get("owner_email") ?? "").trim().toLowerCase();
  const slug = slugify(String(formData.get("slug") || name));

  // The RPC re-checks the staff role, creates the org, its VNNOX record and the owner invitation.
  const { data: orgId, error } = await supabase.rpc("admin_create_organization", {
    org_name: name,
    org_slug: slug,
    owner_email: ownerEmail,
    org_kind: String(formData.get("kind") || "church"),
    org_time_zone: String(formData.get("time_zone") || "America/New_York"),
  });
  if (error) redirect(`/admin/organizations?error=${encodeURIComponent(error.message)}`);

  // Send the Supabase invite email. If the person already has an account this
  // fails harmlessly; their invitation is accepted the next time they sign in.
  await createAdminClient().auth.admin.inviteUserByEmail(ownerEmail, {
    redirectTo: `${siteUrl()}/auth/callback?next=/o`,
  });

  // TODO(vnnox): create the matching VNNOX workgroup once the live adapter supports it.
  redirect(`/admin/organizations/${orgId}`);
}

export async function setOrganizationStatus(formData: FormData) {
  const { supabase } = await requireStaff("platform_owner", "support");
  const id = String(formData.get("id"));
  const { error } = await supabase.rpc("admin_set_organization_status", {
    target_org: id,
    new_status: String(formData.get("status")),
    reason: String(formData.get("reason") ?? ""),
  });
  if (error) redirect(`/admin/organizations/${id}?error=${encodeURIComponent(error.message)}`);
  revalidatePath(`/admin/organizations/${id}`);
}

export async function viewAsOrganization(formData: FormData) {
  const { supabase } = await requireStaff("platform_owner", "support", "read_only");
  const id = String(formData.get("id"));
  const slug = String(formData.get("slug"));
  const mode = formData.get("mode") === "assist" ? "assist" : "view";
  const { error } = await supabase.rpc("start_support_session", {
    target_org: id,
    session_mode: mode,
    session_reason: String(formData.get("reason") ?? "") || null,
  });
  if (error) redirect(`/admin/organizations/${id}?error=${encodeURIComponent(error.message)}`);
  redirect(`/o/${slug}`);
}

export async function endSupport(formData: FormData) {
  const { supabase } = await requireStaff();
  const id = String(formData.get("id"));
  await supabase.rpc("end_support_session", { target_org: id });
  revalidatePath(`/admin/organizations/${id}`);
}

export async function registerPanels(formData: FormData) {
  const { supabase } = await requireStaff("platform_owner", "support", "installer");
  const serials = String(formData.get("serials") ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const width = Number(formData.get("width_px")) || null;
  const height = Number(formData.get("height_px")) || null;
  const { error } = await supabase.rpc("admin_register_panels", {
    serials,
    target_org: String(formData.get("org_id") || "") || null,
    panel_model: String(formData.get("model") || "") || null,
    panel_width: width,
    panel_height: height,
  });
  if (error) redirect(`/admin/panels?error=${encodeURIComponent(error.message)}`);
  // TODO(vnnox): bind the serials to our VNNOX account (POST /v2/player/iot-add) via the publish worker.
  revalidatePath("/admin/panels");
}

export async function assignPanel(formData: FormData) {
  const { supabase } = await requireStaff("platform_owner", "support", "installer");
  const { error } = await supabase.rpc("admin_assign_panel", {
    target_panel: String(formData.get("panel_id")),
    target_org: String(formData.get("org_id") || "") || null,
    new_friendly_name: String(formData.get("friendly_name") || "") || null,
  });
  if (error) redirect(`/admin/panels?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin/panels");
}
