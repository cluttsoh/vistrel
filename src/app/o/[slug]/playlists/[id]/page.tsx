import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { DEFAULT_SIZE, loadScreens, signPaths } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import { PlaylistEditor, type LibraryItem } from "./editor";

export default async function PlaylistPage(props: PageProps<"/o/[slug]/playlists/[id]">) {
  const { slug, id } = await props.params;
  const { supabase, org, canEdit } = await loadOrg(slug);

  const [{ data: playlist }, { data: items }, { data: media }, screens] = await Promise.all([
    supabase.from("playlists").select("id, name").eq("id", id).eq("org_id", org.id).maybeSingle(),
    supabase
      .from("playlist_items")
      .select("media_id, duration_seconds, transition")
      .eq("playlist_id", id)
      .order("position"),
    supabase
      .from("media")
      .select("id, title, kind, storage_path, duration_ms")
      .eq("org_id", org.id)
      .order("created_at", { ascending: false }),
    loadScreens(supabase, org.id),
  ]);
  if (!playlist) notFound();

  const urls = await signPaths(supabase, (media ?? []).map((m) => m.storage_path));
  const library: LibraryItem[] = (media ?? [])
    .map((m) => ({
      id: m.id,
      title: m.title ?? "Untitled",
      kind: m.kind as "image" | "video",
      url: urls.get(m.storage_path) ?? "",
      durationMs: m.duration_ms,
    }))
    .filter((m) => m.url);

  const sizes = screens.length
    ? screens.map((s) => ({ label: s.name, widthPx: s.widthPx, heightPx: s.heightPx }))
    : [{ label: "Portrait poster", ...DEFAULT_SIZE }];

  return (
    <>
      <PageHeader title={playlist.name} subtitle="Add graphics, set how long each one stays up, and drag the order." />
      <PlaylistEditor
        slug={slug}
        playlistId={playlist.id}
        initialName={playlist.name}
        initialSlides={(items ?? []).map((i) => ({
          mediaId: i.media_id,
          durationSeconds: i.duration_seconds,
          transition: i.transition as "cut" | "fade",
        }))}
        library={library}
        sizes={sizes}
        timeZone={org.time_zone}
        canEdit={canEdit}
      />
    </>
  );
}
