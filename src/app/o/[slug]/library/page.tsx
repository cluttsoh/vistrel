import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { loadScreens, signPaths, DEFAULT_SIZE } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import { deleteMedia, renameMedia } from "./actions";
import { ConfirmButton } from "@/components/confirm-button";
import { Uploader, type SizeOption } from "./uploader";

export default async function LibraryPage(props: PageProps<"/o/[slug]/library">) {
  const { slug } = await props.params;
  const { supabase, org, userId, canEdit, canUpload } = await loadOrg(slug);

  const [{ data: media }, screens, { data: usage }] = await Promise.all([
    supabase
      .from("media")
      .select("id, title, kind, storage_path, width_px, height_px, duration_ms, bytes, uploaded_by, created_at")
      .eq("org_id", org.id)
      .order("created_at", { ascending: false }),
    loadScreens(supabase, org.id),
    supabase.from("playlist_items").select("media_id").eq("org_id", org.id),
  ]);
  const urls = await signPaths(supabase, (media ?? []).map((m) => m.storage_path));
  const uses = new Map<string, number>();
  for (const u of usage ?? []) uses.set(u.media_id, (uses.get(u.media_id) ?? 0) + 1);

  // One size per distinct screen shape, named after the screens that have it.
  const sizes: SizeOption[] = [];
  for (const s of screens) {
    const found = sizes.find((z) => z.widthPx === s.widthPx && z.heightPx === s.heightPx);
    if (found) found.label = `${found.label.split(" (")[0]}, ${s.name} (${s.widthPx}×${s.heightPx})`;
    else sizes.push({ label: `${s.name} (${s.widthPx}×${s.heightPx})`, widthPx: s.widthPx, heightPx: s.heightPx });
  }
  if (sizes.length === 0) {
    sizes.push({ label: `Portrait poster (${DEFAULT_SIZE.widthPx}×${DEFAULT_SIZE.heightPx})`, ...DEFAULT_SIZE });
  }

  return (
    <>
      <PageHeader
        title="Library"
        subtitle="Your graphics and videos, sized for your screens."
        action={<ButtonLink href={`/o/${slug}/playlists`} variant="secondary">Playlists</ButtonLink>}
      />

      {canUpload && (
        <Card className="mb-6">
          <Uploader slug={slug} orgId={org.id} sizes={sizes} />
        </Card>
      )}

      {(media ?? []).length === 0 ? (
        <Card>
          <p className="text-silver">No graphics yet.</p>
          <p className="mt-1 text-sm text-muted">Upload a welcome slide, directions or this week&apos;s announcements to get started.</p>
        </Card>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {(media ?? []).map((m) => {
            const url = urls.get(m.storage_path);
            const canChange = canEdit || m.uploaded_by === userId;
            const count = uses.get(m.id) ?? 0;
            return (
              <li key={m.id}>
                <Card className="overflow-hidden p-0">
                  <div className="relative flex aspect-[3/4] items-center justify-center bg-black">
                    {url && m.kind === "video" ? (
                      <video src={url} className="h-full w-full object-contain" muted playsInline preload="metadata" />
                    ) : url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt={m.title ?? ""} className="h-full w-full object-contain" loading="lazy" />
                    ) : (
                      <span className="text-xs text-muted">File missing</span>
                    )}
                    {m.kind === "video" && (
                      <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
                        Video{m.duration_ms ? ` · ${Math.round(m.duration_ms / 1000)}s` : ""}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2 p-3">
                    {canChange ? (
                      <form action={renameMedia} className="flex gap-1">
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <input
                          name="title"
                          defaultValue={m.title ?? ""}
                          aria-label="Name"
                          placeholder="Untitled"
                          className="min-h-9 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 text-sm font-semibold hover:border-line focus:border-cloud focus:outline-none"
                        />
                        <button className="rounded-md px-2 text-xs text-muted hover:text-snow">Save</button>
                      </form>
                    ) : (
                      <p className="truncate text-sm font-semibold">{m.title ?? "Untitled"}</p>
                    )}
                    <p className="text-xs text-muted">
                      {m.width_px && m.height_px ? `${m.width_px}×${m.height_px}` : "Size unknown"}
                      {m.bytes ? ` · ${(m.bytes / 1024 / 1024).toFixed(1)} MB` : ""}
                      {count > 0 ? ` · in ${count} playlist slide${count === 1 ? "" : "s"}` : ""}
                    </p>
                    {canChange && (
                      <form action={deleteMedia}>
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <ConfirmButton
                          message={
                            count > 0
                              ? `This graphic is used in ${count} playlist slide${count === 1 ? "" : "s"}. Delete it and take it off those playlists?`
                              : "Delete this graphic?"
                          }
                        >
                          Delete
                        </ConfirmButton>
                      </form>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
