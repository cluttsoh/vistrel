"use server";

// Approving contributors' work. The database functions check that the caller
// may approve at that campus; these actions add screen updates and emails.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { emailRequester } from "@/lib/approvals/notify";
import { queueScreenUpdate } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";

function backTo(slug: string, formData: FormData, kind: "notice" | "error", message: string): never {
  const ret = String(formData.get("return") ?? "");
  const path = ret.startsWith(`/o/${slug}/`) ? ret.split("?")[0] : `/o/${slug}/approvals`;
  redirect(`${path}?${new URLSearchParams({ [kind]: message })}`);
}

const note = (formData: FormData) => String(formData.get("note") ?? "").trim().slice(0, 500);

export async function reviewMedia(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const ids = formData.getAll("id").map(String).filter(Boolean);
  const approve = formData.get("decision") === "approve";
  const why = note(formData);
  if (!approve && !why) backTo(slug, formData, "error", "Add a short note so they know what to fix.");

  const { data: rows } = await supabase.from("media").select("id, title, uploaded_by").in("id", ids);
  const { error } = await supabase.rpc("review_media", { target_media: ids, approve, review: why || null });
  if (error) backTo(slug, formData, "error", error.code === "42501" ? "Only editors for that campus can approve it." : "Couldn't save that. Please try again.");

  // Approved graphics already in playlists (a re-saved design) go back on screens.
  if (approve) await queueScreenUpdate(org.id, "graphic approved", userId);
  for (const m of rows ?? []) {
    await emailRequester(m.uploaded_by as string | null, userId, {
      subject: approve ? `"${m.title ?? "Your graphic"}" was approved` : `"${m.title ?? "Your graphic"}" needs changes`,
      lines: approve
        ? [`Your graphic "${m.title ?? "Untitled"}" at ${org.name} was approved. It can go on screens now.`]
        : [`Your graphic "${m.title ?? "Untitled"}" at ${org.name} wasn't approved.`, `Note: ${why}`],
      linkPath: `/o/${slug}/approvals`,
      linkLabel: "See your submissions",
    });
  }
  revalidatePath(`/o/${slug}`, "layout");
  backTo(slug, formData, "notice", approve ? `Approved ${ids.length === 1 ? "the graphic" : `${ids.length} graphics`}.` : "Sent back with your note.");
}

export async function reviewRequest(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId } = await loadOrg(slug);
  const id = String(formData.get("id"));
  const approve = formData.get("decision") === "approve";
  const why = note(formData);
  if (!approve && !why) backTo(slug, formData, "error", "Add a short note so they know what to change.");

  const { data: req } = await supabase.from("content_requests").select("name, requested_by").eq("id", id).maybeSingle();
  const { data: playlistId, error } = await supabase.rpc("review_playlist_request", { target_request: id, approve, review: why || null });
  if (error) {
    backTo(
      slug,
      formData,
      "error",
      error.code === "42501"
        ? "Only editors for that campus can approve it."
        : error.code === "55000"
          ? "Someone already decided on this one."
          : error.code === "23514"
            ? "A graphic in it now belongs to another campus. Ask them to send it again."
            : "Couldn't save that. Please try again.",
    );
  }
  if (approve) await queueScreenUpdate(org.id, "playlist change approved", userId);
  await emailRequester((req?.requested_by as string | null) ?? null, userId, {
    subject: approve ? `Your playlist "${req?.name ?? ""}" was approved` : `Your playlist "${req?.name ?? ""}" needs changes`,
    lines: approve
      ? [`Your changes to "${req?.name ?? "the playlist"}" at ${org.name} were approved and are live.`]
      : [`Your changes to "${req?.name ?? "the playlist"}" at ${org.name} weren't approved.`, `Note: ${why}`],
    linkPath: approve && playlistId ? `/o/${slug}/playlists/${playlistId}` : `/o/${slug}/approvals`,
    linkLabel: approve ? "Open the playlist" : "See your submissions",
  });
  revalidatePath(`/o/${slug}`, "layout");
  backTo(slug, formData, "notice", approve ? "Approved. Screens using it update within a minute." : "Sent back with your note.");
}

export async function withdrawRequest(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase } = await loadOrg(slug);
  await supabase.rpc("withdraw_content_request", { target_request: String(formData.get("id")) });
  revalidatePath(`/o/${slug}`, "layout");
  backTo(slug, formData, "notice", "Withdrawn.");
}
