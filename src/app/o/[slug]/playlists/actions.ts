"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { queueScreenUpdate } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";

export async function createPlaylist(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const name = String(formData.get("name") ?? "").trim().slice(0, 80) || "New playlist";
  const { data, error } = await supabase
    .from("playlists")
    .insert({ org_id: org.id, name, created_by: userId })
    .select("id")
    .single();
  if (error || !data) throw new Error("Only editors can create playlists.");
  redirect(`/o/${slug}/playlists/${data.id}`);
}

export interface PlaylistSlideInput {
  mediaId: string;
  durationSeconds: number;
  transition: "cut" | "fade";
}

export async function savePlaylist(
  slug: string,
  playlistId: string,
  name: string,
  slides: PlaylistSlideInput[],
): Promise<{ error?: string; savedAt?: string }> {
  const { supabase, org, userId } = await loadOrg(slug);
  const { error } = await supabase.rpc("save_playlist", {
    target_playlist: playlistId,
    new_name: name,
    items: slides.map((s) => ({
      media_id: s.mediaId,
      duration_seconds: Math.round(s.durationSeconds),
      transition: s.transition,
    })),
  });
  if (error) {
    return { error: error.code === "42501" ? "Only editors can change playlists." : "Couldn't save. Please try again." };
  }
  await queueScreenUpdate(org.id, "playlist saved", userId);
  revalidatePath(`/o/${slug}/playlists`);
  revalidatePath(`/o/${slug}`);
  return { savedAt: new Date().toISOString() };
}

export async function deletePlaylist(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const { data, error } = await supabase
    .from("playlists")
    .delete()
    .eq("id", String(formData.get("id")))
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Only editors can delete playlists.");
  // Its schedules went with it (cascade), so screens need the new plan.
  await queueScreenUpdate(org.id, "playlist deleted", userId);
  redirect(`/o/${slug}/playlists`);
}
