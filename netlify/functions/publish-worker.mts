// Scheduled every minute by Netlify. Drains the publish queue through the
// player platform (mock until VNNOX credentials exist), then checks screen
// health and sends offline alerts.
import type { Config } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";
import { processPublishQueue } from "../../src/lib/publish/worker";
import { processPanelRegistry } from "../../src/lib/publish/registry";
import { createPlayerPlatform } from "../../src/lib/vnnox/index";
import { processHealthChecks } from "../../src/lib/health/check";
import { processScreenshots } from "../../src/lib/health/screenshots";
import { processPlayCounts } from "../../src/lib/reports/count";

const publishWorker = async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    console.warn("publish-worker: Supabase env vars missing; skipping run.");
    return;
  }
  const db = createClient(url, secret, { auth: { persistSession: false } });

  const platform = createPlayerPlatform(process.env, {
    onCall: async (call) => {
      await db.from("vnnox_call_log").insert({
        method: call.method,
        endpoint: call.endpoint,
        status_code: call.statusCode ?? null,
        vnnox_code: call.vendorCode ?? null,
        duration_ms: call.durationMs,
        request_id: call.requestId,
        response: call.response ?? null,
      });
    },
  });

  const result = await processPublishQueue(db, platform);
  if (result.claimed > 0) console.log("publish-worker", result);

  // Add newly registered serials to the VNNOX account and link player IDs.
  try {
    const registry = await processPanelRegistry(db, platform);
    if (registry.sent > 0 || registry.linked > 0) console.log("panel-registry", registry);
  } catch (err) {
    console.warn("panel-registry failed", (err as Error).message);
  }

  // Which screens are online, offline alerts and their emails.
  try {
    const health = await processHealthChecks(db, platform);
    if (health.opened > 0 || health.resolved > 0 || health.emailed > 0) console.log("health", health);
  } catch (err) {
    console.warn("health check failed", (err as Error).message);
  }

  // Snapshots the callback couldn't finish copying, and screens that never answered.
  try {
    await processScreenshots(db);
  } catch (err) {
    console.warn("screenshots failed", (err as Error).message);
  }

  // Play reports: add each screen's time on screen every few minutes.
  try {
    const plays = await processPlayCounts(db);
    if (plays.rows > 0 && plays.counted > 0) console.log("play-counts", plays);
  } catch (err) {
    console.warn("play counts failed", (err as Error).message);
  }
};

export default publishWorker;

export const config: Config = {
  schedule: "* * * * *",
};
