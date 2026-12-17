import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { ruleFromRow, type ScheduleRule } from "@/lib/schedule/resolve";
import { SCHEDULE_COLUMNS } from "@/lib/publish/program";
import { createAdminClient } from "@/lib/supabase/admin";
import { enqueueProgramRefresh } from "@/lib/publish/enqueue";
import { loadWalls } from "@/lib/publish/walls-db";
import { chainedLeadFor, slotsFor, type Wall, type WallSlot } from "@/lib/schedule/walls";

/** Browser previews read media through short-lived signed URLs. */
const PREVIEW_URL_SECONDS = 3600;

export interface SimSlide {
  url: string;
  kind: "image" | "video";
  durationSeconds: number;
  transition: "cut" | "fade";
  /** Set when the graphic is one slice of a design made for screens side by side. */
  designId?: string;
  designPart?: number;
}

export interface SimPlaylist {
  id: string;
  name: string;
  slides: SimSlide[];
}

export interface ScreenInfo {
  id: string;
  name: string;
  widthPx: number;
  heightPx: number;
  status: "online" | "offline" | "unknown";
  campus: string | null;
  groupIds: string[];
  /** Where the screen sits in each wall it belongs to. */
  slots: WallSlot[];
  /** For a screen in a chained wall, the first screen, whose plan the whole wall plays. */
  drivenBy: string | null;
  /** The screen and groups whose plans reach this screen. */
  planFrom: { panelId: string; groupIds: string[] };
}

export const DEFAULT_SIZE = { widthPx: 1080, heightPx: 1920 };

/** Signs many storage paths at once. Missing files are simply left out. */
export async function signPaths(supabase: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data } = await supabase.storage.from("media").createSignedUrls(unique, PREVIEW_URL_SECONDS);
  for (const s of data ?? []) if (s.path && s.signedUrl) out.set(s.path, s.signedUrl);
  return out;
}

export async function loadScreens(supabase: SupabaseClient, orgId: string, walls?: Wall[]): Promise<ScreenInfo[]> {
  const [{ data: panels }, allWalls] = await Promise.all([
    supabase
      .from("panels")
      .select("id, friendly_name, serial_number, status, width_px, height_px, campuses(name)")
      .eq("org_id", orgId)
      .order("friendly_name"),
    walls ? Promise.resolve(walls) : loadWalls(supabase, orgId).catch(() => [] as Wall[]),
  ]);
  const groupsOf = (panelId: string) =>
    allWalls.filter((w) => w.members.some((m) => m.panelId === panelId)).map((w) => w.id);
  return (panels ?? []).map((p) => {
    const drivenBy = chainedLeadFor(p.id, allWalls);
    const planPanel = drivenBy ?? p.id;
    return {
      id: p.id,
      name: p.friendly_name ?? p.serial_number,
      widthPx: p.width_px ?? DEFAULT_SIZE.widthPx,
      heightPx: p.height_px ?? DEFAULT_SIZE.heightPx,
      status: p.status as ScreenInfo["status"],
      campus: (p.campuses as unknown as { name: string } | null)?.name ?? null,
      groupIds: groupsOf(p.id),
      slots: slotsFor(p.id, allWalls),
      drivenBy,
      planFrom: { panelId: planPanel, groupIds: groupsOf(planPanel) },
    };
  });
}

export interface ScheduleRow {
  id: string;
  kind: string;
  playlist_id: string;
  name: string | null;
  priority: number;
  days_of_week: number[] | null;
  start_time: string | null;
  end_time: string | null;
  start_date: string | null;
  end_date: string | null;
  panel_id: string | null;
  panel_group_id: string | null;
  created_at: string;
}

export async function loadScheduleRows(supabase: SupabaseClient, orgId: string): Promise<ScheduleRow[]> {
  const { data } = await supabase.from("schedules").select(SCHEDULE_COLUMNS).eq("org_id", orgId);
  return (data ?? []) as ScheduleRow[];
}

/**
 * The rules that reach one screen: aimed at it, or at a group it is in. A
 * screen in a chained wall plays the wall's first screen's plan, as the real
 * wall does.
 */
