"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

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
