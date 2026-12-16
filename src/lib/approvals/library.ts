import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { usableAt } from "@/lib/access";
import { signPaths } from "@/lib/content/data";

export interface PickableMedia {
  id: string;
  title: string;
  kind: "image" | "video";
  url: string;
  durationMs: number | null;
  pending?: boolean;
}

/**
 * Graphics a playlist owned by `campusId` may use: shared ones and the
 * campus's own. Approved only, plus (for contributors) their own waiting ones.
 */
export async function pickableMedia(
  supabase: SupabaseClient,
  orgId: string,
  campusId: string | null,
  opts: { includeOwnPendingOf?: string } = {},
): Promise<PickableMedia[]> {
  const base = "id, title, kind, storage_path, duration_ms";
  const read = (cols: string) => supabase.from("media").select(cols).eq("org_id", orgId).order("created_at", { ascending: false });
  let res = await read(`${base}, campus_id, shared_across_campuses, approval_status, uploaded_by`);
  const ready = !res.error;
  if (res.error) res = await read(base);
  type Row = {
    id: string; title: string | null; kind: string; storage_path: string; duration_ms: number | null;
    campus_id?: string | null; shared_across_campuses?: boolean; approval_status?: string; uploaded_by?: string | null;
  };
  const rows = ((res.data ?? []) as unknown as Row[]).filter((m) => {
    if (!ready) return true;
    if (!usableAt(m.campus_id ?? null, Boolean(m.shared_across_campuses), campusId)) return false;
    if (m.approval_status === "approved") return true;
    return m.approval_status === "pending" && opts.includeOwnPendingOf !== undefined && m.uploaded_by === opts.includeOwnPendingOf;
  });
  const urls = await signPaths(supabase, rows.map((m) => m.storage_path));
  return rows
    .map((m) => ({
      id: m.id,
      title: m.title ?? "Untitled",
      kind: m.kind as "image" | "video",
      url: urls.get(m.storage_path) ?? "",
      durationMs: m.duration_ms,
      ...(m.approval_status === "pending" ? { pending: true } : {}),
    }))
    .filter((m) => m.url);
}
