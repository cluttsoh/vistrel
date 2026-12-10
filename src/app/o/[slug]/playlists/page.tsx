import { Button, Card, PageHeader } from "@/components/ui";
import { loadPlaylists } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import Link from "next/link";
import { createPlaylist } from "./actions";

function formatLength(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

export default async function PlaylistsPage(props: PageProps<"/o/[slug]/playlists">) {
  const { slug } = await props.params;
  const { supabase, org, canEdit } = await loadOrg(slug);

  const [playlists, { data: schedules }] = await Promise.all([
    loadPlaylists(supabase, org.id),
    supabase.from("schedules").select("playlist_id, kind").eq("org_id", org.id),
  ]);
  const list = Object.values(playlists).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Playlists" subtitle="Slides that rotate on a screen, each for as long as you choose." />

      {canEdit && (
        <Card className="mb-6">
          <form action={createPlaylist} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="slug" value={slug} />
            <label className="block min-w-60 flex-1 text-sm">
              <span className="mb-1 block font-medium text-silver">New playlist</span>
              <input
                name="name"
                placeholder="Sunday morning, Christmas Eve, Welcome…"
                className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
              />
            </label>
            <Button>Create playlist</Button>
          </form>
        </Card>
      )}

      {list.length === 0 ? (
        <Card>
          <p className="text-silver">No playlists yet.</p>
          <p className="mt-1 text-sm text-muted">A playlist is a set of graphics that take turns on a screen.</p>
        </Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const length = p.slides.reduce((sum, s) => sum + s.durationSeconds, 0);
            const plans = (schedules ?? []).filter((s) => s.playlist_id === p.id);
            const isDefault = plans.some((s) => s.kind === "default");
            return (
              <li key={p.id}>
                <Link href={`/o/${slug}/playlists/${p.id}`} className="block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-cloud">
                  <Card className="flex gap-4 transition hover:border-cloud">
                    <div className="flex h-24 w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-md bg-black">
                      {p.slides[0]?.kind === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.slides[0].url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-[10px] text-muted">{p.slides.length ? "Video" : "Empty"}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="mt-1 text-xs text-muted">
                        {p.slides.length} slide{p.slides.length === 1 ? "" : "s"} · loops every {formatLength(length)}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {isDefault ? "Default on a screen" : plans.length ? `In ${plans.length} plan${plans.length === 1 ? "" : "s"}` : "Not scheduled yet"}
                      </p>
                    </div>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
