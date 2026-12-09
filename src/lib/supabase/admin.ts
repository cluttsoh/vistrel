import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

// Service-role client. It BYPASSES row-level security, so:
//   * only import it from server code,
//   * only call it after checking the caller's role yourself,
//   * prefer the user client (./server.ts) whenever RLS can do the job.
// Used for VNNOX internals (panel_vnnox, vnnox_call_log), the publish queue,
// and sending auth invitations.
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) {
    throw new Error("Missing SUPABASE_SECRET_KEY. See .env.example.");
  }
  return createSupabaseClient(publicEnv.supabaseUrl(), secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
