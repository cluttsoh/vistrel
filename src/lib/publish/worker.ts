// Publish queue worker. Runs on a schedule (netlify/functions/publish-worker.mts)
// with the service role. It is the ONLY code that talks to VNNOX, which keeps
// every call inside one rate limit and one call log.
//
// Relative imports only: this file is bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlayerPlatform } from "../vnnox/adapter";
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

export async function processPublishQueue(
  db: SupabaseClient,
  platform: PlayerPlatform,
  { maxJobs = 20 }: { maxJobs?: number } = {},
): Promise<WorkerResult> {
  const result: WorkerResult = { claimed: 0, succeeded: 0, failed: 0, retried: 0 };

  const { data: jobs, error } = await db.rpc("claim_publish_jobs", { max_jobs: maxJobs });
  if (error) throw new Error(`claim_publish_jobs failed: ${error.message}`);
  result.claimed = jobs?.length ?? 0;

  for (const job of (jobs ?? []) as PublishJob[]) {
    try {
      await runJob(db, platform, job);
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
        result.failed++;
      }
    }
  }
  return result;
}

async function playerIdFor(db: SupabaseClient, panelId: string | null): Promise<string> {
  if (!panelId) throw new PlayerPlatformError("Job has no panel", { retryable: false });
  const { data, error } = await db
    .from("panel_vnnox")
    .select("player_id")
    .eq("panel_id", panelId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.player_id) {
    throw new PlayerPlatformError("Panel is not bound to a VNNOX player yet", { retryable: false });
  }
  return data.player_id as string;
}

async function runJob(db: SupabaseClient, platform: PlayerPlatform, job: PublishJob) {
  const playerId = await playerIdFor(db, job.panel_id);
  const p = job.payload;

  switch (job.kind) {
    case "program":
      return platform.publishProgram({
        ...(p as unknown as Omit<PublishProgramInput, "playerIds">),
        playerIds: [playerId],
      });
    case "emergency":
      if (p.cancel) return platform.cancelEmergency([playerId]);
      return platform.startEmergency({
        ...(p as unknown as Omit<EmergencyInput, "playerIds">),
        playerIds: [playerId],
      });
    case "control":
      if (p.action === "brightness") return platform.setBrightness([playerId], Number(p.percent));
      if (p.action === "power") return platform.setScreenPower([playerId], Boolean(p.on));
      if (p.action === "restart") return platform.restart([playerId]);
      throw new PlayerPlatformError(`Unknown control action ${String(p.action)}`, { retryable: false });
    case "screenshot":
      return platform.requestScreenshot(playerId, String(p.noticeUrl));
  }
}
