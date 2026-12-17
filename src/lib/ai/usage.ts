import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

export function monthStart(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

/** How many AI graphics this church has made this month (failed ones don't count). */
export async function aiUsedThisMonth(orgId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("ai_generations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .neq("status", "failed")
    .gte("created_at", monthStart());
  return count ?? 0;
}
