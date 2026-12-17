// Panel registry upkeep, run by the publish worker after the queue.
//
//   1. Sends queued registrations: POST /v2/player/iot-add adds serial numbers to
//      our VNNOX account. Until NovaStar approves our enterprise account this is
//      refused (403); those panels wait as "waiting_approval" and staff send them
//      again from the panel registry once approval lands.
//   2. Finds player IDs: VNNOX only assigns one when the player first connects,
//      so every 15 minutes we look unbound NovaStar serials up in the player list
//      (a basic call, which works today) and link the ones that turned up.
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlayerPlatform } from "../vnnox/adapter";
import { PlayerPlatformError, VnnoxPermissionError, type PlayerSummary, type RegisteredPlayer } from "../vnnox/types";

export type Registration = "not_sent" | "queued" | "waiting_approval" | "added" | "simulated" | "failed";

export interface RegistrationUpdate {
  registration: Registration;
  registration_error: string | null;
  player_id?: string;
  registered_at?: string;
}

export const LOOKUP_EVERY_MS = 15 * 60_000;

/** What to record for each serial after an iot-add attempt. */
export function registrationOutcome(
  platform: PlayerPlatform["name"],
  serials: string[],
  result: { players?: RegisteredPlayer[]; error?: unknown },
  now = new Date(),
): Map<string, RegistrationUpdate | null> {
  const out = new Map<string, RegistrationUpdate | null>();
  const err = result.error;
  for (const serial of serials) {
    if (!err) {
      if (platform === "mock") {
        // Mock mode never writes fake player IDs: they'd break the switch to live.
        out.set(serial, { registration: "simulated", registration_error: null, registered_at: now.toISOString() });
        continue;
      }
      const playerId = result.players?.find((p) => p.serialNumber === serial)?.playerId;
      out.set(serial, {
        registration: "added",
        registration_error: null,
        registered_at: now.toISOString(),
        ...(playerId ? { player_id: playerId } : {}),
      });
    } else if (err instanceof VnnoxPermissionError) {
      out.set(serial, {
        registration: "waiting_approval",
        registration_error: "NovaStar hasn't approved our enterprise account yet, so it refused to add players.",
      });
    } else if (err instanceof PlayerPlatformError && !err.options.retryable) {
      out.set(serial, { registration: "failed", registration_error: err.message });
    } else {
      // Network trouble or a VNNOX hiccup: stays queued, next run tries again.
      out.set(serial, { registration: "queued", registration_error: (err as Error).message ?? String(err) });
    }
  }
  return out;
}

/** Serial -> player for the unbound serials that are now on our VNNOX account. */
export function matchPlayers(serials: string[], players: PlayerSummary[]): Map<string, PlayerSummary> {
  const bySerial = new Map(players.filter((p) => p.serialNumber && p.playerId).map((p) => [p.serialNumber.toUpperCase(), p]));
  const out = new Map<string, PlayerSummary>();
  for (const serial of serials) {
    const hit = bySerial.get(serial.toUpperCase());
    if (hit) out.set(serial, hit);
  }
  return out;
}

export interface RegistryResult {
  sent: number;
  linked: number;
  skipped?: string;
}

interface RegistryRow {
  panel_id: string;
  player_id: string | null;
  checked_at: string | null;
  panels: { serial_number: string; vendor: string } | null;
}

export async function processPanelRegistry(
  db: SupabaseClient,
  platform: PlayerPlatform,
  now = new Date(),
): Promise<RegistryResult> {
  const result: RegistryResult = { sent: 0, linked: 0 };

  // 1. Queued registrations (one iot-add call takes up to 100 serials).
  const { data: queued, error } = await db
    .from("panel_vnnox")
    .select("panel_id, player_id, checked_at, panels!inner(serial_number, vendor)")
    .eq("registration", "queued")
    .eq("panels.vendor", "novastar")
    .limit(100);
  if (error) {
    // Before the staff_setup migration the columns don't exist: nothing to do.
    return { ...result, skipped: error.message };
  }
  let rows = (queued ?? []) as unknown as RegistryRow[];
  // Demo screens are never sent to NovaStar: they stay simulated.
  const demo = await demoPanelIds(db, rows.map((r) => r.panel_id));
  if (demo.size > 0) {
    await db
      .from("panel_vnnox")
      .update({ registration: "simulated", registration_error: null, registered_at: now.toISOString() })
      .in("panel_id", [...demo]);
    rows = rows.filter((r) => !demo.has(r.panel_id));
  }
  if (rows.length > 0) {
    const serials = rows.map((r) => r.panels!.serial_number);
    let players: RegisteredPlayer[] | undefined;
    let failure: unknown;
    try {
      players = await platform.registerPlayers(serials);
    } catch (e) {
      failure = e;
    }
    const outcome = registrationOutcome(platform.name, serials, { players, error: failure }, now);
    for (const row of rows) {
      const update = outcome.get(row.panels!.serial_number);
      if (update) await db.from("panel_vnnox").update(update).eq("panel_id", row.panel_id);
    }
    result.sent = rows.length;
  }

  // 2. Player ID lookup (live only; the mock stands in for every screen).
  if (platform.name !== "vnnox") return result;
  const stale = new Date(now.getTime() - LOOKUP_EVERY_MS).toISOString();
  const { data: unbound } = await db
    .from("panel_vnnox")
    .select("panel_id, player_id, checked_at, panels!inner(serial_number, vendor)")
    .is("player_id", null)
    .eq("panels.vendor", "novastar")
    .or(`checked_at.is.null,checked_at.lt."${stale}"`)
    .limit(500);
  const unboundRows = (unbound ?? []) as unknown as RegistryRow[];
  const demoUnbound = await demoPanelIds(db, unboundRows.map((r) => r.panel_id));
  const waiting = unboundRows.filter((r) => !demoUnbound.has(r.panel_id));
  if (waiting.length === 0) return result;

  const found: PlayerSummary[] = [];
  for (let start = 0, total = Infinity; start < total && start < 1000; start += 100) {
    const page = await platform.listPlayers({ start, count: 100 });
    found.push(...page.players);
    total = page.total;
    if (page.players.length === 0) break;
  }
  const matches = matchPlayers(waiting.map((r) => r.panels!.serial_number), found);
  for (const row of waiting) {
    const hit = matches.get(row.panels!.serial_number);
    if (hit) {
      await db
        .from("panel_vnnox")
        .update({ player_id: hit.playerId, registration: "added", registration_error: null, checked_at: now.toISOString(), registered_at: now.toISOString() })
        .eq("panel_id", row.panel_id);
      await db
        .from("panels")
        .update({ status: hit.online ? "online" : "offline", last_seen_at: hit.lastSeenAt ?? null, firmware_version: hit.firmwareVersion ?? null })
        .eq("id", row.panel_id);
      result.linked++;
    }
  }
  const notFound = waiting.filter((r) => !matches.has(r.panels!.serial_number)).map((r) => r.panel_id);
  if (notFound.length > 0) await db.from("panel_vnnox").update({ checked_at: now.toISOString() }).in("panel_id", notFound);
  return result;
}

/** Panels staff marked as demo screens (none before the demo_screens migration). */
async function demoPanelIds(db: SupabaseClient, panelIds: string[]): Promise<Set<string>> {
  if (panelIds.length === 0) return new Set();
  const { data, error } = await db.from("panel_vnnox").select("panel_id").eq("simulated", true).in("panel_id", panelIds);
  if (error) return new Set();
  return new Set((data ?? []).map((r) => r.panel_id as string));
}
