// Play reports, worker side: every few minutes, adds each screen's time on
// screen to public.play_hours (see ledger.ts for how it is worked out).
// Runs with the service role from the publish worker. Skips quietly until the
// play_reports migration is applied.
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import { ruleFromRow as scheduleFromRow, type ScheduleRule } from "../schedule/resolve";
import { chainedLeadFor } from "../schedule/walls";
import { ruleFromRow as powerFromRow, type PowerRuleRow } from "../health/rules";
import { loadWalls } from "../publish/walls-db";
import { SCHEDULE_COLUMNS } from "../publish/program";
import { countPlays, countWindow, type EmergencyForCount, type PlaylistForCount } from "./ledger";

interface PanelRow {
  id: string;
  org_id: string;
  campus_id: string | null;
  status: string;
  offline_since: string | null;
  screen_on: boolean | null;
  organizations: { time_zone: string | null; status: string } | null;
}

export interface CountResult {
  counted: number;
  started: number;
  rows: number;
  skipped?: string;
}

export interface CountOptions {
  now?: Date;
  walls?: typeof loadWalls;
}

export async function processPlayCounts(db: SupabaseClient, { now = new Date(), walls = loadWalls }: CountOptions = {}): Promise<CountResult> {
  const result: CountResult = { counted: 0, started: 0, rows: 0 };

  const { data: marks, error: mErr } = await db.from("play_marks").select("panel_id, counted_until");
  if (mErr) return { ...result, skipped: "play reports not set up yet" };
  const markOf = new Map((marks ?? []).map((m) => [m.panel_id as string, m.counted_until as string]));

  const { data: panelRows, error: pErr } = await db
    .from("panels")
    .select("id, org_id, campus_id, status, offline_since, screen_on, organizations(time_zone, status)")
    .not("org_id", "is", null);
  if (pErr) throw new Error(pErr.message);
  const panels = ((panelRows ?? []) as unknown as PanelRow[]).filter((p) => p.organizations?.status === "active");

  const fresh = panels.filter((p) => !markOf.has(p.id));
  if (fresh.length > 0) {
    // First sighting: start counting from now.
    const { error } = await db.from("play_marks").upsert(fresh.map((p) => ({ panel_id: p.id, counted_until: now.toISOString() })));
    if (error) throw new Error(error.message);
    result.started = fresh.length;
  }

  const due = panels
    .map((p) => ({ panel: p, window: countWindow(markOf.get(p.id) ?? null, now) }))
    .filter((d): d is { panel: PanelRow; window: { from: Date; to: Date } } => d.window !== null);
  if (due.length === 0) return result;

  const byOrg = new Map<string, typeof due>();
  for (const d of due) byOrg.set(d.panel.org_id, [...(byOrg.get(d.panel.org_id) ?? []), d]);

  for (const [orgId, list] of byOrg) {
    try {
      const entries = await countOrg(db, orgId, list, now, walls);
      if (entries.length > 0) {
        const { error } = await db.rpc("add_play_time", { entries });
        if (error) throw new Error(error.message);
        result.rows += entries.length;
      }
      const { error } = await db
        .from("play_marks")
        .upsert(list.map((d) => ({ panel_id: d.panel.id, counted_until: now.toISOString() })));
      if (error) throw new Error(error.message);
      result.counted += list.length;
    } catch (err) {
      console.warn("play counts failed for organization", orgId, (err as Error).message);
    }
  }
  return result;
}

interface ItemRow {
  playlist_id: string;
  duration_seconds: number;
  media_id: string;
  media: { title: string | null; approval_status?: string } | null;
}