export function rulesForScreen(rows: ScheduleRow[], screen: ScreenInfo): ScheduleRule[] {
  const { panelId, groupIds } = screen.planFrom ?? { panelId: screen.id, groupIds: screen.groupIds };
  return rows
    .filter((r) => r.panel_id === panelId || (r.panel_group_id && groupIds.includes(r.panel_group_id)))
    .map(ruleFromRow);
}

/** Playlists with their slides and preview URLs. Pass ids to load only some. */
export async function loadPlaylists(
  supabase: SupabaseClient,
  orgId: string,
  ids?: string[],
): Promise<Record<string, SimPlaylist>> {
  let q = supabase.from("playlists").select("id, name").eq("org_id", orgId);
  if (ids) {
    if (ids.length === 0) return {};
    q = q.in("id", ids);
  }
  const { data: lists } = await q;
  const listIds = (lists ?? []).map((l) => l.id as string);
  if (listIds.length === 0) return {};

  // media.design_id / design_part arrive with the graphics editor migration.
  const query = (cols: string) =>
    supabase
      .from("playlist_items")
      .select(`playlist_id, position, duration_seconds, transition, media(${cols})`)
      .in("playlist_id", listIds)
      .order("position");
  // Previews show what screens really play: graphics waiting for approval (or
  // sent back) are left out, as the publish worker leaves them out.
  let res = await query("storage_path, kind, design_id, design_part, approval_status");
  if (res.error) res = await query("storage_path, kind, design_id, design_part");
  if (res.error) res = await query("storage_path, kind");
  const rows = (res.data ?? []) as unknown as {
    playlist_id: string;
    duration_seconds: number;
    transition: "cut" | "fade";
    media: {
      storage_path: string;
      kind: "image" | "video";
      design_id?: string | null;
      design_part?: number | null;
      approval_status?: "approved" | "pending" | "rejected" | null;
    } | null;
  }[];
  const urls = await signPaths(supabase, rows.map((r) => r.media?.storage_path ?? ""));

  const out: Record<string, SimPlaylist> = {};
  for (const l of lists ?? []) out[l.id] = { id: l.id, name: l.name, slides: [] };
  for (const r of rows) {
    const url = r.media ? urls.get(r.media.storage_path) : undefined;
    if (!url || !r.media) continue;
    if (r.media.approval_status && r.media.approval_status !== "approved") continue;
    out[r.playlist_id]?.slides.push({
      url,
      kind: r.media.kind,
      durationSeconds: r.duration_seconds,
      transition: r.transition,
      ...(r.media.design_id != null && r.media.design_part != null
        ? { designId: r.media.design_id, designPart: r.media.design_part }
        : {}),
    });
  }
  return out;
}

/**
 * Preview URLs for every slice of the multi-screen designs these playlists
 * use, left to right, so each screen of a wall can show its own slice.
 */
export async function loadDesignParts(
  supabase: SupabaseClient,
  playlists: Record<string, SimPlaylist>,
): Promise<Record<string, string[]>> {
  const ids = [...new Set(Object.values(playlists).flatMap((p) => p.slides.map((s) => s.designId)).filter(Boolean) as string[])];
  if (ids.length === 0) return {};
  const { data, error } = await supabase.from("media").select("design_id, design_part, storage_path").in("design_id", ids);
  if (error || !data) return {};
  const urls = await signPaths(supabase, data.map((m) => m.storage_path as string));
  const out: Record<string, string[]> = {};
  for (const m of data) {
    const url = urls.get(m.storage_path as string);
    if (!url || m.design_part == null) continue;
    (out[m.design_id as string] ??= [])[m.design_part as number] = url;
  }
  return out;
}

/**
 * After a change the user already made through RLS, queue the screens to
 * receive the new program. Never fails the user's action: the daily refresh
 * catches anything missed.
 */
export async function queueScreenUpdate(orgId: string, reason: string, userId: string, panelIds?: string[]) {
  try {
    await enqueueProgramRefresh(createAdminClient(), orgId, { reason, requestedBy: userId, panelIds });
  } catch (err) {
    console.error("queueScreenUpdate failed", err);
  }
}
