// Background function (the "-background" name gives it up to 15 minutes and an
// immediate 202 reply). Makes one AI background for the graphics editor: the
// page queues the job, pings this function with its id, then watches the row.
// Only a job still marked "queued" is run, so a repeated ping does nothing.
import { createClient } from "@supabase/supabase-js";
import { runImageJob } from "../../src/lib/ai/image";

const aiImage = async (req: Request) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret || req.method !== "POST") return;
  let id = "";
  try {
    id = String(((await req.json()) as { id?: unknown }).id ?? "");
  } catch {
    return;
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const db = createClient(url, secret, { auth: { persistSession: false } });
  await runImageJob(db, id);
};

export default aiImage;
