"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { emailApprovers } from "@/lib/approvals/notify";
import { queueScreenUpdate } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";

export async function createPlaylist(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId, publishPlaces, homeCampusId } = await loadOrg(slug);
  const name = String(formData.get("name") ?? "").trim().slice(0, 80) || "New playlist";
  const raw = formData.get("campus_id");
  const campusId = raw === null ? homeCampusId : String(raw) || null;
  if (!publishPlaces.includes(campusId)) throw new Error("You can only create playlists for a campus you edit for.");
  const { data, error } = await supabase
    .from("playlists")
    .insert({ org_id: org.id, name, created_by: userId, ...(campusId ? { campus_id: campusId } : {}) })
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
    return {
      error:
        error.code === "42501"
          ? "Only editors for this playlist's campus can change it."
          : error.code === "23514"
            ? "A slide uses a graphic from another campus that isn't shared."
            : "Couldn't save. Please try again.",
    };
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

/**
 * Contributors: send playlist changes (or a new playlist, playlistId null)
 * for an editor to approve. Nothing reaches screens until then.
 */
export async function submitPlaylistRequest(input: {
  slug: string;
  playlistId: string | null;
  name: string;
  slides: PlaylistSlideInput[];
  campusId?: string | null;
  note?: string;
}): Promise<{ error?: string; sentAt?: string }> {
  const { supabase, org, userId, homeCampusId, uploadPlaces, campuses } = await loadOrg(input.slug);
  const campusId = input.playlistId ? null : uploadPlaces.includes(input.campusId ?? null) ? (input.campusId ?? null) : homeCampusId;
  const { error } = await supabase.rpc("submit_playlist_request", {
    target_org: org.id,
    target_playlist: input.playlistId,
    new_name: input.name,
    items: input.slides.map((s) => ({
      media_id: s.mediaId,
      duration_seconds: Math.round(s.durationSeconds),
      transition: s.transition,
    })),
    target_campus: campusId,
    request_note: input.note?.slice(0, 500) || null,
  });
  if (error) {
    return {
      error:
        error.code === "42501"
          ? "You can suggest changes only for your own campus."
          : error.code === "23514"
            ? "A slide uses a graphic that isn't available here (another campus's, or one that wasn't approved)."
            : error.code === "PGRST202" || error.code === "42883"
              ? "Approvals turn on after the pending database update."
              : "Couldn't send it. Please try again.",
    };
  }
  const { data: pl } = input.playlistId
    ? await supabase.from("playlists").select("campus_id").eq("id", input.playlistId).maybeSingle()
    : { data: null };
  const where = (pl?.campus_id as string | null | undefined) ?? campusId;
  await emailApprovers(org.id, where, userId, {
    subject: `Approval needed: ${input.name || "a playlist"} at ${org.name}`,
    lines: [
      `${input.playlistId ? "Changes to" : "A new playlist,"} "${input.name || "Playlist"}" ${input.playlistId ? "were" : "was"} sent for approval${where ? ` (${campuses.find((c) => c.id === where)?.name ?? "campus"})` : ""}.`,
      ...(input.note ? [`Note: ${input.note}`] : []),
    ],
    linkPath: `/o/${input.slug}/approvals`,
    linkLabel: "Review it",
  });
  revalidatePath(`/o/${input.slug}`, "layout");
  return { sentAt: new Date().toISOString() };
}

/** Moves a playlist to a campus (or makes it church-wide) and sets whether every campus may use it. */
export async function setPlaylistPlace(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const { supabase, publishPlaces } = await loadOrg(slug);
  const campusId = String(formData.get("campus_id") ?? "") || null;
  const back = (msg?: string) => redirect(`/o/${slug}/playlists/${id}${msg ? `?${new URLSearchParams({ error: msg })}` : ""}`);
  if (!publishPlaces.includes(campusId)) back("You can only move playlists to a campus you edit for.");
  const { data, error } = await supabase
    .from("playlists")
    .update({ campus_id: campusId, shared_across_campuses: formData.get("shared") === "on" })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || !data) back(error?.code === "23514" ? error.message : "You can't move this playlist.");
  revalidatePath(`/o/${slug}/playlists`);
  back();
}
