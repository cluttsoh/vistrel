"use server";

import { revalidatePath } from "next/cache";
import { loadScreens } from "@/lib/content/data";
import { loadEmergencyState } from "@/lib/emergency/data";
import { findPreset, HEADLINE_MAX, MESSAGE_MAX, type PresetId } from "@/lib/emergency/presets";
import { emergencyOutputs } from "@/lib/emergency/targets";
import { ownPath } from "@/lib/design/validate";
import type { EmergencyImage } from "@/lib/publish/worker";
import { loadWalls } from "@/lib/publish/walls-db";
import { createAdminClient } from "@/lib/supabase/admin";
import { discardUploads } from "@/lib/storage/discard";
import { loadOrg } from "@/lib/tenant";

/** Emergency jobs run before anything else in the publish queue. */
const EMERGENCY_PRIORITY = 100;
const DURATIONS = new Set([15, 30, 60, 120, 240, 480]);

export interface StartEmergencyInput {
  slug: string;
  preset: PresetId;
  headline: string;
  message: string;
  allScreens: boolean;
  /** Chosen outputs, by the screen whose player receives the alert. */
  players: string[];
  /** Null = until someone ends it. */
  minutes: number | null;
  /** One picture per screen size, rendered and uploaded by the browser. */
  images: Record<string, EmergencyImage>;
}

export async function startEmergency(input: StartEmergencyInput): Promise<{ id?: string; error?: string }> {
  const { supabase, org, userId, canEdit, canPublish } = await loadOrg(input.slug);
  const admin = createAdminClient();
  const uploaded = Object.values(input.images ?? {})
    .map((i) => i?.path)
    .filter((p): p is string => ownPath(p, org.id));
  const fail = async (error: string) => {
    if (uploaded.length) await discardUploads(org.id, uploaded);
    return { error };
  };

  if (!canEdit) return fail("Only editors, admins and owners can start an emergency message. Ask one of them, or call 911 first if anyone is in danger.");
  const preset = findPreset(input.preset);
  const headline = (input.headline ?? "").trim().slice(0, HEADLINE_MAX) || preset.headline;
  const message = (input.message ?? "").trim().slice(0, MESSAGE_MAX);
  const minutes = input.minutes && DURATIONS.has(input.minutes) ? input.minutes : null;

  const walls = await loadWalls(supabase, org.id).catch(() => []);
  const screens = await loadScreens(supabase, org.id, walls);
  // Campus editors: "every screen" means every screen at their campus.
  const { data: places } = await supabase.from("panels").select("id, campus_id").eq("org_id", org.id);
  const campusOf = new Map((places ?? []).map((p) => [p.id as string, (p.campus_id as string | null) ?? null]));
  const outputs = emergencyOutputs(screens, walls).filter((o) => o.panelIds.every((id) => canPublish(campusOf.get(id) ?? null)));
  const chosen = input.allScreens ? outputs : outputs.filter((o) => input.players.includes(o.playerPanelId));
  if (chosen.length === 0) return fail("Pick at least one screen.");

  // Every chosen screen needs its picture, at its exact size, in this organization's folder.
  for (const o of chosen) {
    const img = input.images?.[o.sizeKey];
    if (!img || !ownPath(img.path, org.id) || img.width !== o.widthPx || img.height !== o.heightPx) {
      return fail("A screen's picture is missing. Please try again.");
    }
  }
  const images = Object.fromEntries(chosen.map((o) => [o.sizeKey, input.images[o.sizeKey]]));

  const before = await loadEmergencyState(supabase, org.id);
  const { data: id, error } = await supabase.rpc("start_emergency", {
    target_org: org.id,
    preset: preset.id,
    headline,
    message,
    all_screens: input.allScreens,
    panel_ids: chosen.flatMap((o) => o.panelIds),
    sent_to: chosen.map((o) => o.playerPanelId),
    images,
    minutes,
  });
  if (error || !id) {
    console.error("start_emergency failed", error);
    if (error?.code === "55006") {
      return fail("Another campus has an emergency message on, and only their editors or church-wide staff can replace it. If anyone is in danger, call 911 first.");
    }
    return fail(
      /start_emergency|schema cache|does not exist/i.test(error?.message ?? "")
        ? "Emergency messages need a one-time database update first. Ask your Vistrel contact."
        : "The emergency message couldn't be started. Please try again.",
    );
  }
  uploaded.length = 0; // saved with the alert

  // RLS already proved the user may do this (start_emergency checked the role). Queue the players.
  await admin
    .from("publish_jobs")
    .update({ status: "cancelled", last_error: "Replaced by a newer emergency message" })
    .eq("org_id", org.id)
    .eq("kind", "emergency")
    .eq("status", "queued");
  const seconds = minutes ? minutes * 60 : null;
  const newPlayers = new Set(chosen.map((o) => o.playerPanelId));
  const dropped = (before.active?.sentTo ?? []).filter((p) => !newPlayers.has(p));
  const { error: qErr } = await admin.from("publish_jobs").insert([
    ...chosen.map((o) => ({
      org_id: org.id,
      panel_id: o.playerPanelId,
      kind: "emergency" as const,
      priority: EMERGENCY_PRIORITY,
      payload: { alert_id: id, image: images[o.sizeKey], duration_seconds: seconds },
      requested_by: userId,
    })),
    ...dropped.map((panel_id) => ({
      org_id: org.id,
      panel_id,
      kind: "emergency" as const,
      priority: EMERGENCY_PRIORITY,
      payload: { alert_id: before.active?.id, cancel: true },
      requested_by: userId,
    })),
  ]);
  if (qErr) console.error("queue emergency failed", qErr);

  revalidatePath(`/o/${input.slug}`, "layout");
  return { id: id as string };
}

export async function endEmergency(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const { supabase, org, userId, canEdit } = await loadOrg(slug);
  if (!canEdit) throw new Error("Only editors, admins and owners can end an emergency message.");

  const { data: alert } = await supabase.from("emergency_alerts").select("id, sent_to").eq("id", id).eq("org_id", org.id).maybeSingle();
  if (!alert) throw new Error("That emergency message wasn't found.");
  const { error } = await supabase.rpc("end_emergency", { target_alert: id });
  if (error) {
    throw new Error(
      error.code === "42501"
        ? "This emergency message covers screens at another campus. Ask their editors or your church-wide staff to end it."
        : "The emergency message couldn't be ended. Please try again.",
    );
  }

  const admin = createAdminClient();
  await admin
    .from("publish_jobs")
    .update({ status: "cancelled", last_error: "Emergency message ended" })
    .eq("org_id", org.id)
    .eq("kind", "emergency")
    .eq("status", "queued")
    .eq("payload->>alert_id", id);
  // Screens go back to their normal plan when the takeover is cancelled.
  const { error: qErr } = await admin.from("publish_jobs").insert(
    ((alert.sent_to ?? []) as string[]).map((panel_id) => ({
      org_id: org.id,
      panel_id,
      kind: "emergency" as const,
      priority: EMERGENCY_PRIORITY,
      payload: { alert_id: id, cancel: true },
      requested_by: userId,
    })),
  );
  if (qErr) console.error("queue emergency cancel failed", qErr);
  revalidatePath(`/o/${slug}`, "layout");
}
