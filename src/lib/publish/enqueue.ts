// Queues "send the latest program" jobs after content changes. Relative
// imports only: the daily refresh function bundles this file for Netlify.
//
// Uses the service role (publish_jobs is not writable by clients). Callers in
// the app must first make their change through the user's own client, so RLS
// has already proved the user may change this organization.

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Queue one program job per screen, skipping screens that already have one
 * waiting (the worker builds from the latest state, so one is enough).
 * Pass no panelIds to refresh every screen in the organization.
 */
export async function enqueueProgramRefresh(
  admin: SupabaseClient,
  orgId: string,
  { panelIds, reason, requestedBy }: { panelIds?: string[]; reason: string; requestedBy?: string | null },
): Promise<number> {
  let query = admin.from("panels").select("id").eq("org_id", orgId);
  if (panelIds) {
    if (panelIds.length === 0) return 0;
    query = query.in("id", panelIds);
  }
  const { data: panels, error } = await query;
  if (error) throw new Error(error.message);
  const ids = (panels ?? []).map((p) => p.id as string);
  if (ids.length === 0) return 0;

  const { data: waiting, error: wErr } = await admin
    .from("publish_jobs")
    .select("panel_id")
    .eq("kind", "program")
    .eq("status", "queued")
    .in("panel_id", ids);
  if (wErr) throw new Error(wErr.message);
  const already = new Set((waiting ?? []).map((j) => j.panel_id as string));

  const rows = ids
    .filter((id) => !already.has(id))
    .map((panel_id) => ({
      org_id: orgId,
      panel_id,
      kind: "program" as const,
      payload: { reason },
      requested_by: requestedBy ?? null,
    }));
  if (rows.length === 0) return 0;
  const { error: iErr } = await admin.from("publish_jobs").insert(rows);
  if (iErr) throw new Error(iErr.message);
  return rows.length;
}

/**
 * Re-sends each screen's on/off and brightness times (daily), so a screen
 * that was offline or still in mock mode when they were saved gets them, and
 * the dates on the player keep rolling forward. Skips quietly before the
 * panel_health_and_power migration.
 */
export async function enqueueScheduleRefresh(admin: SupabaseClient, orgId: string): Promise<number> {
  const { data, error } = await admin.from("panel_power_rules").select("panel_id").eq("org_id", orgId);
  if (error) return 0;
  const ids = [...new Set((data ?? []).map((r) => r.panel_id as string))];
  if (ids.length === 0) return 0;
  const { error: iErr } = await admin.from("publish_jobs").insert(
    ids.map((panel_id) => ({ org_id: orgId, panel_id, kind: "control" as const, payload: { action: "schedule", reason: "daily refresh" } })),
  );
  if (iErr) throw new Error(iErr.message);
  return ids.length;
}
