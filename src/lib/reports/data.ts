import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { signPaths } from "@/lib/content/data";
import type { ReportRange } from "./range";

export interface ReportTotals {
  plays: number;
  content_seconds: number;
  emergency_seconds: number;
  idle_seconds: number;
  off_seconds: number;
  offline_seconds: number;
  screens: number;
  graphics: number;
  from_player: boolean | null;
  first_hour: string | null;
  last_hour: string | null;
}

export interface MediaLine {
  media_id: string;
  label: string | null;
  plays: number;
  seconds: number;
  screens: number;
  first_hour: string;
  last_hour: string;
}

export interface PanelLine {
  panel_id: string;
  plays: number;
  content_seconds: number;
  emergency_seconds: number;
  idle_seconds: number;
  off_seconds: number;
  offline_seconds: number;
}

export interface DetailLine {
  day: string;
  panel_id: string;
  kind: "content" | "emergency" | "idle" | "off" | "offline";
  media_id: string | null;
  label: string | null;
  plays: number;
  seconds: number;
}

export interface PlayReport {
  totals: ReportTotals;
  by_media: MediaLine[];
  by_panel: PanelLine[];
  by_day: { day: string; plays: number; seconds: number }[];
  by_hour_of_day: { h: number; plays: number }[];
  emergencies: { emergency_id: string; label: string | null; seconds: number; screens: number; first_hour: string }[];
  detail: DetailLine[] | null;
}

export interface ReportFilters {
  range: ReportRange;
  panelId?: string | null;
  campusId?: string | null;
  mediaId?: string | null;
  detail?: boolean;
}

export interface ScreenName {
  id: string;
  name: string;
  campusId: string | null;
}

export interface MediaInfo {
  id: string;
  title: string | null;
  kind: string;
  url: string | null;
}

export type ReportResult =
  | { ready: false }
  | { ready: true; report: PlayReport; screens: Map<string, ScreenName>; media: Map<string, MediaInfo> };

/** The Reports page's numbers. The database sums them and applies the caller's own access. */
export async function loadPlayReport(
  supabase: SupabaseClient,
  org: { id: string; time_zone: string },
  filters: ReportFilters,
  { thumbnails = true }: { thumbnails?: boolean } = {},
): Promise<ReportResult> {
  const [{ data, error }, { data: panels }] = await Promise.all([
    supabase.rpc("play_report", {
      target_org: org.id,
      from_ts: filters.range.from.toISOString(),
      to_ts: filters.range.to.toISOString(),
      time_zone: org.time_zone,
      only_panel: filters.panelId || null,
      only_campus: filters.campusId || null,
      only_media: filters.mediaId || null,
      with_detail: filters.detail ?? false,
    }),
    supabase.from("panels").select("id, friendly_name, serial_number, campus_id").eq("org_id", org.id).order("friendly_name"),
  ]);
  if (error || !data) return { ready: false };
  const report = data as PlayReport;

  const screens = new Map<string, ScreenName>(
    (panels ?? []).map((p) => [
      p.id as string,
      { id: p.id as string, name: (p.friendly_name as string | null) ?? (p.serial_number as string), campusId: (p.campus_id as string | null) ?? null },
    ]),
  );

  const mediaIds = [...new Set([...report.by_media.map((m) => m.media_id), ...(filters.mediaId ? [filters.mediaId] : [])].filter(Boolean))];
  const media = new Map<string, MediaInfo>();
  if (mediaIds.length > 0) {
    const { data: rows } = await supabase.from("media").select("id, title, kind, storage_path").in("id", mediaIds.slice(0, 200));
    const urls = thumbnails ? await signPaths(supabase, (rows ?? []).map((r) => r.storage_path as string)) : new Map<string, string>();
    for (const r of rows ?? []) {
      media.set(r.id as string, {
        id: r.id as string,
        title: (r.title as string | null) ?? null,
        kind: r.kind as string,
        url: urls.get(r.storage_path as string) ?? null,
      });
    }
  }
  return { ready: true, report, screens, media };
}

/** Screen names, falling back to "Removed screen" for history from a screen that's gone. */
export function screenName(screens: Map<string, ScreenName>, id: string): string {
  return screens.get(id)?.name ?? "Removed screen";
}

export function mediaTitle(media: Map<string, MediaInfo>, id: string | null, label: string | null): string {
  if (!id) return label ?? "Untitled";
  return media.get(id)?.title || label || "Untitled graphic";
}
