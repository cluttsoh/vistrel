"use server";

import { revalidatePath } from "next/cache";
import { queueScreenUpdate } from "@/lib/content/data";
import { createClient } from "@/lib/supabase/server";
import { loadOrg } from "@/lib/tenant";

export async function renamePanel(formData: FormData) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) throw new Error("Not signed in");

  const id = String(formData.get("id"));
  const slug = String(formData.get("slug"));
  const name = String(formData.get("friendly_name") ?? "").trim().slice(0, 60);

  // RLS only lets owners/admins of the screen's campus (or church-wide, or staff assisting) rename it.
  const { data, error } = await supabase.from("panels").update({ friendly_name: name || null }).eq("id", id).select("id");
  if (error || !data?.length) throw new Error("You don't have permission to rename this screen.");
  revalidatePath(`/o/${slug}/panels`);
  revalidatePath(`/o/${slug}`);
}

/** "Send to screen now": re-sends the screen's current program. */
export async function sendToScreen(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const { supabase, org, userId, canPublish } = await loadOrg(slug);
  // RLS shows only this org's panels, and the id must be one of them.
  const { data: panel } = await supabase.from("panels").select("id, campus_id").eq("id", id).eq("org_id", org.id).maybeSingle();
  if (!panel) throw new Error("Screen not found.");
  if (!canPublish((panel.campus_id as string | null) ?? null)) throw new Error("Only editors for this screen's campus can send to it.");
  await queueScreenUpdate(org.id, "sent by hand", userId, [id]);
  revalidatePath(`/o/${slug}/panels/${id}`);
}

export interface SaveGroupInput {
  slug: string;
  id: string | null;
  name: string;
  /** Left to right. */
  panelIds: string[];
  wiring: "separate" | "chained";
}

/**
 * Creates or changes a group of screens hung side by side. Owners and admins
 * only (RLS enforces it too). Screens must be the same height, and a screen
 * hangs in one group only.
 */
export async function saveGroup(input: SaveGroupInput): Promise<{ id?: string; error?: string; notice?: string }> {
  const { supabase, org, userId, canManage, canManageScreen } = await loadOrg(input.slug);
  if (!canManage) return { error: "Only owners and admins can group screens." };

  const name = input.name.trim().slice(0, 60);
  const ids = [...new Set(input.panelIds)];
  if (!name) return { error: "Give the group a name, like “Lobby wall”." };
  if (ids.length < 2) return { error: "Pick at least two screens." };
  if (ids.length > 12) return { error: "A group holds up to 12 screens." };
  const wiring = input.wiring === "chained" ? "chained" : "separate";

  const { data: panels } = await supabase.from("panels").select("id, height_px, campus_id").eq("org_id", org.id).in("id", ids);
  if ((panels ?? []).length !== ids.length) return { error: "One of those screens isn't yours." };
  // A group belongs to its screens' campus; screens from several campuses make a church-wide group.
  const campusIds = [...new Set((panels ?? []).map((p) => (p.campus_id as string | null) ?? null))];
  const groupCampus = campusIds.length === 1 ? campusIds[0] : null;
  if (!campusIds.every((c) => canManageScreen(c)) || !canManageScreen(groupCampus)) {
    return { error: "You can group only screens at your own campus." };
  }
  const heights = new Set((panels ?? []).map((p) => p.height_px ?? 1920));
  if (heights.size > 1) return { error: "Screens side by side must be the same height." };

  const { data: taken } = await supabase
    .from("panel_group_members")
    .select("panel_id, group_id, panel_groups(name)")
    .eq("org_id", org.id)
    .in("panel_id", ids);
  const clash = (taken ?? []).find((m) => m.group_id !== input.id);
  if (clash) {
    const other = (clash.panel_groups as unknown as { name: string } | null)?.name ?? "another group";
    return { error: `One of those screens is already in ${other}. Take it out there first.` };
  }

  // panel_groups.wiring comes with the emergency migration; save without it until then.
  let notice: string | undefined;
  const write = async (withWiring: boolean) => {
    const values = { name, campus_id: groupCampus, ...(withWiring ? { wiring } : {}) };
    return input.id
      ? supabase.from("panel_groups").update(values).eq("id", input.id).eq("org_id", org.id).select("id").maybeSingle()
      : supabase.from("panel_groups").insert({ ...values, org_id: org.id }).select("id").single();
  };
  let res = await write(true);
  if (res.error && /wiring/.test(res.error.message)) {
    res = await write(false);
    if (wiring === "chained") notice = "Saved. “Chained” takes effect after the pending database update is applied.";
  }
  if (res.error) {
    return {
      error:
        res.error.code === "23505"
          ? "You already have a group with that name."
          : res.error.code === "42501"
            ? "This group belongs to another campus."
            : "The group couldn't be saved.",
    };
  }
  if (!res.data) return { error: "Group not found, or it belongs to another campus." };
  const groupId = res.data.id as string;

  const { data: before } = await supabase.from("panel_group_members").select("panel_id, position").eq("group_id", groupId);
  const { error: dErr } = await supabase.from("panel_group_members").delete().eq("group_id", groupId);
  if (dErr) return { error: "The group couldn't be saved." };
  const { error: iErr } = await supabase
    .from("panel_group_members")
    .insert(ids.map((panel_id, position) => ({ group_id: groupId, org_id: org.id, panel_id, position })));
  if (iErr) {
    // Put the old order back so the group isn't left empty.
    if (before?.length) {
      await supabase
        .from("panel_group_members")
        .insert(before.map((m) => ({ group_id: groupId, org_id: org.id, panel_id: m.panel_id, position: m.position })));
    }
    return { error: iErr.code === "23505" ? "One of those screens is already in another group." : "The group couldn't be saved." };
  }

  const touched = [...new Set([...ids, ...(before ?? []).map((m) => m.panel_id as string)])];
  await queueScreenUpdate(org.id, "screens grouped", userId, touched);
  revalidatePath(`/o/${input.slug}/panels`);
  revalidatePath(`/o/${input.slug}`);
  return { id: groupId, notice };
}

export async function deleteGroup(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const { supabase, org, userId, canManage } = await loadOrg(slug);
  if (!canManage) throw new Error("Only owners and admins can change groups.");
  const { data: members } = await supabase.from("panel_group_members").select("panel_id").eq("group_id", id);
  // Plans aimed at the group go with it (foreign key cascade).
  const { data: gone, error } = await supabase.from("panel_groups").delete().eq("id", id).eq("org_id", org.id).select("id");
  if (error || !gone?.length) throw new Error("The group couldn't be removed. It may belong to another campus.");
  await queueScreenUpdate(org.id, "group removed", userId, (members ?? []).map((m) => m.panel_id as string));
  revalidatePath(`/o/${slug}/panels`);
  revalidatePath(`/o/${slug}`);
}
