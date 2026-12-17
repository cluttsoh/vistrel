// Publish queue worker. Runs on a schedule (netlify/functions/publish-worker.mts)
// with the service role. It is the ONLY code that talks to VNNOX, which keeps
// every call inside one rate limit and one call log.
//
// Relative imports only: this file is bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlayerPlatform } from "../vnnox/adapter";
import { isSimulatedPlayer, simulatedPlayerId } from "../vnnox/routed";
import { buildProgramForPanel, type ProgramDraft } from "./program";
import { loadWalls } from "./walls-db";
import { chainedLeadFor } from "../schedule/walls";
import { ruleFromRow, toPlayerSchedules, type PowerRuleRow } from "../health/rules";
import {
  PlayerPlatformError,
  type EmergencyInput,
  type PublishProgramInput,
} from "../vnnox/types";

export interface PublishJob {
  id: string;
  org_id: string;
  panel_id: string | null;
  kind: "program" | "emergency" | "control" | "screenshot";
  attempts: number;
  payload: Record<string, unknown>;
}

export interface WorkerResult {
  claimed: number;
  succeeded: number;
  failed: number;
  retried: number;
}

const MAX_ATTEMPTS = 5;

/** Exponential backoff: 1, 2, 4, 8 minutes. */
export function retryDelayMs(attempts: number): number {
  return 60_000 * 2 ** Math.max(0, attempts - 1);
}

export interface WorkerOptions {
  maxJobs?: number;
  /** Builds a screen's program from the database. Swappable in tests. */
  buildProgram?: (db: SupabaseClient, panelId: string) => Promise<ProgramDraft>;
  /** Loads the organization's walls. Swappable in tests. */
  walls?: typeof loadWalls;
}

export async function processPublishQueue(
  db: SupabaseClient,
  platform: PlayerPlatform,
  { maxJobs = 20, buildProgram = buildProgramForPanel, walls = loadWalls }: WorkerOptions = {},
): Promise<WorkerResult> {
  const result: WorkerResult = { claimed: 0, succeeded: 0, failed: 0, retried: 0 };

  const { data: jobs, error } = await db.rpc("claim_publish_jobs", { max_jobs: maxJobs });
  if (error) throw new Error(`claim_publish_jobs failed: ${error.message}`);
  result.claimed = jobs?.length ?? 0;

  // Screens whose program went out in this run (a chained wall's screens share one).
  const sent = new Set<string>();
  for (const job of (jobs ?? []) as PublishJob[]) {
    try {
      await runJob(db, platform, job, { buildProgram, walls }, sent);
      await db
        .from("publish_jobs")
        .update({ status: "succeeded", last_error: null })
        .eq("id", job.id);
      result.succeeded++;
    } catch (err) {
      const retryable = err instanceof PlayerPlatformError ? err.options.retryable : true;
      const message = (err as Error).message;
      if (retryable && job.attempts < MAX_ATTEMPTS) {
        await db
          .from("publish_jobs")
          .update({
            status: "queued",
            last_error: message,
            run_after: new Date(Date.now() + retryDelayMs(job.attempts)).toISOString(),
          })
          .eq("id", job.id);
        result.retried++;
      } else {
        await db
          .from("publish_jobs")
          .update({
            status: "failed",
            last_error: message,
            vnnox_response: err instanceof PlayerPlatformError ? (err.options.raw ?? null) : null,
          })
          .eq("id", job.id);
        if (job.kind === "screenshot" && typeof job.payload.screenshot_id === "string") {
          await db
            .from("panel_screenshots")
            .update({ status: "failed", error: `Couldn't ask the screen: ${message}` })
            .eq("id", job.payload.screenshot_id);
        }
        result.failed++;
      }
    }
  }
  return result;
}

async function playerIdFor(db: SupabaseClient, platform: PlayerPlatform, panelId: string | null): Promise<string> {
  if (!panelId) throw new PlayerPlatformError("Job has no panel", { retryable: false });
  let { data, error } = await db
    .from("panel_vnnox")
    .select("player_id, simulated")
    .eq("panel_id", panelId)
    .maybeSingle();
  if (error) {
    // Before the demo_screens migration there is no simulated column.
    ({ data, error } = await db.from("panel_vnnox").select("player_id").eq("panel_id", panelId).maybeSingle());
  }
  if (error) throw new Error(error.message);
  const row = data as { player_id: string | null; simulated?: boolean } | null;
  // The mock player stands in for any screen, bound or not, so the whole flow works before VNNOX.
  if (platform.name === "mock") return row?.player_id ?? simulatedPlayerId(panelId);
  // Demo screens stay simulated in live mode.
  if (row?.simulated) return simulatedPlayerId(panelId);
  if (!row?.player_id) {
    throw new PlayerPlatformError("Panel is not bound to a VNNOX player yet", { retryable: false });
  }
  return row.player_id;
}

/** How long a signed emergency picture stays valid: past VNNOX's 24-hour cap. */
const EMERGENCY_URL_SECONDS = 2 * 24 * 3600;

export interface EmergencyImage {
  path: string;
  md5: string;
  bytes: number;
  width: number;
  height: number;
}

/** An emergency message must be seen: turn a screen that a timetable blacked out back on. */
async function wakeScreen(platform: PlayerPlatform, playerId: string) {
  try {
    await platform.setScreenPower([playerId], true);
  } catch (err) {
    console.warn("emergency: couldn't turn the screen on", (err as Error).message);
  }
}

