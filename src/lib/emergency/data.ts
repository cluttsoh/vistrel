import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { signPaths, type ScreenInfo } from "@/lib/content/data";
import type { EmergencyImage } from "@/lib/publish/worker";
import type { Wall } from "@/lib/schedule/walls";
import { emergencyOutputs, sliceFor } from "./targets";
import { findPreset, type PresetId } from "./presets";

export interface ActiveAlert {
  id: string;
  preset: PresetId;
  name: string;
  headline: string;
  message: string;
  allScreens: boolean;
  panelIds: string[];
  sentTo: string[];
  images: Record<string, EmergencyImage>;
  startedAt: string;
  endsAt: string | null;
  startedBy: string | null;
}

export interface EmergencyState {
  /** False until the emergency migration is applied. */
  ready: boolean;
  active: ActiveAlert | null;
}

/** The organization's open alert, if any (one whose end time has passed counts as over). */
export async function loadEmergencyState(supabase: SupabaseClient, orgId: string): Promise<EmergencyState> {
  const { data, error } = await supabase
    .from("emergency_alerts")
    .select("id, preset, headline, message, all_screens, panel_ids, sent_to, images, started_at, ends_at, started_by")
    .eq("org_id", orgId)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    // Missing table (migration not applied yet) or any other read failure: no takeover shown.
    return { ready: !/emergency_alerts/i.test(error.message), active: null };
  }
  if (!data || (data.ends_at && new Date(data.ends_at).getTime() <= Date.now())) return { ready: true, active: null };
  const { data: who } = data.started_by
    ? await supabase.from("profiles").select("full_name, email").eq("id", data.started_by).maybeSingle()
    : { data: null };
  return {
    ready: true,
    active: {
      id: data.id,
      preset: data.preset as PresetId,
      name: findPreset(data.preset).name,
      headline: data.headline,
      message: data.message,
      allScreens: data.all_screens,
      panelIds: data.panel_ids ?? [],
      sentTo: data.sent_to ?? [],
      images: (data.images ?? {}) as Record<string, EmergencyImage>,
      startedAt: data.started_at,
      endsAt: data.ends_at,
      startedBy: who?.full_name || who?.email?.split("@")[0] || null,
    },
  };
}

export interface Takeover {
  url: string;
  label: string;
  offsetPx: number;
  canvasWidthPx: number;
}

/** What each covered screen shows during the alert, for the previews. */
export async function takeoversFor(
  supabase: SupabaseClient,
  alert: ActiveAlert | null,
  screens: ScreenInfo[],
  walls: Wall[],
): Promise<Record<string, Takeover>> {
  if (!alert) return {};
  const urls = await signPaths(supabase, Object.values(alert.images).map((i) => i.path));
  const covered = screens.filter((s) => alert.panelIds.includes(s.id));
  const outputs = emergencyOutputs(covered, walls);
  const out: Record<string, Takeover> = {};
  for (const s of covered) {
    const slice = sliceFor(s.id, outputs, walls);
    const img = slice ? alert.images[slice.sizeKey] : undefined;
    const url = img ? urls.get(img.path) : undefined;
    if (slice && url) out[s.id] = { url, label: alert.name, offsetPx: slice.offsetPx, canvasWidthPx: slice.canvasWidthPx };
  }
  return out;
}
