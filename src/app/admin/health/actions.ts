"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Mock mode only: make a panel report offline (or online again) on its next
 * health check, to try the alert flow before real panels are live. An alert
 * opens after 10 minutes offline, like a real outage.
 */
export async function setSimulateOffline(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const id = String(formData.get("panel_id"));
  const offline = formData.get("offline") === "1";
  const back = String(formData.get("back") || "/admin/health");
  const path = back.startsWith("/admin/") ? back : "/admin/health";
  if (process.env.VNNOX_MODE === "live") {
    redirect(`${path}?error=${encodeURIComponent("Simulated outages only work in mock mode.")}`);
  }
  const admin = createAdminClient();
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
