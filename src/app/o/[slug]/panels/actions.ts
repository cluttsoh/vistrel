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

  // RLS only lets owners/admins (or staff assisting) update their own panels.
  const { error } = await supabase.from("panels").update({ friendly_name: name || null }).eq("id", id);
  if (error) throw new Error("You don't have permission to rename this screen.");
  revalidatePath(`/o/${slug}/panels`);
  revalidatePath(`/o/${slug}`);
}

/** "Send to screen now": re-sends the screen's current program. */
export async function sendToScreen(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const { supabase, org, userId, canEdit } = await loadOrg(slug);
  if (!canEdit) throw new Error("Only editors can send to screens.");
  // RLS shows only this org's panels, and the id must be one of them.
  const { data: panel } = await supabase.from("panels").select("id").eq("id", id).eq("org_id", org.id).maybeSingle();
  if (!panel) throw new Error("Screen not found.");
  await queueScreenUpdate(org.id, "sent by hand", userId, [id]);
  revalidatePath(`/o/${slug}/panels/${id}`);
}
