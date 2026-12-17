import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { imageMonthlyLimit } from "./image";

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

/** AI backgrounds this church can still make this month (failed ones don't count). */
export async function aiImagesLeft(orgId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("design_assets")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("kind", "ai")
    .neq("status", "failed")
    .gte("created_at", monthStart());
  return Math.max(0, imageMonthlyLimit() - (count ?? 0));
}
