"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { queueScreenUpdate } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";

/** Plans that "take over" outrank everything else at the same time. */
const TAKEOVER_PRIORITY = 10;

function back(slug: string, formData: FormData, extra: Record<string, string> = {}) {
  const params = new URLSearchParams();
  const screen = formData.get("return_screen");
  const day = formData.get("return_day");
  if (screen) params.set("screen", String(screen));
  if (day) params.set("day", String(day));
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const q = params.toString();
  return `/o/${slug}/schedule${q ? `?${q}` : ""}`;
}

/** Why the database refused a plan, in plain words. */
function planError(error: { code?: string } | null): string {
  if (error?.code === "23514") return "That playlist belongs to another campus. Pick a shared playlist or one from this screen's campus.";
  return "Couldn't save that plan. Only editors for that screen's campus can change its schedule.";
}

const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function savePlan(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const fail = (message: string) => redirect(back(slug, formData, { error: message }));

  const editId = String(formData.get("id") ?? "");
  const mode = formData.get("mode") === "dates" ? "date_range" : "weekly";
  const playlistId = String(formData.get("playlist_id") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 80) || null;
  const days = formData.getAll("days").map(Number).filter((d) => d >= 0 && d <= 6);
  const allDay = formData.get("all_day") === "on";
  const startTime = String(formData.get("start_time") ?? "");
  const endTime = String(formData.get("end_time") ?? "");
  const startDate = String(formData.get("start_date") ?? "");
  const endDate = String(formData.get("end_date") ?? "");
  const targets = formData.getAll("targets").map(String);

  if (!playlistId) fail("Pick a playlist to show.");
  if (!allDay && (!isTime(startTime) || !isTime(endTime))) fail("Set a start and end time, or choose all day.");
  if (!allDay && startTime === endTime) fail("Start and end time are the same. Choose all day instead.");
  if (mode === "weekly" && days.length === 0) fail("Pick at least one day of the week.");
  if (mode === "date_range" && (!isDate(startDate) || !isDate(endDate))) fail("Set the first and last date.");
  if (startDate && endDate && endDate < startDate) fail("The last date is before the first date.");
  if (!editId && targets.length === 0) fail("Pick at least one screen.");

  const values = {
    org_id: org.id,
    playlist_id: playlistId,
    kind: mode,
    name,
    // Weekly plans need times; "all day" is stored as midnight to midnight.
    start_time: allDay ? "00:00" : startTime,
    end_time: allDay ? "00:00" : endTime,
    days_of_week: days.length > 0 && days.length < 7 ? days : mode === "weekly" ? [0, 1, 2, 3, 4, 5, 6] : null,
    start_date: isDate(startDate) ? startDate : null,
    end_date: isDate(endDate) ? endDate : null,
    priority: formData.get("takeover") === "on" ? TAKEOVER_PRIORITY : 0,
  };

  // RLS: editors and up, own organization only. Composite keys keep every
  // reference (playlist, screen, group) inside this organization.
  if (editId) {
    const { data, error } = await supabase.from("schedules").update(values).eq("id", editId).select("id").maybeSingle();
    if (error || !data) fail(planError(error));
  } else {
    const rows = targets.map((t) => {
      const [type, id] = t.split(":");
      return { ...values, created_by: userId, panel_id: type === "panel" ? id : null, panel_group_id: type === "group" ? id : null };
    });
    const { error } = await supabase.from("schedules").insert(rows);
    if (error) fail(planError(error));
  }

  await queueScreenUpdate(org.id, "schedule changed", userId);
  revalidatePath(`/o/${slug}`);
  redirect(back(slug, formData, { saved: "1" }));
}

export async function deletePlan(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const { data, error } = await supabase
    .from("schedules")
    .delete()
    .eq("id", String(formData.get("id")))
    .select("id")
    .maybeSingle();
  if (error || !data) redirect(back(slug, formData, { error: "Only editors can change the schedule." }));
  await queueScreenUpdate(org.id, "schedule changed", userId);
  revalidatePath(`/o/${slug}`);
  redirect(back(slug, formData));
}

/** Sets (or clears) the playlist a screen plays when nothing else is planned. */
export async function setDefaultPlaylist(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId, canPublish } = await loadOrg(slug);
  const playlistId = String(formData.get("playlist_id") ?? "");
  // "Every screen" means every screen this person plans for: a campus editor's
  // own campus. Before, the first screen at another campus failed the whole
  // save part-way through.
  const screens = formData.get("all_screens") === "on"
    ? ((await supabase.from("panels").select("id, campus_id").eq("org_id", org.id)).data ?? [])
        .filter((p) => canPublish((p.campus_id as string | null) ?? null))
        .map((p) => p.id as string)
    : [String(formData.get("panel_id"))];
  if (screens.length === 0) redirect(back(slug, formData, { error: "There are no screens you can plan for." }));

  for (const panelId of screens) {
    const { data: existing } = await supabase
      .from("schedules")
      .select("id")
      .eq("org_id", org.id)
      .eq("panel_id", panelId)
      .eq("kind", "default")
      .maybeSingle();
    let error;
    if (!playlistId) {
      if (existing) ({ error } = await supabase.from("schedules").delete().eq("id", existing.id));
    } else if (existing) {
      ({ error } = await supabase.from("schedules").update({ playlist_id: playlistId }).eq("id", existing.id));
    } else {
      ({ error } = await supabase.from("schedules").insert({
        org_id: org.id,
        panel_id: panelId,
        playlist_id: playlistId,
        kind: "default",
        name: "Default",
        created_by: userId,
      }));
    }
    if (error) redirect(back(slug, formData, { error: planError(error) }));
  }

  await queueScreenUpdate(org.id, "default playlist changed", userId);
  revalidatePath(`/o/${slug}`);
  redirect(back(slug, formData, { saved: "1" }));
}
