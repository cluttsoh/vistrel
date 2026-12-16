// Loads an organization's walls (panel_groups with their screens in order).
// Works with the user's client (RLS) and the service role alike.
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Wall, Wiring } from "../schedule/walls";

const DEFAULT_W = 1080;
const DEFAULT_H = 1920;

/**
 * panel_groups.wiring arrives with the 20261216190000 migration. Until it is
 * applied every group reads as "separate", which is how groups behaved before.
 */
export async function loadWalls(db: SupabaseClient, orgId: string): Promise<Wall[]> {
  const withWiring = await db.from("panel_groups").select("id, name, wiring").eq("org_id", orgId).order("name");
  const groups = withWiring.error
    ? ((await db.from("panel_groups").select("id, name").eq("org_id", orgId).order("name")).data ?? []).map((g) => ({
        ...g,
        wiring: "separate",
      }))
    : (withWiring.data ?? []);

  if (groups.length === 0) return [];
  const { data: members, error } = await db
    .from("panel_group_members")
    .select("group_id, panel_id, position, panels(width_px, height_px)")
    .eq("org_id", orgId)
    .order("position");
  if (error) throw new Error(error.message);

  return groups.map((g) => ({
    id: g.id as string,
    name: g.name as string,
    wiring: (g.wiring === "chained" ? "chained" : "separate") as Wiring,
    members: (members ?? [])
      .filter((m) => m.group_id === g.id)
      .map((m) => {
        const p = m.panels as unknown as { width_px: number | null; height_px: number | null } | null;
        return {
          panelId: m.panel_id as string,
          position: m.position as number,
          widthPx: p?.width_px ?? DEFAULT_W,
          heightPx: p?.height_px ?? DEFAULT_H,
        };
      }),
  }));
}
