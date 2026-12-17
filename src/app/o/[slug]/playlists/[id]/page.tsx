import Link from "next/link";
import { notFound } from "next/navigation";
import { CampusTag } from "@/components/approval";
import { Card, Notice, PageHeader } from "@/components/ui";
import { campusName } from "@/lib/access";
import { pickableMedia } from "@/lib/approvals/library";
import { DEFAULT_SIZE, loadScreens, signPaths } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import { setPlaylistPlace, type PlaylistSlideInput } from "../actions";
import { PlaylistEditor, type LibraryItem } from "./editor";

export default async function PlaylistPage(props: PageProps<"/o/[slug]/playlists/[id]">) {
  const { slug, id } = await props.params;
  const search = await props.searchParams;
  const { supabase, org, userId, canUpload, canPublish, campuses, publishPlaces } = await loadOrg(slug);

  const readPlaylist = (cols: string) => supabase.from("playlists").select(cols).eq("id", id).eq("org_id", org.id).maybeSingle();
  let pres = await readPlaylist("id, name, campus_id, shared_across_campuses");
  if (pres.error) pres = await readPlaylist("id, name");
  const playlist = pres.data as unknown as { id: string; name: string; campus_id?: string | null; shared_across_campuses?: boolean } | null;
  if (!playlist) notFound();
  const campusId = playlist.campus_id ?? null;

  const mode = canPublish(campusId) ? "edit" : canUpload ? "propose" : "view";

  const [{ data: items }, library, screens, requestsRes] = await Promise.all([
    supabase
      .from("playlist_items")
      .select("media_id, duration_seconds, transition, media(id, title, kind, storage_path, duration_ms)")
      .eq("playlist_id", id)
      .order("position"),
    pickableMedia(supabase, org.id, campusId, mode === "propose" ? { includeOwnPendingOf: userId } : {}),
    loadScreens(supabase, org.id),
    supabase
      .from("content_requests")
      .select("id, requested_by, items, name, created_at")
      .eq("playlist_id", id)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
  ]);
  const requests = requestsRes.error ? [] : (requestsRes.data ?? []);
  const mine = requests.find((r) => r.requested_by === userId);

  let initialSlides: PlaylistSlideInput[] = (items ?? []).map((i) => ({
    mediaId: i.media_id,
    durationSeconds: i.duration_seconds,
    transition: i.transition as "cut" | "fade",
  }));
  let initialName = playlist.name;
  if (mode === "propose" && mine) {
    initialName = mine.name as string;
    initialSlides = ((mine.items ?? []) as { media_id: string; duration_seconds?: number; transition?: string }[]).map((e) => ({
      mediaId: e.media_id,
      durationSeconds: e.duration_seconds ?? 10,
      transition: e.transition === "cut" ? "cut" : "fade",
    }));
  }

  // Graphics already on the playlist stay visible even if they couldn't be picked again.
  const known = new Set(library.map((m) => m.id));
  type Embedded = { id: string; title: string | null; kind: string; storage_path: string; duration_ms: number | null };
  const extra = (items ?? [])
    .map((i) => i.media as unknown as Embedded | null)
    .filter((m): m is Embedded => Boolean(m) && !known.has(m!.id));
  const extraUrls = await signPaths(supabase, extra.map((m) => m.storage_path));
  const all: LibraryItem[] = [
    ...library,
    ...extra.map((m) => ({
      id: m.id,
      title: m.title ?? "Untitled",
      kind: m.kind as "image" | "video",
      url: extraUrls.get(m.storage_path) ?? "",
      durationMs: m.duration_ms,
    })),
  ];
  const pickable = all.filter((m) => known.has(m.id));

  const sizes = screens.length
    ? screens.map((s) => ({ label: s.name, widthPx: s.widthPx, heightPx: s.heightPx }))
    : [{ label: "Portrait poster", ...DEFAULT_SIZE }];
  const hasCampuses = campuses.length > 0;
  const others = requests.filter((r) => r.requested_by !== userId).length;
  const error = typeof search.error === "string" ? search.error : "";

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Playlists", href: `/o/${slug}/playlists` }]}
        title={playlist.name}
        subtitle={
          mode === "propose"
            ? "Suggest changes: add graphics, set how long each stays up, and drag the order. An editor approves them."
            : "Add graphics, set how long each one stays up, and drag the order."
        }
        action={hasCampuses ? <CampusTag label={campusName(campuses, campusId, "Every campus")} shared={playlist.shared_across_campuses} /> : undefined}
      />
      {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {mode === "edit" && requests.length > 0 && (
        <div className="mb-4">
          <Notice tone="warn">
            {requests.length} suggested change{requests.length === 1 ? " is" : "s are"} waiting for this playlist.{" "}
            <Link href={`/o/${slug}/approvals`} className="underline">Review</Link>
          </Notice>
        </div>
      )}
      {mode === "propose" && others > 0 && !mine && (
        <div className="mb-4"><Notice>Someone else has changes to this playlist waiting for approval too.</Notice></div>
      )}
      <PlaylistEditor
        slug={slug}
        playlistId={playlist.id}
        initialName={initialName}
        initialSlides={initialSlides}
        library={all}
        pickable={pickable}
        sizes={sizes}
        timeZone={org.time_zone}
        mode={mode}
        pendingSince={(mine?.created_at as string | undefined) ?? null}
      />
      {hasCampuses && mode === "edit" && publishPlaces.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">Campus</h2>
          <form action={setPlaylistPlace} className="flex flex-wrap items-end gap-3 text-sm">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={playlist.id} />
            <label className="block">
              <span className="mb-1 block font-medium text-silver">Belongs to</span>
              <select name="campus_id" defaultValue={campusId ?? ""} className="min-h-11 rounded-lg border border-line bg-midnight px-3">
                {publishPlaces.map((p) => (
                  <option key={p ?? "shared"} value={p ?? ""}>{campusName(campuses, p, "Every campus (church-wide)")}</option>
                ))}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="shared" defaultChecked={Boolean(playlist.shared_across_campuses)} />
              Other campuses may schedule it too
            </label>
            <button className="min-h-11 rounded-lg border border-line px-4 hover:border-cloud">Save</button>
          </form>
        </Card>
      )}
    </>
  );
}
