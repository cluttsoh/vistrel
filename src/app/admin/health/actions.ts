"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Mock mode, or a demo screen in live mode: make a panel report offline (or online again) on its next
 * health check, to try the alert flow before real panels are live. An alert
 * opens after 10 minutes offline, like a real outage.
 */
export async function setSimulateOffline(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const id = String(formData.get("panel_id"));
  const offline = formData.get("offline") === "1";
  const back = String(formData.get("back") || "/admin/health");
  const path = back.startsWith("/admin/") ? back : "/admin/health";
  const admin = createAdminClient();
  if (process.env.VNNOX_MODE === "live") {
    const { data: link } = await admin.from("panel_vnnox").select("simulated").eq("panel_id", id).maybeSingle();
    if (!(link as { simulated?: boolean } | null)?.simulated) {
      redirect(`${path}?error=${encodeURIComponent("Simulated outages only work on demo screens while the app is live.")}`);
    }
  }
  const { data: panel } = await admin.from("panels").select("id, org_id").eq("id", id).maybeSingle();
  if (!panel) redirect(`${path}?error=${encodeURIComponent("Panel not found.")}`);
  const { error } = await admin.from("panel_vnnox").upsert({ panel_id: id, simulate_offline: offline }, { onConflict: "panel_id" });
  if (error) redirect(`${path}?error=${encodeURIComponent("Needs the panel_health_and_power database update first.")}`);
  // Check it on the next worker run instead of waiting up to 5 minutes.
  await admin.from("panels").update({ health_checked_at: null }).eq("id", id);
  await admin.from("audit_log").insert({
    org_id: panel.org_id,
    actor_id: userId,
    actor_is_staff: true,
    action: offline ? "panel.simulate_offline" : "panel.simulate_online",
    entity_type: "panels",
    entity_id: id,
  });
  revalidatePath(path);
  redirect(
    `${path}?notice=${encodeURIComponent(
      offline
        ? "Simulating an outage. The panel shows offline within a minute, and the alert (and emails) go out after 10 minutes."
        : "Panel back to online. The alert closes on the next check.",
    )}`,
  );
}

/**
 * Demo screens stay simulated even when VNNOX_MODE=live: they are never sent
 * to NovaStar, so Demo Church keeps working for sales demos.
 */
export async function setDemoScreen(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const id = String(formData.get("panel_id"));
  const demo = formData.get("demo") === "1";
  const back = String(formData.get("back") || "/admin/panels");
  const path = back.startsWith("/admin/") ? back : "/admin/panels";
  const admin = createAdminClient();
  const { data: panel } = await admin.from("panels").select("id, org_id").eq("id", id).maybeSingle();
  if (!panel) redirect(`${path}?error=${encodeURIComponent("Panel not found.")}`);
  const { data: existing } = await admin.from("panel_vnnox").select("player_id").eq("panel_id", id).maybeSingle();
  const values: Record<string, unknown> = demo
    ? { panel_id: id, simulated: true, registration: "simulated", registration_error: null }
    : {
        panel_id: id,
        simulated: false,
        simulate_offline: false,
        registration: existing?.player_id ? "added" : "not_sent",
        registration_error: null,
      };
  const { error } = await admin.from("panel_vnnox").upsert(values, { onConflict: "panel_id" });
  if (error) redirect(`${path}?error=${encodeURIComponent("Needs the demo_screens database update first.")}`);
  await admin.from("panels").update({ health_checked_at: null }).eq("id", id);
  await admin.from("audit_log").insert({
    org_id: panel.org_id,
    actor_id: userId,
    actor_is_staff: true,
    action: demo ? "panel.demo_on" : "panel.demo_off",
    entity_type: "panels",
    entity_id: id,
  });
  revalidatePath(path);
  redirect(
    `${path}?notice=${encodeURIComponent(
      demo
        ? "Demo screen: it stays simulated, even once the app is live."
        : "Real screen: it goes to NovaStar once the app is live. Add its serial in the panel registry to link it.",
    )}`,
  );
}
