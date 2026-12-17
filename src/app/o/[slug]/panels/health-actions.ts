"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { siteUrl } from "@/lib/health/email";
import { validateRules } from "@/lib/health/rules";
import { newCallbackToken } from "@/lib/health/screenshots";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

const PENDING_DB = "Screen controls turn on once the panel_health_and_power database update is applied.";

type Ctx = Awaited<ReturnType<typeof loadOrg>>;

/** The screen must be this organization's own NovaStar screen. */
async function ownScreen(ctx: Ctx, panelId: string) {
  const { data } = await ctx.supabase
    .from("panels")
    .select("id, vendor, friendly_name, serial_number, campus_id")
    .eq("id", panelId)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  if (!data) throw new Error("Screen not found.");
  return data as { id: string; vendor: string; friendly_name: string | null; serial_number: string; campus_id: string | null };
}

function back(slug: string, id: string, key: "notice" | "error", text: string): never {
  revalidatePath(`/o/${slug}/panels/${id}`);
  redirect(`/o/${slug}/panels/${id}?${new URLSearchParams({ [key]: text })}#health`);
}

async function queueControl(ctx: Ctx, panelId: string, kind: "control" | "screenshot", payload: Record<string, unknown>) {
  const admin = createAdminClient();
  const { error } = await admin.from("publish_jobs").insert({
    org_id: ctx.org.id,
    panel_id: panelId,
    kind,
    priority: 5,
    payload,
    requested_by: ctx.userId,
  });
  if (error) throw new Error(error.message);
  await admin.from("audit_log").insert({
    org_id: ctx.org.id,
    actor_id: ctx.userId,
    actor_is_staff: ctx.supportMode !== null,
    action: `panel.${kind === "screenshot" ? "snapshot" : String(payload.action)}`,
    entity_type: "panels",
    entity_id: panelId,
    details: payload.action === "brightness" ? { percent: payload.percent } : payload.action === "power" ? { on: payload.on } : {},
  });
}

/** Brightness now, screen on/off now, or restart. Owners and admins. */
export async function controlScreen(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const action = String(formData.get("action"));
  const ctx = await loadOrg(slug);
  if (!ctx.canManage) back(slug, id, "error", "Only owners and admins can control screens.");
  const panel = await ownScreen(ctx, id);
  if (!ctx.canManageScreen(panel.campus_id)) back(slug, id, "error", "Only owners and admins for this screen's campus can control it.");
  if (panel.vendor !== "novastar") back(slug, id, "error", "Controls for this panel model are coming soon.");

  if (action === "brightness") {
    const percent = Math.round(Number(formData.get("percent")));
    if (!Number.isFinite(percent) || percent < 5 || percent > 100) back(slug, id, "error", "Brightness can be 5% to 100%.");
    await queueControl(ctx, id, "control", { action: "brightness", percent });
    back(slug, id, "notice", `Brightness ${percent}% is on its way to the screen.`);
  }
  if (action === "on" || action === "off") {
    await queueControl(ctx, id, "control", { action: "power", on: action === "on" });
    back(slug, id, "notice", action === "on" ? "Turning the screen on." : "Turning the screen off (it goes black but stays connected).");
  }
  if (action === "restart") {
    await queueControl(ctx, id, "control", { action: "restart" });
    back(slug, id, "notice", "Restarting the screen. It's usually back within two minutes.");
  }
  back(slug, id, "error", "Unknown control.");
}

/** Ask the screen for a picture of what it's showing. Editors and up. */
export async function takeSnapshot(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const ctx = await loadOrg(slug);
  if (!ctx.canEdit) back(slug, id, "error", "Only editors can take snapshots.");
  const panel = await ownScreen(ctx, id);
  if (!ctx.canPublish(panel.campus_id)) back(slug, id, "error", "Only editors for this screen's campus can take snapshots.");
  if (panel.vendor !== "novastar") back(slug, id, "error", "Snapshots for this panel model are coming soon.");

  const admin = createAdminClient();
  const { data: recent, error: rErr } = await admin
    .from("panel_screenshots")
    .select("id")
    .eq("panel_id", id)
    .eq("status", "waiting")
    .gt("requested_at", new Date(Date.now() - 60_000).toISOString())
    .limit(1);
  if (rErr) back(slug, id, "error", PENDING_DB);
  if ((recent ?? []).length > 0) back(slug, id, "notice", "A snapshot is already on its way.");

  const { token, hash } = newCallbackToken();
  const { data: shot, error } = await admin
    .from("panel_screenshots")
    .insert({ org_id: ctx.org.id, panel_id: id, token_hash: hash, requested_by: ctx.userId })
    .select("id")
    .single();
  if (error || !shot) back(slug, id, "error", PENDING_DB);
  const noticeUrl = `${siteUrl()}/api/vnnox/callback?token=${token}`;
  await queueControl(ctx, id, "screenshot", { noticeUrl, screenshot_id: shot.id });
  back(slug, id, "notice", "Asked the screen for a snapshot. It shows up here within a minute or two.");
}

export interface SavePowerRulesInput {
  slug: string;
  panelId: string;
  rules: unknown;
  /** Also give every other screen these times. */
  allScreens?: boolean;
}

/** Saves a screen's on/off and brightness times and sends them to its player. */
export async function savePowerRules(input: SavePowerRulesInput): Promise<{ error?: string; notice?: string }> {
  const ctx = await loadOrg(input.slug);
  if (!ctx.canManage) return { error: "Only owners and admins can change screen times." };
  const panel = await ownScreen(ctx, input.panelId).catch(() => null);
  if (!panel) return { error: "Screen not found." };
  if (!ctx.canManageScreen(panel.campus_id)) return { error: "Only owners and admins for this screen's campus can change its times." };
  const { rules, error } = validateRules(input.rules);
  if (!rules) return { error };

  let targets = [panel.id];
  if (input.allScreens) {
    const { data } = await ctx.supabase.from("panels").select("id, campus_id").eq("org_id", ctx.org.id).eq("vendor", "novastar");
    // "Every screen" means every screen this person manages.
    targets = (data ?? []).filter((p) => ctx.canManageScreen((p.campus_id as string | null) ?? null)).map((p) => p.id as string);
  }

  for (const target of targets) {
    // RLS: owners and admins (or staff assisting) of this organization only.
    const { error: dErr } = await ctx.supabase.from("panel_power_rules").delete().eq("panel_id", target).eq("org_id", ctx.org.id);
    if (dErr) return { error: /panel_power_rules/.test(dErr.message) ? PENDING_DB : "The times couldn't be saved." };
    if (rules.length > 0) {
      const { error: iErr } = await ctx.supabase.from("panel_power_rules").insert(
        rules.map((r) => ({
          org_id: ctx.org.id,
          panel_id: target,
          action: r.action,
          percent: r.percent,
          weekdays: r.weekdays,
          at_time: r.time,
          created_by: ctx.userId,
        })),
      );
      if (iErr) return { error: "The times couldn't be saved." };
    }
    await queueControl(ctx, target, "control", { action: "schedule" });
  }

  revalidatePath(`/o/${input.slug}/panels/${input.panelId}`);
  revalidatePath(`/o/${input.slug}/panels`);
  const what = rules.length === 0 ? "Times cleared" : "Saved";
  return {
    notice:
      targets.length > 1
        ? `${what} on all ${targets.length} screens. Each screen keeps its times even when the internet is down.`
        : `${what}. The screen keeps these times even when the internet is down.`,
  };
}
