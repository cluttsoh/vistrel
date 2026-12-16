// Daily at 3 am Eastern (08:00 UTC): re-sends every assigned screen's program so the
// two-week plan on each player keeps rolling forward even when nobody edits it,
// plus each screen's on/off and brightness times.
import type { Config } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";
import { enqueueProgramRefresh, enqueueScheduleRefresh } from "../../src/lib/publish/enqueue";

const refreshPrograms = async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    console.warn("refresh-programs: Supabase env vars missing; skipping run.");
    return;
  }
  const db = createClient(url, secret, { auth: { persistSession: false } });
  const { data: orgs, error } = await db.from("organizations").select("id").eq("status", "active");
  if (error) throw new Error(error.message);

  let queued = 0;
  for (const org of orgs ?? []) {
    queued += await enqueueProgramRefresh(db, org.id as string, { reason: "daily refresh" });
    queued += await enqueueScheduleRefresh(db, org.id as string);
  }
  console.log("refresh-programs", { organizations: orgs?.length ?? 0, queued });
};

export default refreshPrograms;

export const config: Config = {
  schedule: "0 8 * * *",
};