async function runJob(
  db: SupabaseClient,
  platform: PlayerPlatform,
  job: PublishJob,
  { buildProgram, walls }: Required<Pick<WorkerOptions, "buildProgram" | "walls">>,
  sent: Set<string>,
) {
  const p = job.payload;

  switch (job.kind) {
    case "program": {
      // Jobs normally carry no program: it is built at send time, so a burst of
      // edits sends the latest state and signed media URLs start fresh.
      if (Array.isArray(p.slides)) {
        const playerId = await playerIdFor(db, platform, job.panel_id);
        await platform.publishProgram({ ...(p as unknown as Omit<PublishProgramInput, "playerIds">), playerIds: [playerId] });
        return;
      }
      // A screen in a chained wall plays what the wall's first screen is sent.
      let target = job.panel_id as string;
      const lead = chainedLeadFor(target, await walls(db, job.org_id));
      if (lead) target = lead;
      if (sent.has(target)) {
        await db.from("publish_jobs").update({ payload: { ...p, sent_with: target } }).eq("id", job.id);
        return;
      }
      const playerId = await playerIdFor(db, platform, target);
      const draft = await buildProgram(db, target);
      await platform.publishProgram({ ...draft, playerIds: [playerId] });
      sent.add(target);
      // Keep a copy of what was sent (service-only column) for support and the simulator.
      await db
        .from("publish_jobs")
        .update({ payload: { ...p, ...(lead ? { sent_with: lead } : {}), sent: draft } })
        .eq("id", job.id);
      return;
    }
    case "emergency": {
      const playerId = await playerIdFor(db, platform, job.panel_id);
      if (p.cancel) return platform.cancelEmergency([playerId]);
      if (p.image) {
        // Ended before this job ran: nothing to show.
        if (typeof p.alert_id === "string") {
          const { data: alert } = await db.from("emergency_alerts").select("ended_at").eq("id", p.alert_id).maybeSingle();
          if (!alert || alert.ended_at) return;
        }
        const img = p.image as EmergencyImage;
        const { data: signed, error } = await db.storage.from("media").createSignedUrl(img.path, EMERGENCY_URL_SECONDS);
        if (error || !signed?.signedUrl) throw new Error(error?.message ?? "Couldn't sign the emergency picture");
        const seconds = Number(p.duration_seconds) > 0 ? Number(p.duration_seconds) : undefined;
        await wakeScreen(platform, playerId);
        return platform.startEmergency({
          playerIds: [playerId],
          durationSeconds: seconds,
          slides: [
            {
              durationSeconds: seconds ?? 86_400,
              transition: "cut",
              media: { url: signed.signedUrl, md5: img.md5, sizeBytes: img.bytes, kind: "image", widthPx: img.width, heightPx: img.height },
            },
          ],
        });
      }
      await platform.startEmergency({
        ...(p as unknown as Omit<EmergencyInput, "playerIds">),
        playerIds: [playerId],
      });
      await wakeScreen(platform, playerId);
      return;
    }
    case "control": {
      // A chained wall's screens are all driven by the first screen's player.
      let target = job.panel_id as string;
      if (target) {
        const lead = chainedLeadFor(target, await walls(db, job.org_id).catch(() => []));
        if (lead) target = lead;
      }
      const playerId = await playerIdFor(db, platform, target);
      if (p.action === "brightness") {
        await platform.setBrightness([playerId], Number(p.percent));
        await db.from("panels").update({ brightness: Math.round(Number(p.percent)) }).eq("id", job.panel_id);
        return;
      }
      if (p.action === "power") {
        await platform.setScreenPower([playerId], Boolean(p.on));
        await db.from("panels").update({ screen_on: Boolean(p.on) }).eq("id", job.panel_id);
        return;
      }
      if (p.action === "restart") return platform.restart([playerId]);
      if (p.action === "schedule") {
        // Built at send time from the latest saved times, like programs.
        const { data: rows, error } = await db
          .from("panel_power_rules")
          .select("action, percent, weekdays, at_time")
          .eq("panel_id", target);
        if (error) throw new PlayerPlatformError(`Couldn't read the screen's times: ${error.message}`, { retryable: false });
        const schedules = toPlayerSchedules(((rows ?? []) as PowerRuleRow[]).map(ruleFromRow));
        await platform.setScreenSchedule([playerId], schedules.screen);
        await platform.setBrightnessSchedule([playerId], schedules.brightness);
        await db.from("publish_jobs").update({ payload: { ...p, sent: schedules } }).eq("id", job.id);
        return;
      }
      throw new PlayerPlatformError(`Unknown control action ${String(p.action)}`, { retryable: false });
    }
    case "screenshot": {
      let target = job.panel_id as string;
      const lead = target ? chainedLeadFor(target, await walls(db, job.org_id).catch(() => [])) : null;
      if (lead) target = lead;
      const playerId = await playerIdFor(db, platform, target);
      await platform.requestScreenshot(playerId, String(p.noticeUrl));
      // The mock has no camera: the app shows the simulator's picture instead.
      if (isSimulatedPlayer(playerId) && typeof p.screenshot_id === "string") {
        await db
          .from("panel_screenshots")
          .update({ status: "simulated", received_at: new Date().toISOString() })
          .eq("id", p.screenshot_id);
      }
      return;
    }
  }
}
