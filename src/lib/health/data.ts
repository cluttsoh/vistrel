import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { ruleFromRow, type PowerRule, type PowerRuleRow } from "./rules";
import { WAIT_LIMIT_MS } from "./screenshots";

export interface OpenAlert {
  id: string;
  panelId: string;
  startedAt: string;
  emailedAt: string | null;
  emailError: string | null;
}

/** Open offline alerts for an organization. Empty (not an error) before the migration. */
export async function loadOpenAlerts(supabase: SupabaseClient, orgId: string): Promise<OpenAlert[]> {
  const { data, error } = await supabase
    .from("panel_alerts")
    .select("id, panel_id, started_at, emailed_at, email_error")
    .eq("org_id", orgId)
    .is("resolved_at", null)
    .order("started_at");
  if (error) return [];
  return (data ?? []).map((a) => ({
    id: a.id as string,
    panelId: a.panel_id as string,
    startedAt: a.started_at as string,
    emailedAt: a.emailed_at as string | null,
    emailError: a.email_error as string | null,
  }));
}

export interface Snapshot {
  id: string;
  status: "waiting" | "received" | "ready" | "simulated" | "failed";
  requestedAt: string;
  receivedAt: string | null;
  playerTime: string | null;
  error: string | null;
  imageUrl: string | null;
}

export interface ScreenHealth {
  dbReady: boolean;
  rules: PowerRule[];
  snapshot: Snapshot | null;
  alerts: { id: string; startedAt: string; resolvedAt: string | null }[];
  offlineSince: string | null;
  checkedAt: string | null;
  brightness: number | null;
  screenOn: boolean | null;
  vendor: string;
  playerLinked: boolean;
}

/** Everything the screen page's health section shows. RLS limits it to readable orgs. */
export async function loadScreenHealth(supabase: SupabaseClient, panelId: string): Promise<ScreenHealth> {
  const [panel, rules, shots, alerts] = await Promise.all([
    supabase.from("panels").select("offline_since, health_checked_at, brightness, screen_on, vendor").eq("id", panelId).maybeSingle(),
    supabase.from("panel_power_rules").select("action, percent, weekdays, at_time").eq("panel_id", panelId).order("at_time"),
    supabase
      .from("panel_screenshots")
      .select("id, status, requested_at, received_at, player_time, error, path")
      .eq("panel_id", panelId)
      .order("requested_at", { ascending: false })
      .limit(1),
    supabase.from("panel_alerts").select("id, started_at, resolved_at").eq("panel_id", panelId).order("started_at", { ascending: false }).limit(5),
  ]);
  const dbReady = !panel.error && !rules.error;
  // Whether a VNNOX player is linked (panel_vnnox is service-only).
  const { data: link } = await createAdminClient().from("panel_vnnox").select("player_id").eq("panel_id", panelId).maybeSingle();

  let snapshot: Snapshot | null = null;
  const s = shots.data?.[0];
  if (s) {
    let imageUrl: string | null = null;
    if (s.status === "ready" && s.path) {
      const { data } = await supabase.storage.from("media").createSignedUrl(s.path as string, 3600);
      imageUrl = data?.signedUrl ?? null;
    }
    const stale = s.status === "waiting" && Date.now() - Date.parse(s.requested_at as string) > WAIT_LIMIT_MS;
    snapshot = {
      id: s.id as string,
      status: stale ? "failed" : (s.status as Snapshot["status"]),
      requestedAt: s.requested_at as string,
      receivedAt: s.received_at as string | null,
      playerTime: s.player_time as string | null,
      error: stale ? "The screen didn't send a picture back. It may be offline." : (s.error as string | null),
      imageUrl,
    };
  }

  const p = panel.data as { offline_since: string | null; health_checked_at: string | null; brightness: number | null; screen_on: boolean | null; vendor: string } | null;
  return {
    dbReady,
    rules: ((rules.data ?? []) as PowerRuleRow[]).map(ruleFromRow),
    snapshot,
    alerts: (alerts.data ?? []).map((a) => ({ id: a.id as string, startedAt: a.started_at as string, resolvedAt: a.resolved_at as string | null })),
    offlineSince: p?.offline_since ?? null,
    checkedAt: p?.health_checked_at ?? null,
    brightness: p?.brightness ?? null,
    screenOn: p?.screen_on ?? null,
    vendor: p?.vendor ?? "novastar",
    playerLinked: Boolean(link?.player_id),
  };
}

/** "3 h 20 min", "12 min", "2 days". */
export function durationSince(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return mins % 60 === 0 || hours >= 6 ? `${hours} h` : `${hours} h ${mins % 60} min`;
  return `${Math.floor(hours / 24)} days`;
}