async function countOrg(
  db: SupabaseClient,
  orgId: string,
  list: { panel: PanelRow; window: { from: Date; to: Date } }[],
  now: Date,
  wallsFor: typeof loadWalls,
) {
  const earliest = new Date(Math.min(...list.map((d) => d.window.from.getTime())));
  const walls = await wallsFor(db, orgId);

  const [{ data: schedules, error: sErr }, emergencyRes, powerRes] = await Promise.all([
    db.from("schedules").select(SCHEDULE_COLUMNS).eq("org_id", orgId),
    db
      .from("emergency_alerts")
      .select("id, headline, panel_ids, started_at, ends_at, ended_at")
      .eq("org_id", orgId)
      .lt("started_at", now.toISOString())
      .or(`ended_at.is.null,ended_at.gt.${earliest.toISOString()}`),
    db.from("panel_power_rules").select("panel_id, action, percent, weekdays, at_time").eq("org_id", orgId),
  ]);
  if (sErr) throw new Error(sErr.message);

  const playlistIds = [...new Set((schedules ?? []).map((s) => s.playlist_id as string))];
  const playlists = new Map<string, PlaylistForCount>();
  if (playlistIds.length > 0) {
    const [{ data: names }, items] = await Promise.all([
      db.from("playlists").select("id, name").in("id", playlistIds),
      loadItems(db, playlistIds),
    ]);
    for (const p of names ?? []) playlists.set(p.id as string, { name: p.name as string, items: [] });
    for (const it of items) {
      const pl = playlists.get(it.playlist_id);
      if (!pl || !it.media) continue;
      // Only approved graphics reach screens (same rule as the program builder).
      if (it.media.approval_status && it.media.approval_status !== "approved") continue;
      pl.items.push({ mediaId: it.media_id, title: it.media.title, durationSeconds: it.duration_seconds });
    }
  }

  const emergencies = (emergencyRes.error ? [] : (emergencyRes.data ?? [])).map((e) => {
    const ends = [e.ended_at, e.ends_at].filter(Boolean).map((v) => Date.parse(v as string));
    return {
      id: e.id as string,
      label: e.headline as string,
      panelIds: (e.panel_ids as string[]) ?? [],
      start: Date.parse(e.started_at as string),
      end: ends.length ? Math.min(...ends) : null,
    };
  });
  const power = (powerRes.error ? [] : (powerRes.data ?? [])) as (PowerRuleRow & { panel_id: string })[];

  const groupsOf = (panelId: string) =>
    walls.filter((w) => w.members.some((m) => m.panelId === panelId)).map((w) => w.id);
  const rulesFor = (panelId: string): ScheduleRule[] => {
    const groups = groupsOf(panelId);
    return (schedules ?? [])
      .filter((s) => s.panel_id === panelId || (s.panel_group_id && groups.includes(s.panel_group_id as string)))
      .map(scheduleFromRow);
  };

  return list.flatMap(({ panel, window }) => {
    // A screen in a chained wall plays what the wall's first screen is sent.
    const target = chainedLeadFor(panel.id, walls) ?? panel.id;
    const panelEmergencies: EmergencyForCount[] = emergencies.filter((e) => e.panelIds.includes(panel.id));
    const entries = countPlays({
      from: window.from,
      to: window.to,
      timeZone: panel.organizations?.time_zone ?? "America/New_York",
      rules: rulesFor(target),
      playlists,
      emergencies: panelEmergencies,
      offlineSince: panel.status === "offline" ? Date.parse(panel.offline_since ?? window.from.toISOString()) : null,
      power: power.filter((r) => r.panel_id === target).map(powerFromRow),
      manualOff: panel.screen_on === false,
    });
    return entries.map((e) => ({
      org_id: panel.org_id,
      campus_id: panel.campus_id,
      panel_id: panel.id,
      hour: e.hour,
      kind: e.kind,
      playlist_id: e.playlistId,
      media_id: e.mediaId,
      emergency_id: e.emergencyId,
      label: e.label,
      seconds: Math.round(e.seconds * 1000) / 1000,
      plays: Math.round(e.plays * 1000) / 1000,
    }));
  });
}

async function loadItems(db: SupabaseClient, playlistIds: string[]): Promise<ItemRow[]> {
  const query = (cols: string) =>
    db.from("playlist_items").select(`playlist_id, duration_seconds, media_id, media(${cols})`).in("playlist_id", playlistIds).order("position");
  let res = await query("title, approval_status");
  if (res.error) res = await query("title");
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as unknown as ItemRow[];
}
