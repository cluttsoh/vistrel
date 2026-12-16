import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export interface PendingCounts {
  /** False until the approvals database update is applied. */
  ready: boolean;
  /** Waiting items this person may approve. */
  toReview: number;
  /** This person's own items still waiting. */
  mine: number;
}

/**
 * How many things wait for approval, for the nav badge and home page. Never
 * throws: before the database update everything reads as zero.
 */
export async function loadPendingCounts(
  supabase: SupabaseClient,
  orgId: string,
  userId: string,
  canPublish: (campusId: string | null) => boolean,
): Promise<PendingCounts> {
  const [media, requests] = await Promise.all([
    supabase.from("media").select("campus_id, uploaded_by").eq("org_id", orgId).eq("approval_status", "pending"),
    supabase.from("content_requests").select("campus_id, requested_by").eq("org_id", orgId).eq("status", "pending"),
  ]);
  if (media.error || requests.error) return { ready: false, toReview: 0, mine: 0 };
  const rows = [
    ...(media.data ?? []).map((m) => ({ campus: m.campus_id as string | null, by: m.uploaded_by as string | null })),
    ...(requests.data ?? []).map((r) => ({ campus: r.campus_id as string | null, by: r.requested_by as string | null })),
  ];
  return {
    ready: true,
    toReview: rows.filter((r) => r.by !== userId && canPublish(r.campus)).length,
    mine: rows.filter((r) => r.by === userId).length,
  };
}
