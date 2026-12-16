"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureAccount, isMissingColumn, writeStaffAudit } from "@/lib/admin/accounts";
import { loadModelForRegistration } from "@/lib/admin/catalog";

function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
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

  // Create the owner's account and try to email the invitation. If the email
  // can't go out, the page says so and offers a sign-in link to copy.
  const account = await ensureAccount(ownerEmail);
  const notice = account.email === "sent" ? `Invitation emailed to ${ownerEmail}.` : `${ownerEmail} is invited as owner. ${account.note}`;
  redirect(`/admin/organizations/${orgId}?notice=${encodeURIComponent(notice)}`);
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
  const { supabase, userId } = await requireStaff("platform_owner", "support", "installer");
  const serials = String(formData.get("serials") ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let width = Number(formData.get("width_px")) || null;
  let height = Number(formData.get("height_px")) || null;
  let vendor = formData.get("vendor") === "huidu" ? "huidu" : "novastar";
  let modelName = String(formData.get("model") || "") || null;

  // Picking a catalog model fills in the name, size and player brand from the
  // model's current source (who builds it for us right now).
  const modelId = String(formData.get("model_id") || "");
  let catalogLink: { model_id: string; model_source_id: string | null } | null = null;
  if (modelId) {
    const picked = await loadModelForRegistration(modelId);
    if (!picked) redirect(`/admin/panels?error=${encodeURIComponent("That catalog model is gone. Pick another.")}`);
    modelName = picked.model.name;
    catalogLink = { model_id: picked.model.id, model_source_id: picked.source?.id ?? null };
    if (picked.source) {
      width = picked.source.width_px;
      height = picked.source.height_px;
      vendor = picked.source.controller_platform;
    }
  }

  const { data: panels, error } = await supabase.rpc("admin_register_panels", {
    serials,
    target_org: String(formData.get("org_id") || "") || null,
    panel_model: modelName,
    panel_width: width,
    panel_height: height,
  });
  if (error) {
    const message = error.code === "23505" ? "One of those serial numbers is already in the registry." : error.message;
    redirect(`/admin/panels?error=${encodeURIComponent(message)}`);
  }

  // Record the vendor, and queue NovaStar panels to be added to our VNNOX account
  // (POST /v2/player/iot-add). The publish worker sends them; until NovaStar approves
  // our enterprise account they wait as "waiting for NovaStar approval".
  const ids = ((panels ?? []) as { id: string }[]).map((p) => p.id);
  const admin = createAdminClient();
  let note = "";
  if (catalogLink) await admin.from("panels").update(catalogLink).in("id", ids);
  const { error: vendorError } = await admin.from("panels").update({ vendor }).in("id", ids);
  if (isMissingColumn(vendorError)) {
    note = " Paste staff_setup.sql in Supabase to turn on vendor and NovaStar registration tracking.";
  } else if (vendor === "novastar") {
    await admin.from("panel_vnnox").update({ registration: "queued" }).in("panel_id", ids);
  }
  await writeStaffAudit({ orgId: null, actorId: userId, action: "panel.register", entityType: "panels", details: { serials: serials.length, vendor, model: modelName } }, admin);
  revalidatePath("/admin/panels");
  const queued = vendor === "novastar" && !note ? " Queued to be added to the NovaStar account." : "";
  const what = modelName ? ` ${modelName}` : "";
  redirect(`/admin/panels?notice=${encodeURIComponent(`Registered ${ids.length}${what} panel${ids.length === 1 ? "" : "s"}.${queued}${note}`)}`);
}

export async function assignPanel(formData: FormData) {
  const { supabase } = await requireStaff("platform_owner", "support", "installer");
  const { error } = await supabase.rpc("admin_assign_panel", {
    target_panel: String(formData.get("panel_id")),
    target_org: String(formData.get("org_id") || "") || null,
    new_friendly_name: String(formData.get("friendly_name") || "") || null,
  });
  const back = String(formData.get("back") || "/admin/panels");
  if (error) redirect(`${back}?error=${encodeURIComponent(error.message)}`);
  revalidatePath(back);
}
