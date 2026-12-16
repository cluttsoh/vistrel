import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumn } from "./accounts";

// NovaStar link state per panel. panel_vnnox is service-only, so staff pages read
// it here after their own role check.

export interface NovaStarState {
  playerId: string | null;
  registration: string;
  error: string | null;
  registeredAt: string | null;
  checkedAt: string | null;
}

export interface RegistryState {
  /** False until staff_setup.sql has been applied to the database. */
  dbReady: boolean;
  byPanel: Map<string, NovaStarState>;
  vendorByPanel: Map<string, string>;
}

export async function loadRegistryState(panelIds: string[]): Promise<RegistryState> {
  const admin = createAdminClient();
  const byPanel = new Map<string, NovaStarState>();
  const vendorByPanel = new Map<string, string>();
  if (panelIds.length === 0) {
    const { error } = await admin.from("panels").select("vendor").limit(1);
    return { dbReady: !isMissingColumn(error), byPanel, vendorByPanel };
  }

  const [rows, vendors] = await Promise.all([
    admin.from("panel_vnnox").select("panel_id, player_id, registration, registration_error, registered_at, checked_at").in("panel_id", panelIds),
    admin.from("panels").select("id, vendor").in("id", panelIds),
  ]);
  if (isMissingColumn(rows.error) || isMissingColumn(vendors.error)) {
    const { data } = await admin.from("panel_vnnox").select("panel_id, player_id, registered_at").in("panel_id", panelIds);
    for (const r of data ?? []) {
      byPanel.set(r.panel_id, { playerId: r.player_id, registration: r.player_id ? "added" : "not_sent", error: null, registeredAt: r.registered_at, checkedAt: null });
    }
    return { dbReady: false, byPanel, vendorByPanel };
  }
  for (const r of rows.data ?? []) {
    byPanel.set(r.panel_id, {
      playerId: r.player_id,
      registration: r.registration,
      error: r.registration_error,
      registeredAt: r.registered_at,
      checkedAt: r.checked_at,
    });
  }
  for (const v of vendors.data ?? []) vendorByPanel.set(v.id, v.vendor);
  return { dbReady: true, byPanel, vendorByPanel };
}

/** Plain words for a panel's NovaStar state. */
export function novaStarLabel(state: NovaStarState | undefined, vendor = "novastar"): { text: string; tone: "ok" | "wait" | "bad" | "idle" } {
  if (vendor === "huidu") return { text: "Huidu: not supported yet", tone: "idle" };
  if (!state) return { text: "Not sent to NovaStar", tone: "idle" };
  if (state.playerId) return { text: "Linked to NovaStar", tone: "ok" };
  switch (state.registration) {
    case "queued":
      return { text: "Sending to NovaStar…", tone: "wait" };
    case "waiting_approval":
      return { text: "Waiting for NovaStar approval", tone: "wait" };
    case "added":
      return { text: "On our NovaStar account, waiting for it to connect", tone: "wait" };
    case "simulated":
      return { text: "Simulated (mock mode)", tone: "ok" };
    case "failed":
      return { text: "NovaStar refused it", tone: "bad" };
    default:
      return { text: "Not sent to NovaStar", tone: "idle" };
  }
}

export const toneClass = {
  ok: "text-emerald-300",
  wait: "text-amber-200",
  bad: "text-red-300",
  idle: "text-muted",
} as const;
